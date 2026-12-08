// Conversão de erros do AI SDK em `ProviderError` (regras do M3-01).
// Nunca usa o erro do SDK como `cause` nem copia a mensagem dele: o `APICallError` carrega a URL,
// o corpo da requisição (o prompt) e o corpo da resposta. Só status e Retry-After são aproveitados.

import { APICallError } from "ai";
import { ProviderError, type Usage } from "../index.ts";

/**
 * Interpreta `Retry-After` em segundos ou como data HTTP. Devolve milissegundos (≥ 0) ou
 * `undefined` se o valor faltar ou não fizer sentido.
 */
export function parseRetryAfter(
  value: string | null | undefined,
  nowMs: number,
): number | undefined {
  if (value === null || value === undefined) return undefined;
  const trimmed = value.trim();
  if (trimmed === "") return undefined;
  if (/^\d+(\.\d+)?$/.test(trimmed)) return Math.round(Number(trimmed) * 1000);
  const at = Date.parse(trimmed);
  if (Number.isNaN(at)) return undefined;
  return Math.max(0, at - nowMs);
}

function header(headers: Record<string, string> | undefined, name: string): string | undefined {
  if (headers === undefined) return undefined;
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === name) return value;
  }
  return undefined;
}

export type ErrorContext = {
  model: string;
  timeoutMs: number;
  /** O timeout do adaptador disparou. */
  timedOut: boolean;
  nowMs: number;
};

export function timeoutError(context: Pick<ErrorContext, "model" | "timeoutMs">): ProviderError {
  return new ProviderError({
    kind: "timeout",
    message: `O modelo "${context.model}" não respondeu em ${context.timeoutMs} ms.`,
  });
}

export function parseError(model: string, detail: string, usage?: Usage): ProviderError {
  return new ProviderError({
    kind: "parse",
    message: `A resposta do modelo "${model}" não pôde ser interpretada: ${detail}.`,
    usage,
  });
}

/** Erros do AI SDK que significam resposta ilegível (não falha de transporte). */
const parseErrorNames = new Set([
  "AI_JSONParseError",
  "AI_TypeValidationError",
  "AI_InvalidResponseDataError",
  "AI_EmptyResponseBodyError",
  "AI_NoContentGeneratedError",
  "AI_NoOutputGeneratedError",
  "AI_NoObjectGeneratedError",
]);

function isAbortLike(error: unknown): boolean {
  return error instanceof Error && (error.name === "AbortError" || error.name === "TimeoutError");
}

function fromStatus(
  status: number,
  headers: Record<string, string> | undefined,
  context: ErrorContext,
) {
  const { model } = context;
  if (status === 429) {
    return new ProviderError({
      kind: "rate_limit",
      status,
      retryAfterMs: parseRetryAfter(header(headers, "retry-after"), context.nowMs),
      message: `O Zen limitou a taxa de chamadas para o modelo "${model}" (HTTP 429).`,
    });
  }
  if (status === 408) {
    return new ProviderError({
      kind: "timeout",
      status,
      message: `O Zen encerrou a chamada ao modelo "${model}" por tempo esgotado (HTTP 408).`,
    });
  }
  if (status === 401 || status === 403) {
    return new ProviderError({
      kind: "auth",
      status,
      message: `O Zen recusou a credencial para o modelo "${model}" (HTTP ${status}).`,
    });
  }
  if (status >= 200 && status < 300) {
    return parseError(model, "corpo da resposta inválido ou vazio");
  }
  return new ProviderError({
    kind: "http",
    status,
    message: `O Zen devolveu HTTP ${status} para o modelo "${model}".`,
  });
}

/** Converte qualquer erro da chamada em `ProviderError`, sem vazar dados da requisição. */
export function toProviderError(error: unknown, context: ErrorContext): ProviderError {
  if (context.timedOut) return timeoutError(context);
  if (error instanceof ProviderError) return error;
  if (isAbortLike(error)) return timeoutError(context);
  if (APICallError.isInstance(error)) {
    if (error.statusCode === undefined) {
      return new ProviderError({
        kind: "http",
        retryable: true,
        message: `Falha de rede ao chamar o modelo "${context.model}".`,
      });
    }
    return fromStatus(error.statusCode, error.responseHeaders, context);
  }
  if (error instanceof Error && parseErrorNames.has(error.name)) {
    return parseError(context.model, "corpo da resposta inválido ou vazio");
  }
  if (error instanceof TypeError) {
    // `fetch` rejeita com TypeError em falhas de rede.
    return new ProviderError({
      kind: "http",
      retryable: true,
      message: `Falha de rede ao chamar o modelo "${context.model}".`,
    });
  }
  return new ProviderError({
    kind: "http",
    message: `Erro inesperado ao chamar o modelo "${context.model}".`,
  });
}
