// Cassetes: gravam e reproduzem chamadas de `generate` de um `LlmProvider` (SPEC §13).
// Embrulham o provedor, não o HTTP: a chave de API vive só nos cabeçalhos do adaptador e nunca
// entra na requisição normalizada que é gravada. O armazenamento é injetado (sem `node:fs`), para
// o pacote continuar usando só APIs web.

import { z } from "zod";
import type {
  GenerateRequest,
  GenerateResult,
  JsonSchema,
  LlmProvider,
  Message,
  ProviderErrorKind,
  Usage,
} from "./index.ts";
import { ProviderError } from "./index.ts";

export type CassetteMode = "record" | "replay";

/** Um cassete = um texto JSON. Quem injeta decide onde ele mora (arquivo, memória…). */
export type CassetteStore = {
  /** Devolve o conteúdo atual, ou `undefined` se o cassete ainda não existe. */
  read(): Promise<string | undefined>;
  write(content: string): Promise<void>;
};

export type CassetteOptions = {
  /** Padrão: `replay` (o que o CI usa). `record` chama o provedor de verdade e grava. */
  mode?: CassetteMode;
  store: CassetteStore;
};

/** Requisição normalizada: só o que define a resposta. `timeoutMs` fica de fora. */
export type CassetteRequest = {
  model: string;
  system: string;
  messages: Message[];
  schema?: JsonSchema;
};

export type CassetteResponse = GenerateResult;

export type CassetteErrorRecord = {
  kind: ProviderErrorKind;
  message: string;
  retryable: boolean;
  status?: number;
  retryAfterMs?: number;
  usage?: Usage;
};

export type CassetteInteraction = {
  /** SHA-256 (hex) da requisição normalizada. */
  key: string;
  /** Ocorrência: a n-ésima requisição idêntica (0, 1, 2…) reproduz a n-ésima gravação. */
  n: number;
  request: CassetteRequest;
} & (
  | { response: CassetteResponse; error?: never }
  | { error: CassetteErrorRecord; response?: never }
);

export type Cassette = {
  version: 1;
  provider: string;
  interactions: CassetteInteraction[];
};

export class CassetteError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CassetteError";
  }
}

// ---------------------------------------------------------------------------------------------
// Chave da requisição

/** Remove `timeoutMs` e qualquer campo extra; mensagens ficam só com `role` e `content`. */
export function normalizeRequest(req: GenerateRequest): CassetteRequest {
  const normalized: CassetteRequest = {
    model: req.model,
    system: req.system,
    messages: req.messages.map((message) => ({ role: message.role, content: message.content })),
  };
  if (req.schema !== undefined) normalized.schema = structuredClone(req.schema);
  return normalized;
}

/** JSON com as chaves de objeto ordenadas, em qualquer profundidade (ordem de arrays mantida). */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(sortKeys(value));
}

function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (value !== null && typeof value === "object") {
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(value).sort()) {
      sorted[key] = sortKeys((value as Record<string, unknown>)[key]);
    }
    return sorted;
  }
  return value;
}

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** Chave de uma requisição: SHA-256 hex do JSON canônico de `{ model, system, messages, schema }`. */
export function requestKey(req: GenerateRequest | CassetteRequest): Promise<string> {
  return sha256Hex(canonicalJson(normalizeRequest({ timeoutMs: 0, ...req })));
}

// ---------------------------------------------------------------------------------------------
// Detector de segredos
//
// Heurística, não garantia. Recusa:
// - nomes de propriedade parecidos com credencial (`authorization`, `api-key`, `apiKey`,
//   `x-api-key`…), em qualquer profundidade;
// - textos com `sk-` seguido de 8+ caracteres de token, `Bearer <algo>` ou `Authorization:`;
// - tokens longos (33+ caracteres) que parecem aleatórios: só hex, ou base64/base64url com
//   maiúsculas, minúsculas e dígitos misturados.
// A única exceção é o campo `key` de cada interação, que é o hash SHA-256 da requisição.
// Limites conhecidos: não pega chaves curtas (≤ 32 caracteres sem prefixo conhecido), chaves só
// com minúsculas e dígitos fora de hex, nem segredos partidos em pedaços ou codificados de outro
// jeito. Pode dar falso positivo em textos com hashes ou identificadores longos. Por isso o
// mantenedor ainda revisa todo cassete antes do commit (M3-07).

const SECRET_PROPERTY = /authorization|api[-_]?key|^x-api-key$/i;

