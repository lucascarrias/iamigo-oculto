// Testes do adaptador Zen. Só `fetch` falso: nenhum teste toca a rede (ver a guarda abaixo).
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { type GenerateRequest, ProviderError } from "../src/index.ts";
import { createSemaphore } from "../src/zen/semaphore.ts";
import {
  createZenProvider,
  extractJson,
  parseRetryAfter,
  parseZenCatalog,
  stripSchemaKeyword,
  tokenCount,
  toOpenAIStrictSchema,
  ZEN_BASE_URL,
  ZEN_MODELS_URL,
  type ZenFamily,
  type ZenModelInfo,
  type ZenProviderOptions,
  zenStaticModels,
} from "../src/zen.ts";

const KEY = "zen-test-key-9f3a1c7e";

// Guarda: qualquer uso do `fetch` global falha o teste.
const realFetch = globalThis.fetch;
beforeAll(() => {
  globalThis.fetch = (() => {
    throw new Error("Rede proibida nos testes.");
  }) as typeof fetch;
});
afterAll(() => {
  globalThis.fetch = realFetch;
});
afterEach(() => {
  vi.useRealTimers();
});

// ---------------------------------------------------------------------------------------------
// Fetch falso

type Recorded = {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: Record<string, unknown> | undefined;
  signal: AbortSignal | undefined;
};

type Handler = (call: Recorded) => Response | Promise<Response>;

function stubFetch(handler: Handler) {
  const calls: Recorded[] = [];
  const fn = (async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    const headers = Object.fromEntries(new Headers(init?.headers).entries());
    const call: Recorded = {
      url: String(input),
      method: init?.method ?? "GET",
      headers,
      body: typeof init?.body === "string" ? JSON.parse(init.body) : undefined,
      signal: init?.signal ?? undefined,
    };
    calls.push(call);
    return handler(call);
  }) as typeof fetch;
  return { fetch: fn, calls };
}

function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

/** Pendura até o `signal` abortar (simula um servidor que não responde). */
function hang(call: Recorded): Promise<Response> {
  return new Promise((_, reject) => {
    call.signal?.addEventListener("abort", () => reject(call.signal?.reason));
  });
}

type Tokens = { input: number; output: number; cost?: number };

function familyBody(family: ZenFamily, model: string, text: string, t: Tokens): unknown {
  const cost = t.cost === undefined ? {} : { cost: t.cost };
  switch (family) {
    case "responses":
      return {
        id: "resp_1",
        object: "response",
        created_at: 1,
        model,
        status: "completed",
        output: [
          {
            type: "message",
            id: "msg_1",
            role: "assistant",
            status: "completed",
            content: [{ type: "output_text", text, annotations: [] }],
          },
        ],
        usage: {
          input_tokens: t.input,
          output_tokens: t.output,
          total_tokens: t.input + t.output,
          ...cost,
        },
      };
    case "messages":
      return {
        id: "msg_1",
        type: "message",
        role: "assistant",
        model,
        content: [{ type: "text", text }],
        stop_reason: "end_turn",
        stop_sequence: null,
        usage: { input_tokens: t.input, output_tokens: t.output, ...cost },
      };
    case "google":
      return {
        candidates: [{ content: { role: "model", parts: [{ text }] }, finishReason: "STOP" }],
        usageMetadata: {
          promptTokenCount: t.input,
          candidatesTokenCount: t.output,
          totalTokenCount: t.input + t.output,
          ...cost,
        },
        modelVersion: model,
      };
    case "chat-completions":
      return {
        id: "chat_1",
        object: "chat.completion",
        created: 1,
        model,
        choices: [
          { index: 0, message: { role: "assistant", content: text }, finish_reason: "stop" },
        ],
        usage: {
          prompt_tokens: t.input,
          completion_tokens: t.output,
          total_tokens: t.input + t.output,
          ...cost,
        },
      };
  }
}

const schema = {
  type: "object",
  properties: { hint: { type: "string" } },
  required: ["hint"],
  additionalProperties: false,
};

function request(model: string, extra: Partial<GenerateRequest> = {}): GenerateRequest {
  return {
    model,
    system: "Você é um jogador do amigo oculto.",
    messages: [{ role: "user", content: "Dê a dica." }],
    timeoutMs: 5000,
    ...extra,
  };
}

function provider(fetch: typeof globalThis.fetch, extra: Partial<ZenProviderOptions> = {}) {
  return createZenProvider({
    apiKey: KEY,
    fetch,
    models: {
      "m-responses": { family: "responses", structuredOutput: true },
      "claude-sonnet-5-5": { family: "messages", structuredOutput: true },
      "m-google": { family: "google", structuredOutput: true },
      "m-chat": { family: "chat-completions", structuredOutput: true },
      "m-plain": { family: "chat-completions", structuredOutput: false },
      "m-priced": {
        family: "chat-completions",
        structuredOutput: true,
        inputPricePerMillion: 2,
        outputPricePerMillion: 10,
      },
      "m-bare": "chat-completions",
    },
    ...extra,
  });
}

