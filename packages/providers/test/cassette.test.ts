import { describe, expect, it, vi } from "vitest";
import {
  assertNoSecrets,
  CassetteError,
  createMemoryCassetteStore,
  type GenerateRequest,
  type GenerateResult,
  type LlmProvider,
  ProviderError,
  parseCassette,
  requestKey,
  withCassette,
} from "../src/index.ts";

type Script = (req: GenerateRequest, call: number) => Promise<GenerateResult> | GenerateResult;

/** Provedor falso: conta as chamadas e responde conforme o roteiro. */
function fakeProvider(script: Script, id = "fake") {
  const provider = {
    id,
    calls: 0,
    async generate(req: GenerateRequest) {
      const call = provider.calls;
      provider.calls += 1;
      return script(req, call);
    },
  };
  return provider satisfies LlmProvider;
}

const echo: Script = (req, call) => ({
  text: `resposta ${call} para ${req.model}`,
  usage: { inputTokens: 10 + call, outputTokens: 5 },
  latencyMs: 100 + call,
});

function request(overrides: Partial<GenerateRequest> = {}): GenerateRequest {
  return {
    model: "modelo-a",
    system: "Você é um jogador de amigo oculto.",
    messages: [{ role: "user", content: "Dê uma dica." }],
    timeoutMs: 30_000,
    ...overrides,
  };
}

/** Provedor que falha se for chamado: prova que o replay não toca no provedor. */
function forbidden(id = "fake"): LlmProvider {
  return {
    id,
    generate() {
      throw new Error("o replay não pode chamar o provedor");
    },
  };
}

async function record(requests: GenerateRequest[], script: Script = echo) {
  const store = createMemoryCassetteStore();
  const recorder = withCassette(fakeProvider(script), { mode: "record", store });
  const results: unknown[] = [];
  for (const req of requests) {
    results.push(await recorder.generate(req).catch((error: unknown) => error));
  }
  return { store, results };
}

describe("withCassette: gravar e reproduzir", () => {
  it("ida e volta: o replay devolve o que foi gravado", async () => {
    const requests = [
      request(),
      request({ model: "modelo-b" }),
      request({ schema: { type: "object", properties: { hint: { type: "string" } } } }),
    ];
    const json = { hint: "O meu amigo oculto…" };
    const { store, results } = await record(requests, (req, call) => ({
      ...(echo(req, call) as GenerateResult),
      ...(req.schema ? { json } : {}),
    }));
    expect(store.content).toBeDefined();

    const player = withCassette(forbidden(), { store: createMemoryCassetteStore(store.content) });
    expect(player.id).toBe("fake");
    for (const [index, req] of requests.entries()) {
      expect(await player.generate(req)).toEqual(results[index]);
    }
    expect(results[2]).toMatchObject({ json });
  });

  it("modo padrão é replay e nunca chama o provedor embrulhado", async () => {
    const { store } = await record([request()]);
    const inner = fakeProvider(echo);
    const player = withCassette(inner, { store: createMemoryCassetteStore(store.content) });
    await player.generate(request());
    await expect(player.generate(request({ model: "outro" }))).rejects.toBeInstanceOf(
      CassetteError,
    );
    expect(inner.calls).toBe(0);
  });

  it("replay sem cassete falha com erro claro", async () => {
    const player = withCassette(forbidden(), { store: createMemoryCassetteStore() });
    await expect(player.generate(request())).rejects.toThrow(/Cassete não encontrado/);
  });

  it("devolve cópias: mexer no resultado não altera o cassete", async () => {
    const { store } = await record([request()]);
    const player = withCassette(forbidden(), { store: createMemoryCassetteStore(store.content) });
    const first = await player.generate(request());
    first.usage.inputTokens = 999;
    const replay = withCassette(forbidden(), { store: createMemoryCassetteStore(store.content) });
    expect((await replay.generate(request())).usage.inputTokens).toBe(10);
  });
});