const SECRET_PATTERNS: readonly { name: string; test: (text: string) => boolean }[] = [
  { name: "prefixo sk-", test: (text) => /(^|[^A-Za-z0-9])sk-[A-Za-z0-9_-]{8,}/.test(text) },
  { name: "Bearer", test: (text) => /\bbearer\s+\S+/i.test(text) },
  { name: "cabeçalho Authorization", test: (text) => /\bauthorization\s*:/i.test(text) },
  { name: "token hex longo", test: (text) => /[0-9a-fA-F]{33,}/.test(text) },
  {
    name: "token base64 longo",
    test: (text) =>
      (text.match(/[A-Za-z0-9+/_-]{33,}={0,2}/g) ?? []).some(
        (token) => /[a-z]/.test(token) && /[A-Z]/.test(token) && /[0-9]/.test(token),
      ),
  },
];

const HASH = /^[0-9a-f]{64}$/;

function isInteractionKey(path: readonly (string | number)[], value: string): boolean {
  return (
    path.length === 3 &&
    path[0] === "interactions" &&
    typeof path[1] === "number" &&
    path[2] === "key" &&
    HASH.test(value)
  );
}

function formatPath(path: readonly (string | number)[]): string {
  let result = "";
  for (const segment of path) {
    if (typeof segment === "number") result += `[${segment}]`;
    else result += result === "" ? segment : `.${segment}`;
  }
  return result === "" ? "(raiz)" : result;
}

/** Lista onde há algo com cara de segredo. Nunca repete o valor suspeito na mensagem. */
export function findSecrets(value: unknown, path: (string | number)[] = []): string[] {
  const found: string[] = [];
  if (typeof value === "string") {
    if (isInteractionKey(path, value)) return found;
    for (const pattern of SECRET_PATTERNS) {
      if (pattern.test(value)) found.push(`${formatPath(path)}: ${pattern.name}`);
    }
  } else if (Array.isArray(value)) {
    value.forEach((item, index) => {
      found.push(...findSecrets(item, [...path, index]));
    });
  } else if (value !== null && typeof value === "object") {
    for (const [name, item] of Object.entries(value)) {
      const itemPath = [...path, name];
      if (SECRET_PROPERTY.test(name)) {
        found.push(`${formatPath(itemPath)}: nome de propriedade de credencial`);
      }
      found.push(...findSecrets(name, [...path, `<nome ${name.length} car.>`]));
      found.push(...findSecrets(item, itemPath));
    }
  }
  return found;
}

/**
 * Falha se o texto (de preferência o JSON de um cassete) tiver algo com cara de segredo.
 * Texto que não é JSON é verificado como um texto só.
 */
export function assertNoSecrets(text: string): void {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    value = text;
  }
  const found = findSecrets(value);
  if (found.length > 0) {
    throw new CassetteError(
      `O cassete parece conter uma credencial e não foi gravado (${found.join("; ")}).`,
    );
  }
}

// ---------------------------------------------------------------------------------------------
// Formato do arquivo

const usageSchema = z.strictObject({
  inputTokens: z.number(),
  outputTokens: z.number(),
  costUsd: z.number().optional(),
});

const providerErrorKinds = ["timeout", "rate_limit", "auth", "http", "parse"] as const;
// Garante em tempo de compilação que a lista acima cobre `ProviderErrorKind`.
const _kindsCheck: ProviderErrorKind extends (typeof providerErrorKinds)[number] ? true : false =
  true;
void _kindsCheck;

const requestSchema = z.strictObject({
  model: z.string(),
  system: z.string(),
  messages: z.array(z.strictObject({ role: z.enum(["user", "assistant"]), content: z.string() })),
  schema: z.record(z.string(), z.unknown()).optional(),
});

const interactionBase = {
  key: z.string().regex(HASH),
  n: z.number().int().nonnegative(),
  request: requestSchema,
};

const interactionSchema = z.union([
  z.strictObject({
    ...interactionBase,
    response: z.strictObject({
      text: z.string(),
      json: z.unknown().optional(),
      usage: usageSchema,
      latencyMs: z.number(),
    }),
  }),
  z.strictObject({
    ...interactionBase,
    error: z.strictObject({
      kind: z.enum(providerErrorKinds),
      message: z.string(),
      retryable: z.boolean(),
      status: z.number().optional(),
      retryAfterMs: z.number().optional(),
      usage: usageSchema.optional(),
    }),
  }),
]);

const cassetteSchema = z.strictObject({
  version: z.literal(1),
  provider: z.string(),
  interactions: z.array(interactionSchema),
});