async function catchError(promise: Promise<unknown>): Promise<ProviderError> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(ProviderError);
    errorsSeen.push(error);
    return error as ProviderError;
  }
  throw new Error("era esperado um erro");
}

/** Todo erro observado nos testes; o último teste confere que nenhum contém a chave. */
const errorsSeen: unknown[] = [];

// ---------------------------------------------------------------------------------------------
// Por família

type FamilyCase = {
  family: ZenFamily;
  model: string;
  url: string;
  auth: (headers: Record<string, string>) => void;
  system: (body: Record<string, unknown>) => unknown;
  user: (body: Record<string, unknown>) => unknown;
  structured: (body: Record<string, unknown>) => unknown;
};

// biome-ignore lint/suspicious/noExplicitAny: leitura de corpos JSON arbitrários nos testes
type AnyBody = any;

const families: FamilyCase[] = [
  {
    family: "responses",
    model: "m-responses",
    url: `${ZEN_BASE_URL}/openai/v1/responses`,
    auth: (h) => expect(h.authorization).toBe(`Bearer ${KEY}`),
    system: (b: AnyBody) => b.input[0],
    user: (b: AnyBody) => b.input[1],
    structured: (b: AnyBody) => b.text?.format,
  },
  {
    family: "messages",
    model: "claude-sonnet-5-5",
    url: `${ZEN_BASE_URL}/anthropic/v1/messages`,
    auth: (h) => {
      expect(h.authorization).toBe(`Bearer ${KEY}`);
      expect(h["anthropic-version"]).toBeDefined();
    },
    system: (b: AnyBody) => b.system[0],
    user: (b: AnyBody) => b.messages[0],
    structured: (b: AnyBody) => b.output_config?.format,
  },
  {
    family: "google",
    model: "m-google",
    url: `${ZEN_BASE_URL}/google/v1beta/models/m-google:generateContent`,
    auth: (h) => {
      expect(h.authorization).toBe(`Bearer ${KEY}`);
      expect(h["x-goog-api-key"]).toBe(KEY);
    },
    system: (b: AnyBody) => b.systemInstruction,
    user: (b: AnyBody) => b.contents[0],
    structured: (b: AnyBody) =>
      b.generationConfig?.responseJsonSchema === undefined
        ? undefined
        : {
            mime: b.generationConfig.responseMimeType,
            schema: b.generationConfig.responseJsonSchema,
          },
  },
  {
    family: "chat-completions",
    model: "m-chat",
    url: `${ZEN_BASE_URL}/openai/v1/chat/completions`,
    auth: (h) => expect(h.authorization).toBe(`Bearer ${KEY}`),
    system: (b: AnyBody) => b.messages[0],
    user: (b: AnyBody) => b.messages[1],
    structured: (b: AnyBody) => b.response_format,
  },
];

describe.each(families)("família $family", (c) => {
  it("URL, cabeçalhos, corpo, texto, tokens e custo (sem schema)", async () => {
    const stub = stubFetch(() =>
      json(familyBody(c.family, c.model, "Olá, amigo!", { input: 12, output: 7, cost: 0.0042 })),
    );
    const result = await provider(stub.fetch).generate(request(c.model));

    expect(stub.calls).toHaveLength(1);
    const [call] = stub.calls;
    expect(call?.url).toBe(c.url);
    expect(call?.method).toBe("POST");
    c.auth(call?.headers ?? {});
    const body = call?.body ?? {};
    if (c.family !== "google") expect(body.model).toBe(c.model);
    expect(JSON.stringify(c.system(body))).toContain("Você é um jogador do amigo oculto.");
    expect(JSON.stringify(c.user(body))).toContain("Dê a dica.");
    expect(c.structured(body)).toBeUndefined();

    expect(result.text).toBe("Olá, amigo!");
    expect("json" in result).toBe(false);
    expect(result.usage).toEqual({ inputTokens: 12, outputTokens: 7, costUsd: 0.0042 });
    expect(result.latencyMs).toBeGreaterThanOrEqual(0);
  });

  it("saída estruturada nativa com JSON Schema", async () => {
    const stub = stubFetch(() =>
      json(familyBody(c.family, c.model, '{"hint":"O meu amigo oculto"}', { input: 3, output: 4 })),
    );
    const result = await provider(stub.fetch).generate(request(c.model, { schema }));
    const structured = JSON.stringify(c.structured(stub.calls[0]?.body ?? {}));
    expect(structured).toContain('"hint"');
    expect(structured).toContain('"required":["hint"]');
    expect(result.json).toEqual({ hint: "O meu amigo oculto" });
    expect(result.text).toBe('{"hint":"O meu amigo oculto"}');
    // Sem custo na resposta e sem preço: `costUsd` ausente.
    expect(result.usage).toEqual({ inputTokens: 3, outputTokens: 4 });
  });

  it("remove `$schema` do topo sem alterar o schema de quem chama", async () => {
    const stub = stubFetch(() =>
      json(familyBody(c.family, c.model, '{"hint":"oi"}', { input: 1, output: 1 })),
    );
    const callerSchema = { $schema: "https://json-schema.org/draft/2020-12/schema", ...schema };
    const snapshot = structuredClone(callerSchema);
    const result = await provider(stub.fetch).generate(request(c.model, { schema: callerSchema }));
    const body = JSON.stringify(stub.calls[0]?.body);
    expect(body).not.toContain("$schema");
    expect(body).not.toContain("draft/2020-12");
    expect(JSON.stringify(c.structured(stub.calls[0]?.body ?? {}))).toContain('"hint"');
    expect(callerSchema).toEqual(snapshot);
    expect(result.json).toEqual({ hint: "oi" });
  });

  it("JSON inválido com schema → parse com usage", async () => {
    const stub = stubFetch(() =>
      json(familyBody(c.family, c.model, "isso não é json", { input: 9, output: 5, cost: 0.01 })),
    );
    const error = await catchError(provider(stub.fetch).generate(request(c.model, { schema })));
    expect(error.kind).toBe("parse");
    expect(error.retryable).toBe(true);
    expect(error.usage).toEqual({ inputTokens: 9, outputTokens: 5, costUsd: 0.01 });
  });

  it("conteúdo vazio → parse com usage", async () => {
    const stub = stubFetch(() =>
      json(familyBody(c.family, c.model, "", { input: 9, output: 0, cost: 0.001 })),
    );
    const error = await catchError(provider(stub.fetch).generate(request(c.model)));
    expect(error.kind).toBe("parse");
    expect(error.usage).toEqual({ inputTokens: 9, outputTokens: 0, costUsd: 0.001 });
  });
});