describe("chave da requisição", () => {
  it("não depende da ordem das chaves dos objetos nem de timeoutMs", async () => {
    const a = request({
      timeoutMs: 1_000,
      schema: { type: "object", properties: { a: { type: "string" }, b: { type: "number" } } },
    });
    const b: GenerateRequest = {
      timeoutMs: 60_000,
      schema: { properties: { b: { type: "number" }, a: { type: "string" } }, type: "object" },
      messages: [{ content: "Dê uma dica.", role: "user" }],
      system: "Você é um jogador de amigo oculto.",
      model: "modelo-a",
    };
    expect(await requestKey(a)).toBe(await requestKey(b));

    const { store } = await record([a]);
    const player = withCassette(forbidden(), { store: createMemoryCassetteStore(store.content) });
    await expect(player.generate(b)).resolves.toMatchObject({ text: "resposta 0 para modelo-a" });
  });

  it("muda com model, system, messages ou schema", async () => {
    const base = await requestKey(request());
    const variants = [
      request({ model: "modelo-b" }),
      request({ system: "outro" }),
      request({ messages: [{ role: "assistant", content: "Dê uma dica." }] }),
      request({ messages: [] }),
      request({ schema: {} }),
    ];
    for (const variant of variants) {
      expect(await requestKey(variant)).not.toBe(base);
    }
    expect(base).toMatch(/^[0-9a-f]{64}$/);
  });

  it("ocorrências: a n-ésima requisição idêntica reproduz a n-ésima gravação; a 4ª falha", async () => {
    const same = [request(), request(), request()];
    const { store } = await record(same);
    const player = withCassette(forbidden(), { store: createMemoryCassetteStore(store.content) });
    expect((await player.generate(request())).text).toBe("resposta 0 para modelo-a");
    expect((await player.generate(request({ timeoutMs: 5 }))).text).toBe(
      "resposta 1 para modelo-a",
    );
    expect((await player.generate(request())).text).toBe("resposta 2 para modelo-a");
    await expect(player.generate(request())).rejects.toThrow(/ocorrência n=3 \(3 gravação/);
  });

  it("erro de replay resume a requisição sem expor o prompt", async () => {
    const { store } = await record([request(), request({ model: "modelo-b" })]);
    const player = withCassette(forbidden(), { store: createMemoryCassetteStore(store.content) });
    const secretPrompt = request({
      system: "SISTEMA-SENTINELA",
      messages: [{ role: "user", content: "MENSAGEM-SENTINELA" }],
    });
    const key = await requestKey(secretPrompt);
    const error = await player.generate(secretPrompt).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(CassetteError);
    const message = (error as Error).message;
    expect(message).toContain('modelo "modelo-a"');
    expect(message).toContain(key);
    expect(message).toContain("n=0");
    expect(message).toContain("2 interação(ões) e 2 chave(s)");
    expect(message).not.toContain("SENTINELA");
    expect(message).not.toContain("Dê uma dica");
  });
});

describe("erros do provedor", () => {
  it("ProviderError gravado (com usage) volta igual no replay", async () => {
    const original = new ProviderError({
      kind: "rate_limit",
      status: 429,
      retryAfterMs: 2_000,
      message: "devagar",
      usage: { inputTokens: 3, outputTokens: 0, costUsd: 0.001 },
    });
    const { store, results } = await record([request()], () => {
      throw original;
    });
    expect(results[0]).toBe(original);

    const player = withCassette(forbidden(), { store: createMemoryCassetteStore(store.content) });
    const replayed = await player.generate(request()).catch((caught: unknown) => caught);
    expect(replayed).toBeInstanceOf(ProviderError);
    const error = replayed as ProviderError;
    expect({
      name: error.name,
      message: error.message,
      kind: error.kind,
      retryable: error.retryable,
      status: error.status,
      retryAfterMs: error.retryAfterMs,
      usage: error.usage,
    }).toEqual({
      name: "ProviderError",
      message: "devagar",
      kind: "rate_limit",
      retryable: true,
      status: 429,
      retryAfterMs: 2_000,
      usage: { inputTokens: 3, outputTokens: 0, costUsd: 0.001 },
    });
  });

  it("retryable explícito é preservado", async () => {
    const { store } = await record([request()], () => {
      throw new ProviderError({ kind: "http", status: 400, retryable: true });
    });
    const player = withCassette(forbidden(), { store: createMemoryCassetteStore(store.content) });
    await expect(player.generate(request())).rejects.toMatchObject({
      kind: "http",
      retryable: true,
    });
  });

  it("erro que não é ProviderError não é gravado", async () => {
    const { store, results } = await record([request()], () => {
      throw new TypeError("bug");
    });
    expect(results[0]).toBeInstanceOf(TypeError);
    expect(store.content).toBeUndefined();
  });
});

describe("formato do arquivo", () => {
  it("texto exato: versão, provedor, interações, 2 espaços e quebra de linha final", async () => {
    const store = createMemoryCassetteStore();
    const recorder = withCassette(
      fakeProvider((_req, call) => {
        if (call === 1) {
          throw new ProviderError({ kind: "timeout", usage: { inputTokens: 1, outputTokens: 0 } });
        }
        return {
          text: '{"hint":"oi"}',
          json: { hint: "oi" },
          usage: { inputTokens: 7, outputTokens: 3, costUsd: 0.5 },
          latencyMs: 42,
        };
      }),
      { mode: "record", store },
    );
    const req = request({ schema: { type: "object" } });
    await recorder.generate(req);
    await recorder.generate(req).catch(() => {});
    const key = "d2b6f05725334226ad991170866ed3d521192d5f702cfc30a89390c926b00fbb";
    expect(await requestKey(req)).toBe(key);
    expect(store.content).toBe(`{
  "version": 1,
  "provider": "fake",
  "interactions": [
    {
      "key": "${key}",
      "n": 0,
      "request": {
        "model": "modelo-a",
        "system": "Você é um jogador de amigo oculto.",
        "messages": [
          {
            "role": "user",
            "content": "Dê uma dica."
          }
        ],
        "schema": {
          "type": "object"
        }
      },
      "response": {
        "text": "{\\"hint\\":\\"oi\\"}",
        "json": {
          "hint": "oi"
        },
        "usage": {
          "inputTokens": 7,
          "outputTokens": 3,
          "costUsd": 0.5
        },
        "latencyMs": 42
      }
    },
    {
      "key": "${key}",
      "n": 1,
      "request": {
        "model": "modelo-a",
        "system": "Você é um jogador de amigo oculto.",
        "messages": [
          {
            "role": "user",
            "content": "Dê uma dica."
          }
        ],
        "schema": {
          "type": "object"
        }
      },
      "error": {
        "kind": "timeout",
        "message": "O provedor não respondeu a tempo.",
        "retryable": true,
        "usage": {
          "inputTokens": 1,
          "outputTokens": 0
        }
      }
    }
  ]
}
`);
    expect(store.content).not.toContain("timeoutMs");
  });

  it("interações ordenadas por (key, n), não por ordem de chegada", async () => {
    const requests = ["a", "b", "c", "d", "e"].map((model) => request({ model }));
    const { store } = await record([...requests, ...requests]);
    const cassette = await parseCassette(store.content ?? "");
    const order = cassette.interactions.map((item) => [item.key, item.n] as const);
    const sorted = [...order].sort((x, y) => (x[0] === y[0] ? x[1] - y[1] : x[0] < y[0] ? -1 : 1));
    expect(order).toEqual(sorted);
    expect(order.map(([, n]) => n)).toEqual([0, 1, 0, 1, 0, 1, 0, 1, 0, 1]);
  });

  it("cassete malformado falha com erro claro em pt-BR", async () => {
    const { store } = await record([request()]);
    const good = JSON.parse(store.content ?? "");
    const cases: [string, RegExp][] = [
      ["não é json", /não é JSON válido/],
      [JSON.stringify({ ...good, version: 2 }), /campos inválidos ou ausentes em version/],
      [JSON.stringify({ ...good, interactions: [{ key: "x" }] }), /interactions\[0\]/],
      [
        JSON.stringify({ ...good, interactions: [{ ...good.interactions[0], extra: 1 }] }),
        /Cassete malformado/,
      ],
      [
        JSON.stringify({ ...good, interactions: [good.interactions[0], good.interactions[0]] }),
        /repete a chave/,
      ],
      [
        JSON.stringify({
          ...good,
          interactions: [
            { ...good.interactions[0], request: { ...good.interactions[0].request, model: "z" } },
          ],
        }),
        /não confere com a requisição/,
      ],
    ];
    for (const [text, pattern] of cases) {
      const player = withCassette(forbidden(), { store: createMemoryCassetteStore(text) });
      const error = await player.generate(request()).catch((caught: unknown) => caught);
      expect(error).toBeInstanceOf(CassetteError);
      expect((error as Error).message).toMatch(pattern);
    }
  });

  it("provedor diferente do gravado falha", async () => {
    const { store } = await record([request()]);
    const player = withCassette(forbidden("outro-provedor"), {
      store: createMemoryCassetteStore(store.content),
    });
    await expect(player.generate(request())).rejects.toThrow(
      'O cassete foi gravado com o provedor "fake", não com "outro-provedor".',
    );
  });
});

describe("detector de segredos", () => {
  const leaks: [string, Script][] = [
    ["sk- na resposta", () => ({ ...base(), text: "minha chave é sk-abcdEFGH1234ijkl" })],
    ["Bearer na resposta", () => ({ ...base(), text: "use Bearer abc.def" })],
    ["propriedade authorization no json", () => ({ ...base(), json: { Authorization: "x" } })],
    ["propriedade api_key no json", () => ({ ...base(), json: { nested: [{ api_key: "x" }] } })],
    [
      "token base64 longo",
      () => ({ ...base(), text: "token: AbCdEfGhIjKlMnOpQrStUvWxYz0123456789xyz" }),
    ],
    ["token hex longo", () => ({ ...base(), text: `id ${"a1".repeat(20)}` })],
    [
      "sk- na mensagem de erro",
      () => {
        throw new ProviderError({ kind: "auth", message: "chave sk-proj_0123456789 recusada" });
      },
    ],
  ];

  for (const [name, script] of leaks) {
    it(`recusa gravar: ${name}`, async () => {
      const store = createMemoryCassetteStore();
      const recorder = withCassette(fakeProvider(script), { mode: "record", store });
      const error = await recorder.generate(request()).catch((caught: unknown) => caught);
      expect(error).toBeInstanceOf(CassetteError);
      expect((error as Error).message).toMatch(/parece conter uma credencial/);
      expect((error as Error).message).not.toMatch(/sk-abcd|sk-proj|Bearer abc|AbCdEf|a1a1a1/);
      expect(store.content).toBeUndefined();
      expect(store.writes).toBe(0);
    });
  }

  it("interação recusada não contamina as seguintes", async () => {
    const store = createMemoryCassetteStore();
    const recorder = withCassette(
      fakeProvider((req, call) =>
        call === 0 ? { ...base(), text: "sk-abcdEFGH1234ijkl" } : echo(req, call),
      ),
      { mode: "record", store },
    );
    await expect(recorder.generate(request())).rejects.toBeInstanceOf(CassetteError);
    await recorder.generate(request({ model: "b" }));
    expect((await parseCassette(store.content ?? "")).interactions).toHaveLength(1);
  });

  it("assertNoSecrets aceita o hash da chave e texto comum", async () => {
    const { store } = await record([request()]);
    expect(() => assertNoSecrets(store.content ?? "")).not.toThrow();
    expect(() =>
      assertNoSecrets("O meu amigo oculto adora sketches e caminhos/de/arquivo"),
    ).not.toThrow();
  });

  it("assertNoSecrets só isenta o hash no campo key das interações", () => {
    const hash = "a".repeat(64);
    expect(() => assertNoSecrets(JSON.stringify({ interactions: [{ key: hash }] }))).not.toThrow();
    expect(() => assertNoSecrets(JSON.stringify({ interactions: [{ other: hash }] }))).toThrow(
      CassetteError,
    );
    expect(() => assertNoSecrets(JSON.stringify({ key: hash }))).toThrow(CassetteError);
    expect(() => assertNoSecrets("Authorization: abc")).toThrow(CassetteError);
    expect(() => assertNoSecrets(JSON.stringify({ "x-api-key": "1" }))).toThrow(CassetteError);
  });
});

function base(): GenerateResult {
  return { text: "ok", usage: { inputTokens: 1, outputTokens: 1 }, latencyMs: 1 };
}

type Deferred<T> = {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason: unknown) => void;
};

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** Provedor cujas respostas só chegam quando o teste mandar, na ordem que o teste escolher. */
function controlledProvider() {
  const calls: { req: GenerateRequest; result: Deferred<GenerateResult> }[] = [];
  const provider: LlmProvider = {
    id: "fake",
    generate(req) {
      const result = deferred<GenerateResult>();
      calls.push({ req, result });
      return result.promise;
    },
  };
  return { provider, calls };
}