/** Lê e valida um cassete. Falha com `CassetteError` em pt-BR se o arquivo estiver malformado. */
export async function parseCassette(text: string): Promise<Cassette> {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new CassetteError("Cassete malformado: o conteúdo não é JSON válido.");
  }
  const result = cassetteSchema.safeParse(raw);
  if (!result.success) {
    const problems = result.error.issues.map((issue) =>
      formatPath(issue.path as (string | number)[]),
    );
    throw new CassetteError(
      `Cassete malformado: campos inválidos ou ausentes em ${[...new Set(problems)].join(", ")}.`,
    );
  }
  const cassette = result.data as Cassette;
  const seen = new Set<string>();
  for (const [index, interaction] of cassette.interactions.entries()) {
    const id = `${interaction.key}:${interaction.n}`;
    if (seen.has(id)) {
      throw new CassetteError(
        `Cassete malformado: interactions[${index}] repete a chave e a ocorrência n=${interaction.n}.`,
      );
    }
    seen.add(id);
    if ((await requestKey(interaction.request)) !== interaction.key) {
      throw new CassetteError(
        `Cassete malformado: a chave de interactions[${index}] não confere com a requisição gravada.`,
      );
    }
  }
  return cassette;
}

/** Ordena por (key, n) e serializa com 2 espaços e quebra de linha final. */
export function serializeCassette(cassette: Cassette): string {
  const interactions = [...cassette.interactions].sort((a, b) =>
    a.key === b.key ? a.n - b.n : a.key < b.key ? -1 : 1,
  );
  return `${JSON.stringify({ version: cassette.version, provider: cassette.provider, interactions }, null, 2)}\n`;
}

// ---------------------------------------------------------------------------------------------
// Gravação e reprodução

function copyUsage(usage: Usage): Usage {
  const copy: Usage = { inputTokens: usage.inputTokens, outputTokens: usage.outputTokens };
  if (usage.costUsd !== undefined) copy.costUsd = usage.costUsd;
  return copy;
}

function toResponseRecord(result: GenerateResult): CassetteResponse {
  // Ordem de campos do formato: text, json?, usage, latencyMs.
  return {
    text: result.text,
    ...(result.json === undefined ? {} : { json: structuredClone(result.json) }),
    usage: copyUsage(result.usage),
    latencyMs: result.latencyMs,
  };
}

function toErrorRecord(error: ProviderError): CassetteErrorRecord {
  const record: CassetteErrorRecord = {
    kind: error.kind,
    message: error.message,
    retryable: error.retryable,
  };
  if (error.status !== undefined) record.status = error.status;
  if (error.retryAfterMs !== undefined) record.retryAfterMs = error.retryAfterMs;
  if (error.usage !== undefined) record.usage = copyUsage(error.usage);
  return record;
}

function fromErrorRecord(record: CassetteErrorRecord): ProviderError {
  return new ProviderError({
    kind: record.kind,
    message: record.message,
    retryable: record.retryable,
    status: record.status,
    retryAfterMs: record.retryAfterMs,
    usage: record.usage === undefined ? undefined : copyUsage(record.usage),
  });
}

/** Armazenamento em memória, para testes. `content` mostra o último texto gravado. */
export function createMemoryCassetteStore(initial?: string): CassetteStore & {
  readonly content: string | undefined;
  readonly writes: number;
} {
  let content = initial;
  let writes = 0;
  return {
    get content() {
      return content;
    },
    get writes() {
      return writes;
    },
    async read() {
      return content;
    },
    async write(next) {
      content = next;
      writes += 1;
    },
  };
}

/**
 * Embrulha um provedor com um cassete.
 *
 * - `replay` (padrão): nunca chama o provedor embrulhado. Serve as interações gravadas; uma
 *   requisição sem gravação falha com `CassetteError` (resumo da requisição, sem o prompt).
 * - `record`: começa um cassete vazio (sobrescreve o anterior), chama o provedor, grava cada
 *   resposta ou `ProviderError` e persiste o cassete inteiro depois de cada chamada. Antes de
 *   gravar, o detector de segredos roda; se achar algo, a chamada falha e nada é escrito.
 *
 * A ocorrência `n` é atribuída na ordem das chamadas (de forma síncrona, antes do hash), então a
 * n-ésima requisição idêntica sempre corresponde à n-ésima gravação. As escritas passam por uma
 * fila; o arquivo é ordenado por (key, n), então o conteúdo final não depende da ordem em que as
 * chamadas concorrentes terminam, só da ordem em que foram feitas.
 */