// ---------------------------------------------------------------------------------------------
// JSON pedido no prompt e extração tolerante

describe("saída estruturada sem suporte nativo", () => {
  it("pede JSON no system prompt e extrai de cerca de código", async () => {
    const stub = stubFetch(() =>
      json(
        familyBody("chat-completions", "m-plain", 'Claro!\n```json\n{"hint":"oi"}\n```', {
          input: 1,
          output: 1,
        }),
      ),
    );
    const result = await provider(stub.fetch).generate(request("m-plain", { schema }));
    const body = stub.calls[0]?.body as AnyBody;
    expect(body.response_format).toBeUndefined();
    expect(body.messages[0].role).toBe("system");
    expect(body.messages[0].content).toContain("Você é um jogador do amigo oculto.");
    expect(body.messages[0].content).toContain("Responda somente com um objeto JSON válido");
    expect(body.messages[0].content).toContain(JSON.stringify(schema));
    expect(result.json).toEqual({ hint: "oi" });
  });

  it("modelo só com família (override simples) não usa saída nativa", async () => {
    const stub = stubFetch(() =>
      json(familyBody("chat-completions", "m-bare", '{"hint":"x"}', { input: 1, output: 1 })),
    );
    const result = await provider(stub.fetch).generate(request("m-bare", { schema }));
    expect((stub.calls[0]?.body ?? ({} as AnyBody)).response_format).toBeUndefined();
    expect(result.json).toEqual({ hint: "x" });
  });

  it("saída nativa com cerca de código ainda é aceita (extração tolerante)", async () => {
    const stub = stubFetch(() =>
      json(
        familyBody("chat-completions", "m-chat", '```json\n{"hint":"oi"}\n```', {
          input: 2,
          output: 3,
          cost: 0.5,
        }),
      ),
    );
    const result = await provider(stub.fetch).generate(request("m-chat", { schema }));
    expect(result.json).toEqual({ hint: "oi" });
    expect(result.usage).toEqual({ inputTokens: 2, outputTokens: 3, costUsd: 0.5 });
  });
});

describe("`$schema` no caminho do prompt", () => {
  it("instrução de JSON não leva `$schema`", async () => {
    const stub = stubFetch(() =>
      json(familyBody("chat-completions", "m-plain", '{"hint":"oi"}', { input: 1, output: 1 })),
    );
    const callerSchema = { $schema: "https://json-schema.org/draft/2020-12/schema", ...schema };
    await provider(stub.fetch).generate(request("m-plain", { schema: callerSchema }));
    expect(JSON.stringify(stub.calls[0]?.body)).not.toContain("$schema");
    expect(callerSchema.$schema).toBe("https://json-schema.org/draft/2020-12/schema");
  });

  it("stripSchemaKeyword só mexe no topo e devolve o mesmo objeto se não houver `$schema`", () => {
    const nested = { type: "object", properties: { a: { $schema: "x" } } };
    expect(stripSchemaKeyword(nested)).toBe(nested);
    const top = { $schema: "x", ...nested };
    expect(stripSchemaKeyword(top)).toEqual(nested);
    expect(top.$schema).toBe("x");
  });
});

// ---------------------------------------------------------------------------------------------
// Modo estrito da OpenAI (família `responses`)

// Cópia do schema do palpite gerado por `packages/players` (`quip` opcional e anulável).
const guessSchema = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  type: "object",
  properties: {
    target: { type: "string", minLength: 1 },
    quip: { anyOf: [{ type: "string", minLength: 1 }, { type: "null" }] },
  },
  required: ["target"],
  additionalProperties: false,
};