describe("gravação concorrente", () => {
  const requests = () => [
    request(),
    request({ model: "b" }),
    request(),
    request(),
    request({ model: "b" }),
  ];

  /** Grava 5 chamadas simultâneas e as completa na ordem `completion` (índices das chamadas). */
  async function recordWithCompletionOrder(completion: number[]) {
    const store = createMemoryCassetteStore();
    const { provider, calls } = controlledProvider();
    const recorder = withCassette(provider, { mode: "record", store });
    const reqs = requests();
    const pending = reqs.map((req) => recorder.generate(req));
    // O provedor recebe todas as chamadas já, na ordem em que foram feitas.
    expect(calls.map((call) => call.req)).toEqual(reqs);
    for (const index of completion) {
      const call = calls[index];
      if (call === undefined) throw new Error(`chamada ${index} inexistente`);
      call.result.resolve({ ...base(), text: `${call.req.model}#${index}` });
      await pending[index];
    }
    const results = await Promise.all(pending);
    return { store, results, requests: reqs };
  }

  it("o arquivo final não depende da ordem em que as chamadas terminam", async () => {
    const reverse = await recordWithCompletionOrder([4, 3, 2, 1, 0]);
    const forward = await recordWithCompletionOrder([0, 1, 2, 3, 4]);
    const mixed = await recordWithCompletionOrder([2, 0, 4, 1, 3]);
    expect(reverse.store.content).toBe(forward.store.content);
    expect(mixed.store.content).toBe(forward.store.content);
    expect(reverse.store.writes).toBe(5);

    const player = withCassette(forbidden(), {
      store: createMemoryCassetteStore(reverse.store.content),
    });
    const replayed = await Promise.all(reverse.requests.map((req) => player.generate(req)));
    expect(replayed.map((result) => result.text)).toEqual(reverse.results.map((r) => r.text));
    expect(replayed.map((result) => result.text)).toEqual([
      "modelo-a#0",
      "b#1",
      "modelo-a#2",
      "modelo-a#3",
      "b#4",
    ]);
  });

  it("o provedor é chamado na ordem das chamadas mesmo se o hash terminar fora de ordem", async () => {
    // O hash (Web Crypto) roda fora da thread principal e pode terminar em qualquer ordem. Aqui o
    // teste controla cada digest e faz o da primeira chamada terminar por último.
    const realDigest = crypto.subtle.digest.bind(crypto.subtle);
    type DigestData = Parameters<typeof crypto.subtle.digest>[1];
    const digests: { data: DigestData; done: Deferred<ArrayBuffer> }[] = [];
    const spy = vi.spyOn(crypto.subtle, "digest").mockImplementation((_algorithm, data) => {
      const done = deferred<ArrayBuffer>();
      digests.push({ data, done });
      return done.promise;
    });
    const flush = async () => {
      for (let i = 0; i < 50; i += 1) await Promise.resolve();
    };
    try {
      const store = createMemoryCassetteStore();
      const { provider, calls } = controlledProvider();
      const recorder = withCassette(provider, { mode: "record", store });
      const reqs = [request(), request({ model: "b" }), request()];
      const pending = reqs.map((req) => recorder.generate(req));
      expect(digests).toHaveLength(3);
      for (const index of [1, 2, 0]) {
        const digest = digests[index];
        if (digest === undefined) throw new Error(`digest ${index} inexistente`);
        digest.done.resolve(await realDigest("SHA-256", digest.data));
        await flush();
      }
      // `parseCassette` recalcula os hashes: daqui em diante, o digest de verdade.
      spy.mockRestore();
      expect(calls.map((call) => call.req.model)).toEqual(["modelo-a", "b", "modelo-a"]);
      calls.forEach((call, index) => {
        call.result.resolve({ ...base(), text: `${call.req.model}#${index}` });
      });
      await Promise.all(pending);
      const cassette = await parseCassette(store.content ?? "");
      const sameRequest = cassette.interactions
        .filter((item) => item.request.model === "modelo-a")
        .map((item) => [item.n, item.response?.text]);
      expect(sameRequest).toEqual([
        [0, "modelo-a#0"],
        [1, "modelo-a#2"],
      ]);
    } finally {
      spy.mockRestore();
    }
  });
});