export function withCassette(provider: LlmProvider, options: CassetteOptions): LlmProvider {
  const mode = options.mode ?? "replay";
  const { store } = options;
  const occurrences = new Map<string, number>();

  function nextOccurrence(normalized: CassetteRequest): number {
    const canonical = canonicalJson(normalized);
    const n = occurrences.get(canonical) ?? 0;
    occurrences.set(canonical, n + 1);
    return n;
  }

  if (mode === "replay") {
    let loaded: Promise<Map<string, CassetteInteraction>> | undefined;
    const load = () => {
      loaded ??= (async () => {
        const text = await store.read();
        if (text === undefined) {
          throw new CassetteError("Cassete não encontrado; grave-o antes com o modo record.");
        }
        const cassette = await parseCassette(text);
        if (cassette.provider !== provider.id) {
          throw new CassetteError(
            `O cassete foi gravado com o provedor "${cassette.provider}", não com "${provider.id}".`,
          );
        }
        return new Map(cassette.interactions.map((item) => [`${item.key}:${item.n}`, item]));
      })();
      return loaded;
    };

    return {
      id: provider.id,
      async generate(req) {
        const normalized = normalizeRequest(req);
        const n = nextOccurrence(normalized);
        const [interactions, key] = await Promise.all([load(), requestKey(normalized)]);
        const interaction = interactions.get(`${key}:${n}`);
        if (interaction === undefined) {
          const recorded = [...interactions.values()].filter((item) => item.key === key).length;
          const keys = new Set([...interactions.values()].map((item) => item.key)).size;
          throw new CassetteError(
            `Cassete sem gravação para a requisição: modelo "${normalized.model}", chave ${key}, ` +
              `ocorrência n=${n} (${recorded} gravação(ões) para esta chave). ` +
              `O cassete tem ${interactions.size} interação(ões) e ${keys} chave(s) distinta(s). ` +
              "Grave de novo com o modo record.",
          );
        }
        if (interaction.error !== undefined) throw fromErrorRecord(interaction.error);
        return structuredClone(interaction.response);
      },
    };
  }

  const recorded = new Map<string, CassetteInteraction>();
  let queue: Promise<void> = Promise.resolve();

  function persist(): Promise<void> {
    const write = queue.then(() => {
      const text = serializeCassette({
        version: 1,
        provider: provider.id,
        interactions: [...recorded.values()],
      });
      assertNoSecrets(text);
      return store.write(text);
    });
    queue = write.catch(() => {});
    return write;
  }

  async function remember(interaction: CassetteInteraction): Promise<void> {
    // Verifica a interação sozinha antes de aceitá-la, para não contaminar o cassete inteiro.
    assertNoSecrets(
      JSON.stringify({ version: 1, provider: provider.id, interactions: [interaction] }),
    );
    recorded.set(`${interaction.key}:${interaction.n}`, interaction);
    await persist();
  }

  return {
    id: provider.id,
    async generate(req) {
      const normalized = normalizeRequest(req);
      const n = nextOccurrence(normalized);
      // O hash roda em paralelo: o provedor é chamado já, de forma síncrona, para receber as
      // chamadas na mesma ordem em que foram feitas. Esperar o hash antes reordenava as chamadas
      // (o digest do Web Crypto termina em ordem imprevisível), e um provedor sensível à ordem
      // (roteiro de teste, fila de concorrência) gravava um cassete diferente a cada execução.
      const keyPromise = requestKey(normalized);
      // Marca a rejeição como tratada já na criação: se o digest falhar enquanto o provedor ainda
      // responde, ninguém está esperando `keyPromise` e o runtime acusaria rejeição não tratada.
      // O erro continua chegando a quem faz `await keyPromise` abaixo.
      keyPromise.catch(() => {});
      // Se o hash falhar, esse erro é o que sobe nos três caminhos (resposta, ProviderError ou
      // outro erro do provedor), nada é gravado e a resposta do provedor se perde. Aceitável: o
      // SHA-256 do Web Crypto sobre um texto não falha na prática.
      let result: GenerateResult;
      try {
        result = await provider.generate(req);
      } catch (error) {
        const key = await keyPromise;
        if (error instanceof ProviderError) {
          await remember({ key, n, request: normalized, error: toErrorRecord(error) });
        }
        throw error;
      }
      const key = await keyPromise;
      await remember({ key, n, request: normalized, response: toResponseRecord(result) });
      return result;
    },
  };
}