describe("schema estrito da OpenAI", () => {
  it("família responses: palpite vai com todas as propriedades em `required`", async () => {
    const stub = stubFetch(() =>
      json(
        familyBody("responses", "m-responses", '{"target":"Kimi","quip":null}', {
          input: 1,
          output: 1,
        }),
      ),
    );
    const snapshot = structuredClone(guessSchema);
    const result = await provider(stub.fetch).generate(
      request("m-responses", { schema: guessSchema }),
    );
    const format = ((stub.calls[0]?.body ?? {}) as AnyBody).text?.format;
    expect(format.type).toBe("json_schema");
    expect(format.strict).toBe(true);
    expect(format.schema.required).toEqual(["target", "quip"]);
    expect(format.schema.properties).toEqual({
      target: { type: "string", minLength: 1 },
      quip: { anyOf: [{ type: "string", minLength: 1 }, { type: "null" }] },
    });
    expect(format.schema.additionalProperties).toBe(false);
    expect(guessSchema).toEqual(snapshot);
    expect(result.json).toEqual({ target: "Kimi", quip: null });
  });

  it.each(families.filter((c) => c.family !== "responses"))(
    "família $family: schema do palpite vai sem mudança",
    async (c) => {
      const stub = stubFetch(() =>
        json(familyBody(c.family, c.model, '{"target":"Kimi"}', { input: 1, output: 1 })),
      );
      await provider(stub.fetch).generate(request(c.model, { schema: guessSchema }));
      const structured = JSON.stringify(c.structured(stub.calls[0]?.body ?? {}));
      expect(structured).toContain('"required":["target"]');
      expect(structured).not.toContain('"required":["target","quip"]');
    },
  );

  it("toOpenAIStrictSchema: opcional vira obrigatório e anulável, em qualquer nível", () => {
    const input = {
      type: "object",
      properties: {
        a: { type: "string" },
        b: { type: ["string", "null"] },
        list: {
          type: "array",
          items: {
            type: "object",
            properties: { x: { type: "number" }, y: { type: "number" } },
            required: ["x"],
            additionalProperties: false,
          },
        },
      },
      required: ["list"],
      additionalProperties: false,
    };
    const snapshot = structuredClone(input);
    expect(toOpenAIStrictSchema(input)).toEqual({
      type: "object",
      properties: {
        a: { anyOf: [{ type: "string" }, { type: "null" }] },
        b: { type: ["string", "null"] },
        list: {
          type: "array",
          items: {
            type: "object",
            properties: {
              x: { type: "number" },
              y: { anyOf: [{ type: "number" }, { type: "null" }] },
            },
            required: ["x", "y"],
            additionalProperties: false,
          },
        },
      },
      required: ["list", "a", "b"],
      additionalProperties: false,
    });
    expect(input).toEqual(snapshot);
  });

  it("toOpenAIStrictSchema: schema já completo sai igual", () => {
    expect(toOpenAIStrictSchema(schema)).toEqual(schema);
  });
});

describe("contagem de tokens", () => {
  it("tokenCount: inteiro não negativo (NaN/negativo/infinito → 0; fração arredondada)", () => {
    expect(tokenCount(12)).toBe(12);
    expect(tokenCount(2.4)).toBe(2);
    expect(tokenCount(2.6)).toBe(3);
    expect(tokenCount(0)).toBe(0);
    expect(tokenCount(-5)).toBe(0);
    expect(tokenCount(Number.NaN)).toBe(0);
    expect(tokenCount(Number.POSITIVE_INFINITY)).toBe(0);
    expect(tokenCount(undefined)).toBe(0);
    expect(tokenCount("7")).toBe(0);
  });

  it("valores estranhos na resposta viram inteiros não negativos no usage", async () => {
    const stub = stubFetch(() =>
      json(familyBody("chat-completions", "m-chat", "oi", { input: -5, output: 2.6, cost: 0.1 })),
    );
    const result = await provider(stub.fetch).generate(request("m-chat"));
    expect(result.usage).toEqual({ inputTokens: 0, outputTokens: 3, costUsd: 0.1 });
  });
});

describe("custo", () => {
  it("usa o `cost` do Zen quando existe, mesmo com preço conhecido", async () => {
    const stub = stubFetch(() =>
      json(familyBody("chat-completions", "m-priced", "oi", { input: 1000, output: 100, cost: 7 })),
    );
    const result = await provider(stub.fetch).generate(request("m-priced"));
    expect(result.usage.costUsd).toBe(7);
  });

  it("calcula pelo preço do catálogo quando a resposta não traz custo", async () => {
    const stub = stubFetch(() =>
      json(familyBody("chat-completions", "m-priced", "oi", { input: 1000, output: 100 })),
    );
    const result = await provider(stub.fetch).generate(request("m-priced"));
    // 1000 × 2/1M + 100 × 10/1M
    expect(result.usage.costUsd).toBeCloseTo(0.003, 10);
  });

  it("custo zero (modelo grátis) é mantido", async () => {
    const stub = stubFetch(() =>
      json(familyBody("chat-completions", "m-chat", "oi", { input: 1, output: 1, cost: 0 })),
    );
    const result = await provider(stub.fetch).generate(request("m-chat"));
    expect(result.usage.costUsd).toBe(0);
  });
});

