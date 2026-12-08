// Interface dos provedores de LLM (SPEC §6.2). Só tipos e erro: sem código de rede.

export {
  assertNoSecrets,
  type Cassette,
  CassetteError,
  type CassetteErrorRecord,
  type CassetteInteraction,
  type CassetteMode,
  type CassetteOptions,
  type CassetteRequest,
  type CassetteResponse,
  type CassetteStore,
  canonicalJson,
  createMemoryCassetteStore,
  findSecrets,
  normalizeRequest,
  parseCassette,
  requestKey,
  serializeCassette,
  withCassette,
} from "./cassette.ts";

export type Message = { role: "user" | "assistant"; content: string };

export type JsonSchema = Record<string, unknown>;

/** Mesmos campos de `EventMeta.usage` (SPEC §7). */
export type Usage = { inputTokens: number; outputTokens: number; costUsd?: number };

export type GenerateRequest = {
  model: string;
  system: string;
  messages: Message[];
  /** Saída estruturada, quando suportada pelo modelo. */
  schema?: JsonSchema;
  timeoutMs: number;
};

export type GenerateResult = {
  text: string;
  json?: unknown;
  usage: Usage;
  latencyMs: number;
};

export interface LlmProvider {
  /** Ex.: "opencode-zen". */
  id: string;
  generate(req: GenerateRequest): Promise<GenerateResult>;
}

export const ProviderErrorKind = {
  timeout: "timeout",
  rateLimit: "rate_limit",
  auth: "auth",
  http: "http",
  parse: "parse",
} as const;

export type ProviderErrorKind = (typeof ProviderErrorKind)[keyof typeof ProviderErrorKind];

export type ProviderErrorOptions = {
  kind: ProviderErrorKind;
  message?: string;
  /** Código HTTP, quando houver. */
  status?: number;
  /** Espera sugerida pelo servidor (ex.: cabeçalho Retry-After), em ms. */
  retryAfterMs?: number;
  /** Sobrescreve o padrão do `kind`. */
  retryable?: boolean;
  /** Consumo de uma chamada que falhou mas já gastou tokens (SPEC §11). */
  usage?: Usage;
  cause?: unknown;
};

const defaultMessages: Record<ProviderErrorKind, string> = {
  timeout: "O provedor não respondeu a tempo.",
  rate_limit: "O provedor limitou a taxa de chamadas.",
  auth: "O provedor recusou a credencial.",
  http: "O provedor devolveu um erro HTTP.",
  parse: "A resposta do provedor não pôde ser interpretada.",
};

/**
 * Padrão de `retryable` por tipo:
 * - `timeout` e `rate_limit`: sim (falha transitória);
 * - `auth`: não (repetir não muda a credencial);
 * - `parse`: sim (uma nova geração pode produzir saída válida);
 * - `http`: sim só para status 5xx; demais casos, não, salvo `retryable` explícito.
 */
function defaultRetryable(kind: ProviderErrorKind, status: number | undefined): boolean {
  switch (kind) {
    case "timeout":
    case "rate_limit":
    case "parse":
      return true;
    case "auth":
      return false;
    case "http":
      return status !== undefined && status >= 500;
  }
}

export class ProviderError extends Error {
  readonly kind: ProviderErrorKind;
  readonly retryable: boolean;
  readonly status?: number;
  readonly retryAfterMs?: number;
  readonly usage?: Usage;

  constructor(options: ProviderErrorOptions) {
    super(options.message ?? defaultMessages[options.kind], { cause: options.cause });
    this.name = "ProviderError";
    this.kind = options.kind;
    this.status = options.status;
    this.retryAfterMs = options.retryAfterMs;
    this.usage = options.usage;
    this.retryable = options.retryable ?? defaultRetryable(options.kind, options.status);
  }
}

/** Verdadeiro só para `ProviderError` com `retryable`; qualquer outro valor não é repetido. */
export function isRetryable(error: unknown): boolean {
  return error instanceof ProviderError && error.retryable;
}

/** Soma dois `Usage` (SPEC §11: chamadas que falharam também contam). `costUsd` só some se faltar nos dois. */
export function addUsage(a: Usage, b: Usage): Usage {
  const sum: Usage = {
    inputTokens: a.inputTokens + b.inputTokens,
    outputTokens: a.outputTokens + b.outputTokens,
  };
  if (a.costUsd !== undefined || b.costUsd !== undefined) {
    sum.costUsd = (a.costUsd ?? 0) + (b.costUsd ?? 0);
  }
  return sum;
}