// ---------------------------------------------------------------------------------------------
// Erros

describe("erros", () => {
  it("timeout (timers falsos), sem timer pendurado", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const stub = stubFetch(hang);
    const pending = catchError(
      provider(stub.fetch).generate(request("m-chat", { timeoutMs: 1500 })),
    );
    await vi.advanceTimersByTimeAsync(1499);
    expect(stub.calls[0]?.signal?.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    const error = await pending;
    expect(error.kind).toBe("timeout");
    expect(error.retryable).toBe(true);
    expect(error.message).toContain("1500 ms");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("sucesso limpa o timer do timeout", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const stub = stubFetch(() =>
      json(familyBody("chat-completions", "m-chat", "oi", { input: 1, output: 1 })),
    );
    await provider(stub.fetch).generate(request("m-chat", { timeoutMs: 60_000 }));
    expect(vi.getTimerCount()).toBe(0);
  });

  it("429 com Retry-After em segundos", async () => {
    const stub = stubFetch(() =>
      json({ error: { message: "slow down" } }, 429, { "retry-after": "7" }),
    );
    const error = await catchError(provider(stub.fetch).generate(request("m-responses")));
    expect(error.kind).toBe("rate_limit");
    expect(error.status).toBe(429);
    expect(error.retryable).toBe(true);
    expect(error.retryAfterMs).toBe(7000);
  });

  it("429 com Retry-After em data HTTP (relógio injetado)", async () => {
    const now = Date.UTC(2026, 11, 7, 12, 0, 0);
    const stub = stubFetch(() =>
      json({ error: { message: "slow down" } }, 429, {
        "retry-after": new Date(now + 30_000).toUTCString(),
      }),
    );
    const error = await catchError(
      provider(stub.fetch, { now: () => now }).generate(request("claude-sonnet-5-5")),
    );
    expect(error.kind).toBe("rate_limit");
    expect(error.retryAfterMs).toBe(30_000);
  });

  it("429 sem Retry-After", async () => {
    const stub = stubFetch(() => json({}, 429));
    const error = await catchError(provider(stub.fetch).generate(request("m-google")));
    expect(error.kind).toBe("rate_limit");
    expect(error.retryAfterMs).toBeUndefined();
  });

  it("401 e 403 → auth, não repetível", async () => {
    for (const status of [401, 403]) {
      const stub = stubFetch(() =>
        json({ error: { message: `invalid api key ${KEY}`, key: KEY } }, status),
      );
      const error = await catchError(provider(stub.fetch).generate(request("m-chat")));
      expect(error.kind).toBe("auth");
      expect(error.status).toBe(status);
      expect(error.retryable).toBe(false);
    }
  });

  it("500 → http repetível; 400 → http não repetível; 408 → timeout", async () => {
    const e500 = await catchError(
      provider(stubFetch(() => json({ error: "boom" }, 500)).fetch).generate(request("m-chat")),
    );
    expect(e500).toMatchObject({ kind: "http", status: 500, retryable: true });
    const e400 = await catchError(
      provider(stubFetch(() => json({ error: "bad" }, 400)).fetch).generate(request("m-chat")),
    );
    expect(e400).toMatchObject({ kind: "http", status: 400, retryable: false });
    const e408 = await catchError(
      provider(stubFetch(() => json({ error: "late" }, 408)).fetch).generate(request("m-chat")),
    );
    expect(e408).toMatchObject({ kind: "timeout", status: 408, retryable: true });
  });

  it("corpo malformado → parse", async () => {
    for (const family of families) {
      const stub = stubFetch(
        () =>
          new Response("<html>oops</html>", {
            status: 200,
            headers: { "content-type": "application/json" },
          }),
      );
      const error = await catchError(provider(stub.fetch).generate(request(family.model)));
      expect(error.kind).toBe("parse");
    }
  });

  it("falha de rede → http repetível", async () => {
    const stub = stubFetch(() => {
      throw new TypeError("fetch failed");
    });
    const error = await catchError(provider(stub.fetch).generate(request("m-chat")));
    expect(error.kind).toBe("http");
    expect(error.retryable).toBe(true);
  });

  it("mensagens em português, sem cabeçalhos nem corpo da requisição, e sem `cause` do SDK", async () => {
    const stub = stubFetch(() => json({ error: "boom" }, 500));
    const error = await catchError(
      provider(stub.fetch).generate(request("m-chat", { system: "SEGREDO-DO-PROMPT" })),
    );
    expect(error.message).toBe('O Zen devolveu HTTP 500 para o modelo "m-chat".');
    expect(error.cause).toBeUndefined();
    expect(JSON.stringify(error, Object.getOwnPropertyNames(error))).not.toContain(
      "SEGREDO-DO-PROMPT",
    );
  });
});

// ---------------------------------------------------------------------------------------------
// Concorrência

describe("concorrência", () => {
  it("nunca passa de maxConcurrency e respeita a ordem de chegada", async () => {
    let inFlight = 0;
    let maxInFlight = 0;
    const started: string[] = [];
    const release: Array<() => void> = [];
    const stub = stubFetch((call) => {
      inFlight++;
      maxInFlight = Math.max(maxInFlight, inFlight);
      const content = (call.body as AnyBody).messages[1].content as string;
      started.push(content);
      return new Promise<Response>((resolve) => {
        release.push(() => {
          inFlight--;
          resolve(json(familyBody("chat-completions", "m-chat", content, { input: 1, output: 1 })));
        });
      });
    });
    const zen = provider(stub.fetch, { maxConcurrency: 2 });
    const labels = ["a", "b", "c", "d", "e", "f"];
    const all = Promise.all(
      labels.map((label) =>
        zen.generate(request("m-chat", { messages: [{ role: "user", content: label }] })),
      ),
    );
    const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
    await settle();
    expect(inFlight).toBe(2);
    while (release.length > 0 || started.length < labels.length) {
      release.shift()?.();
      await settle();
      expect(inFlight).toBeLessThanOrEqual(2);
    }
    const results = await all;
    expect(maxInFlight).toBe(2);
    expect(started).toEqual(labels);
    expect(results.map((r) => r.text)).toEqual(labels);
  });

  it("padrão de 4 chamadas simultâneas", async () => {
    let inFlight = 0;
    let maxInFlight = 0;
    const stub = stubFetch(async () => {
      inFlight++;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise((resolve) => setTimeout(resolve, 1));
      inFlight--;
      return json(familyBody("chat-completions", "m-chat", "oi", { input: 1, output: 1 }));
    });
    const zen = provider(stub.fetch);
    await Promise.all(Array.from({ length: 10 }, () => zen.generate(request("m-chat"))));
    expect(maxInFlight).toBe(4);
  });

  it("um erro libera a vaga", async () => {
    let n = 0;
    const stub = stubFetch(() => {
      n++;
      return n === 1
        ? json({}, 500)
        : json(familyBody("chat-completions", "m-chat", "oi", { input: 1, output: 1 }));
    });
    const zen = provider(stub.fetch, { maxConcurrency: 1 });
    const first = zen.generate(request("m-chat")).catch((e: unknown) => e);
    const second = zen.generate(request("m-chat"));
    expect(await first).toBeInstanceOf(ProviderError);
    expect((await second).text).toBe("oi");
  });

  it("maxConcurrency inválido", () => {
    for (const value of [0, -1, 1.5, Number.NaN]) {
      expect(() => createZenProvider({ apiKey: KEY, maxConcurrency: value })).toThrow(RangeError);
    }
    expect(() => createSemaphore(0)).toThrow(/maxConcurrency/);
  });
});

// ---------------------------------------------------------------------------------------------
// Catálogo /models

const catalogBody = {
  object: "list",
  data: [
    {
      id: "gpt-5.5",
      object: "model",
      recommended_api: "responses",
      api: { responses: { base_url: "https://opencode.ai/inference/openai/v1" } },
      capabilities: { structured_output: true },
      cost: { text: { input: { price: 5 }, output: { price: 30 } } },
    },
    {
      id: "gemini-3.5-flash",
      object: "model",
      recommended_api: "interactions",
      api: { "generate-content": {}, interactions: {} },
      capabilities: { structured_output: true },
      cost: { text: { input: { price: 1.5 }, output: { price: 9 } } },
    },
    {
      id: "claude-sonnet-5-5",
      object: "model",
      recommended_api: "messages",
      api: { messages: {} },
      capabilities: {},
      cost: { text: { input: { price: 2 }, output: { price: 10 } } },
    },
    {
      id: "novo-modelo",
      object: "model",
      recommended_api: "chat-completions",
      api: { "chat-completions": {} },
      capabilities: { structured_output: true },
    },
    { id: "text-embedding-3-small", object: "model", api: { embeddings: {} } },
  ],
};

describe("catálogo /models", () => {
  it("interpreta família, saída estruturada e preço", () => {
    const table = parseZenCatalog(catalogBody);
    expect(table["gpt-5.5"]).toEqual({
      family: "responses",
      structuredOutput: true,
      inputPricePerMillion: 5,
      outputPricePerMillion: 30,
    });
    expect(table["gemini-3.5-flash"]?.family).toBe("google");
    expect(table["claude-sonnet-5-5"]?.structuredOutput).toBe(false);
    expect(table["novo-modelo"]).toEqual({ family: "chat-completions", structuredOutput: true });
    expect(table["text-embedding-3-small"]).toBeUndefined();
    expect(parseZenCatalog(null)).toEqual({});
    expect(parseZenCatalog({ data: "x" })).toEqual({});
  });

  function routing() {
    return stubFetch((call) => {
      if (call.url === ZEN_MODELS_URL) return json(catalogBody);
      const model = call.url.includes("/google/")
        ? "gemini-3.5-flash"
        : String((call.body as AnyBody).model);
      const family: ZenFamily = call.url.endsWith("/responses")
        ? "responses"
        : call.url.endsWith("/messages")
          ? "messages"
          : call.url.includes("/google/")
            ? "google"
            : "chat-completions";
      return json(familyBody(family, model, "oi", { input: 1, output: 1 }));
    });
  }

  it("busca uma única vez, sob demanda, sem a chave", async () => {
    const stub = routing();
    const zen = createZenProvider({ apiKey: KEY, fetch: stub.fetch });
    expect(stub.calls).toHaveLength(0);

    await Promise.all([
      zen.generate(request("gpt-5.5")),
      zen.generate(request("novo-modelo")),
      zen.generate(request("gemini-3.5-flash")),
    ]);
    await zen.generate(request("claude-sonnet-5-5"));

    const catalogCalls = stub.calls.filter((c) => c.url === ZEN_MODELS_URL);
    expect(catalogCalls).toHaveLength(1);
    expect(catalogCalls[0]?.method).toBe("GET");
    expect(catalogCalls[0]?.headers.authorization).toBeUndefined();
    expect(JSON.stringify(catalogCalls[0])).not.toContain(KEY);

    const urls = stub.calls.filter((c) => c.url !== ZEN_MODELS_URL).map((c) => c.url);
    expect(urls).toEqual(
      expect.arrayContaining([
        `${ZEN_BASE_URL}/openai/v1/responses`,
        `${ZEN_BASE_URL}/openai/v1/chat/completions`,
        `${ZEN_BASE_URL}/google/v1beta/models/gemini-3.5-flash:generateContent`,
        `${ZEN_BASE_URL}/anthropic/v1/messages`,
      ]),
    );
  });

  it("catálogo decide a saída estruturada (claude sem suporte → JSON no prompt)", async () => {
    const stub = routing();
    const zen = createZenProvider({ apiKey: KEY, fetch: stub.fetch });
    await zen.generate(request("claude-sonnet-5-5", { schema })).catch(() => undefined);
    const call = stub.calls.find((c) => c.url.endsWith("/messages"));
    expect((call?.body ?? ({} as AnyBody)).output_config).toBeUndefined();
    expect(JSON.stringify((call?.body ?? ({} as AnyBody)).system)).toContain(
      "Responda somente com",
    );
  });

  it("falha do catálogo → tabela estática; não busca de novo", async () => {
    const stub = stubFetch((call) => {
      if (call.url === ZEN_MODELS_URL) return json({ error: "down" }, 503);
      return json(familyBody("chat-completions", "kimi-k3", "oi", { input: 10, output: 10 }));
    });
    const zen = createZenProvider({ apiKey: KEY, fetch: stub.fetch });
    const result = await zen.generate(request("kimi-k3"));
    // Preço da tabela estática: 10 × 3/1M + 10 × 15/1M.
    expect(result.usage.costUsd).toBeCloseTo(0.00018, 12);
    expect(stub.calls[1]?.url).toBe(`${ZEN_BASE_URL}/openai/v1/chat/completions`);

    const unknown = await catchError(zen.generate(request("modelo-inexistente")));
    expect(unknown.kind).toBe("http");
    expect(unknown.retryable).toBe(false);
    expect(unknown.message).toContain("modelo-inexistente");
    expect(stub.calls.filter((c) => c.url === ZEN_MODELS_URL)).toHaveLength(1);
  });

  it("com `models`, nunca busca o catálogo; modelo fora da tabela é erro", async () => {
    const stub = stubFetch(() =>
      json(familyBody("chat-completions", "m-chat", "oi", { input: 1, output: 1 })),
    );
    const zen = provider(stub.fetch);
    await zen.generate(request("m-chat"));
    const error = await catchError(zen.generate(request("kimi-k3")));
    expect(error.kind).toBe("http");
    expect(stub.calls.every((c) => c.url !== ZEN_MODELS_URL)).toBe(true);
  });

  it("baseUrl e modelsUrl configuráveis", async () => {
    const stub = stubFetch((call) => {
      if (call.url === "https://exemplo.test/models") return json(catalogBody);
      return json(familyBody("responses", "gpt-5.5", "oi", { input: 1, output: 1 }));
    });
    const zen = createZenProvider({
      apiKey: KEY,
      fetch: stub.fetch,
      baseUrl: "https://exemplo.test/inference/go/",
      modelsUrl: "https://exemplo.test/models",
    });
    await zen.generate(request("gpt-5.5"));
    expect(stub.calls.map((c) => c.url)).toEqual([
      "https://exemplo.test/models",
      "https://exemplo.test/inference/go/openai/v1/responses",
    ]);
  });

  it("tabela estática cobre a Clássica 8, a Clássica 8 Lite e as Festas 12", () => {
    const ids = [
      "kimi-k3",
      "gpt-5.5",
      "glm-5.3",
      "claude-sonnet-5-5",
      "deepseek-v4-pro",
      "mistral-large-4",
      "qwen3.8-max",
      "gemini-3.5-flash",
      // Clássica 8 Lite
      "claude-haiku-5-5",
      "gpt-5.6-luna",
      "gemini-3.5-flash-lite",
      "deepseek-v4.1-flash",
      "glm-5.3-flash",
      "qwen3.8-flash",
      "kimi-k3.1-pro",
      // Festa 12 e Festa 12 Lite
      "grok-4.7",
      "grok-4.5",
      "minimax-m3",
      "muse-spark-1.3",
      "muse-ember-1.0",
      "amazon-ergo-1.0",
    ];
    expect(Object.keys(zenStaticModels).sort()).toEqual([...ids].sort());
    const families = Object.fromEntries(
      Object.entries(zenStaticModels).map(([id, info]: [string, ZenModelInfo]) => [
        id,
        info.family,
      ]),
    );
    expect(families).toEqual({
      "kimi-k3": "chat-completions",
      "gpt-5.5": "responses",
      "glm-5.3": "chat-completions",
      "claude-sonnet-5-5": "messages",
      "deepseek-v4-pro": "chat-completions",
      "mistral-large-4": "chat-completions",
      "qwen3.8-max": "chat-completions",
      "gemini-3.5-flash": "google",
      "claude-haiku-5-5": "messages",
      "gpt-5.6-luna": "responses",
      "gemini-3.5-flash-lite": "google",
      "deepseek-v4.1-flash": "chat-completions",
      "glm-5.3-flash": "chat-completions",
      "qwen3.8-flash": "messages",
      "kimi-k3.1-pro": "chat-completions",
      "grok-4.7": "responses",
      "grok-4.5": "responses",
      "minimax-m3": "chat-completions",
      "muse-spark-1.3": "responses",
      "muse-ember-1.0": "responses",
      "amazon-ergo-1.0": "chat-completions",
    });
    // Sem `structured_output: true` no catálogo, o JSON é pedido no prompt.
    expect(zenStaticModels["minimax-m3"]?.structuredOutput).toBe(false);
    expect(zenStaticModels["amazon-ergo-1.0"]?.structuredOutput).toBe(false);
    expect(zenStaticModels["muse-ember-1.0"]).toEqual({
      family: "responses",
      structuredOutput: true,
      inputPricePerMillion: 0.1,
      outputPricePerMillion: 0.5,
    });
  });
});

// ---------------------------------------------------------------------------------------------
// Utilitários

describe("parseRetryAfter", () => {
  const now = Date.UTC(2026, 0, 1);
  it("segundos, data HTTP e valores inválidos", () => {
    expect(parseRetryAfter("0", now)).toBe(0);
    expect(parseRetryAfter(" 12 ", now)).toBe(12_000);
    expect(parseRetryAfter("1.5", now)).toBe(1500);
    expect(parseRetryAfter(new Date(now + 5000).toUTCString(), now)).toBe(5000);
    expect(parseRetryAfter(new Date(now - 5000).toUTCString(), now)).toBe(0);
    expect(parseRetryAfter("amanhã", now)).toBeUndefined();
    expect(parseRetryAfter("", now)).toBeUndefined();
    expect(parseRetryAfter(null, now)).toBeUndefined();
    expect(parseRetryAfter(undefined, now)).toBeUndefined();
  });
});

describe("extractJson", () => {
  it("formas toleradas", () => {
    expect(extractJson('{"a":1}')).toEqual({ ok: true, value: { a: 1 } });
    expect(extractJson('  ```json\n{"a":1}\n```  ')).toEqual({ ok: true, value: { a: 1 } });
    expect(extractJson('Aqui está: {"a":{"b":2}} espero ajudar')).toEqual({
      ok: true,
      value: { a: { b: 2 } },
    });
    expect(extractJson("[1,2]")).toEqual({ ok: true, value: [1, 2] });
    expect(extractJson("")).toEqual({ ok: false });
    expect(extractJson("nada aqui")).toEqual({ ok: false });
    expect(extractJson("{quebrado")).toEqual({ ok: false });
  });
});

describe("construção", () => {
  it("exige a chave, sem ecoar valores", () => {
    expect(() => createZenProvider({ apiKey: "" })).toThrow(/chave de API/);
    expect(() => createZenProvider({ apiKey: "   " })).toThrow(/chave de API/);
  });

  it("id do provedor", () => {
    expect(createZenProvider({ apiKey: KEY }).id).toBe("opencode-zen");
  });
});

// ---------------------------------------------------------------------------------------------
// A chave nunca aparece em erros (roda por último: varre todos os erros vistos acima)

function deepText(value: unknown, seen = new Set<unknown>()): string {
  if (value === null || value === undefined) return String(value);
  if (typeof value !== "object") return String(value);
  if (seen.has(value)) return "";
  seen.add(value);
  const parts: string[] = [];
  for (const key of Object.getOwnPropertyNames(value)) {
    parts.push(key, deepText((value as Record<string, unknown>)[key], seen));
  }
  if (value instanceof Error) parts.push(String(value), value.stack ?? "");
  return parts.join(" ");
}

describe("chave nunca vaza", () => {
  it("nenhum erro observado contém a chave (mensagem, stack, cause, campos)", () => {
    expect(errorsSeen.length).toBeGreaterThan(20);
    for (const error of errorsSeen) {
      expect(deepText(error)).not.toContain(KEY);
    }
  });
});
