// Adaptador OpenCode Zen (M3-02). Usa o Vercel AI SDK (D2) por trás de `LlmProvider`, com
// `fetch` injetado; nenhum tipo do SDK aparece na interface pública.
//
// - Família do modelo: override `models` → catálogo `/models` (buscado uma vez) → tabela estática.
// - Saída estruturada nativa quando o catálogo diz que o modelo suporta; senão, JSON pedido no
//   prompt e extraído de forma tolerante.
// - Família `responses` (OpenAI, modo estrito): todas as propriedades vão em `required`, e as
//   opcionais viram anuláveis (`zen/strict.ts`).
// - Custo: `usage.cost` informado pelo Zen; na falta, calculado com o preço do catálogo
//   (aproximado: sem cache nem contexto longo); sem preço, `costUsd` é omitido.
// - A chave só vai nos cabeçalhos HTTP; nunca em mensagens de erro, `cause` ou logs.

import { createAnthropic } from "@ai-sdk/anthropic";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createOpenAI } from "@ai-sdk/openai";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import {
  generateText,
  jsonSchema,
  type LanguageModel,
  type LanguageModelUsage,
  NoObjectGeneratedError,
  Output,
} from "ai";
import type { GenerateRequest, GenerateResult, LlmProvider, Usage } from "./index.ts";
import { ProviderError } from "./index.ts";
import {
  parseZenCatalog,
  type ZenFamily,
  type ZenModelInfo,
  type ZenModelTable,
  zenStaticModels,
} from "./zen/catalog.ts";
import { parseError, toProviderError } from "./zen/errors.ts";
import { extractJson } from "./zen/json.ts";
import { createSemaphore } from "./zen/semaphore.ts";
import { toOpenAIStrictSchema } from "./zen/strict.ts";

export {
  parseZenCatalog,
  type ZenFamily,
  type ZenModelInfo,
  type ZenModelTable,
  zenFamilies,
  zenStaticModels,
} from "./zen/catalog.ts";
export { parseRetryAfter } from "./zen/errors.ts";
export { extractJson } from "./zen/json.ts";
export { toOpenAIStrictSchema } from "./zen/strict.ts";

export const ZEN_PROVIDER_ID = "opencode-zen";
/** Base dos endpoints de inferência (doc: Console › Inference API). */
export const ZEN_BASE_URL = "https://opencode.ai/inference";
/** Catálogo público citado no SPEC §6.2 (mesmo conteúdo de `{ZEN_BASE_URL}/v1/models`). */
export const ZEN_MODELS_URL = "https://opencode.ai/zen/v1/models";

const DEFAULT_MAX_CONCURRENCY = 4;
const CATALOG_TIMEOUT_MS = 10_000;

export type ZenProviderOptions = {
  apiKey: string;
  /** Padrão: `ZEN_BASE_URL`. */
  baseUrl?: string;
  /** Padrão: `ZEN_MODELS_URL`. */
  modelsUrl?: string;
  /** Padrão: `globalThis.fetch`. */
  fetch?: typeof fetch;
  /** Chamadas simultâneas no máximo (padrão 4). */
  maxConcurrency?: number;
  /**
   * Tabela modelo → família (ou informações completas). Quando presente, substitui o catálogo:
   * nenhuma busca em `/models` é feita.
   */
  models?: Record<string, ZenFamily | ZenModelInfo>;
  /** Relógio para interpretar `Retry-After` em data HTTP. Padrão: `Date.now`. */
  now?: () => number;
};

type ModelFactory = (model: string) => LanguageModel;

function trimSlash(url: string): string {
  return url.replace(/\/+$/, "");
}

function normaliseOverride(models: Record<string, ZenFamily | ZenModelInfo>): ZenModelTable {
  const table: ZenModelTable = {};
  for (const [id, value] of Object.entries(models)) {
    table[id] = typeof value === "string" ? { family: value } : value;
  }
  return table;
}

function jsonInstruction(schema: Record<string, unknown>): string {
  return (
    "\n\nResponda somente com um objeto JSON válido, sem nenhum texto fora dele, " +
    `seguindo este JSON Schema:\n${JSON.stringify(schema)}`
  );
}

/**
 * Contagem de tokens como inteiro não negativo: ausente, NaN, infinito ou negativo vira 0;
 * fração é arredondada para o inteiro mais próximo.
 */
export function tokenCount(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? Math.round(value) : 0;
}

/**
 * Remove a chave `$schema` do topo (o `z.toJSONSchema` a emite e provedores em modo estrito
 * podem recusá-la). Não altera o objeto recebido.
 */
export function stripSchemaKeyword(schema: Record<string, unknown>): Record<string, unknown> {
  if (!Object.hasOwn(schema, "$schema")) return schema;
  const { $schema: _ignored, ...rest } = schema;
  return rest;
}

/** Schema da saída nativa: a família `responses` (OpenAI) exige o formato do modo estrito. */
function nativeSchema(schema: Record<string, unknown>, family: ZenFamily): Record<string, unknown> {
  return family === "responses" ? toOpenAIStrictSchema(schema) : schema;
}

function toUsage(usage: LanguageModelUsage | undefined, info: ZenModelInfo): Usage {
  const inputTokens = tokenCount(usage?.inputTokens);
  const outputTokens = tokenCount(usage?.outputTokens);
  const result: Usage = { inputTokens, outputTokens };
  const raw: unknown = usage?.raw;
  const reported =
    typeof raw === "object" && raw !== null ? (raw as Record<string, unknown>).cost : undefined;
  if (typeof reported === "number" && Number.isFinite(reported) && reported >= 0) {
    result.costUsd = reported;
  } else if (info.inputPricePerMillion !== undefined && info.outputPricePerMillion !== undefined) {
    result.costUsd =
      (inputTokens * info.inputPricePerMillion + outputTokens * info.outputPricePerMillion) /
      1_000_000;
  }
  return result;
}

export function createZenProvider(options: ZenProviderOptions): LlmProvider {
  const { apiKey } = options;
  if (typeof apiKey !== "string" || apiKey.trim() === "") {
    throw new Error("A chave de API do OpenCode Zen é obrigatória.");
  }
  const baseUrl = trimSlash(options.baseUrl ?? ZEN_BASE_URL);
  const modelsUrl = options.modelsUrl ?? ZEN_MODELS_URL;
  const now = options.now ?? (() => Date.now());
  const semaphore = createSemaphore(options.maxConcurrency ?? DEFAULT_MAX_CONCURRENCY);
  // Resolvido a cada chamada para respeitar um `fetch` trocado depois (e evitar `this` errado).
  const fetchImpl: typeof fetch = (input, init) => (options.fetch ?? globalThis.fetch)(input, init);

  const override = options.models === undefined ? undefined : normaliseOverride(options.models);
  let catalog: Promise<ZenModelTable | undefined> | undefined;

  /** Busca `/models` uma única vez (sem chave: o catálogo é público). Falha → `undefined`. */
  function loadCatalog(): Promise<ZenModelTable | undefined> {
    catalog ??= (async () => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), CATALOG_TIMEOUT_MS);
      try {
        const response = await fetchImpl(modelsUrl, {
          method: "GET",
          headers: { accept: "application/json" },
          signal: controller.signal,
        });
        if (!response.ok) return undefined;
        const table = parseZenCatalog(await response.json());
        return Object.keys(table).length > 0 ? table : undefined;
      } catch {
        return undefined;
      } finally {
        clearTimeout(timer);
      }
    })();
    return catalog;
  }

  async function resolveModel(model: string): Promise<ZenModelInfo> {
    const info = override !== undefined ? override[model] : await lookup(model);
    if (info === undefined) {
      throw new ProviderError({
        kind: "http",
        retryable: false,
        message: `O modelo "${model}" não está no catálogo do OpenCode Zen.`,
      });
    }
    return info;
  }

  async function lookup(model: string): Promise<ZenModelInfo | undefined> {
    const table = await loadCatalog();
    return table?.[model] ?? zenStaticModels[model];
  }

  const factories = new Map<ZenFamily, ModelFactory>();
  function factoryFor(family: ZenFamily): ModelFactory {
    let factory = factories.get(family);
    if (factory !== undefined) return factory;
    switch (family) {
      case "responses": {
        const provider = createOpenAI({
          apiKey,
          baseURL: `${baseUrl}/openai/v1`,
          fetch: fetchImpl,
        });
        factory = (model) => provider.responses(model);
        break;
      }
      case "messages": {
        // `authToken` manda `Authorization: Bearer`, como a doc do Zen pede.
        const provider = createAnthropic({
          authToken: apiKey,
          baseURL: `${baseUrl}/anthropic/v1`,
          fetch: fetchImpl,
        });
        factory = (model) => provider(model);
        break;
      }
      case "google": {
        // O pacote manda `x-goog-api-key`; a doc do Zen cita só `Authorization: Bearer`. Vão os dois.
        const provider = createGoogleGenerativeAI({
          apiKey,
          baseURL: `${baseUrl}/google/v1beta`,
          headers: { authorization: `Bearer ${apiKey}` },
          fetch: fetchImpl,
        });
        factory = (model) => provider(model);
        break;
      }
      case "chat-completions": {
        const provider = createOpenAICompatible({
          name: ZEN_PROVIDER_ID,
          apiKey,
          baseURL: `${baseUrl}/openai/v1`,
          fetch: fetchImpl,
          supportsStructuredOutputs: true,
          includeUsage: true,
        });
        factory = (model) => provider(model);
        break;
      }
    }
    factories.set(family, factory);
    return factory;
  }

  async function call(req: GenerateRequest, info: ZenModelInfo): Promise<GenerateResult> {
    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, req.timeoutMs);
    const schema = req.schema === undefined ? undefined : stripSchemaKeyword(req.schema);
    const native = schema !== undefined && info.structuredOutput === true;
    const instructions =
      schema !== undefined && !native ? req.system + jsonInstruction(schema) : req.system;
    const start = performance.now();
    try {
      let text: string;
      let usage: Usage;
      let json: unknown;
      let hasJson = false;
      try {
        const result = await generateText({
          model: factoryFor(info.family)(req.model),
          instructions,
          messages: req.messages.map((m) => ({ role: m.role, content: m.content })),
          maxRetries: 0,
          abortSignal: controller.signal,
          // Sem log global do SDK: o pacote não escreve no console.
          onWarning: () => {},
          ...(native && schema !== undefined
            ? { output: Output.object({ schema: jsonSchema(nativeSchema(schema, info.family)) }) }
            : {}),
        });
        text = result.text;
        usage = toUsage(result.usage, info);
        if (native) {
          json = result.output;
          hasJson = true;
        }
      } catch (error) {
        // Saída estruturada inválida: tenta a extração tolerante antes de desistir.
        if (!timedOut && NoObjectGeneratedError.isInstance(error)) {
          text = error.text ?? "";
          usage = toUsage(error.usage, info);
          const extracted = extractJson(text);
          if (!extracted.ok) {
            throw parseError(
              req.model,
              text.trim() === "" ? "conteúdo vazio" : "JSON inválido",
              usage,
            );
          }
          json = extracted.value;
          hasJson = true;
        } else {
          throw error;
        }
      }
      const latencyMs = performance.now() - start;
      if (text.trim() === "") throw parseError(req.model, "conteúdo vazio", usage);
      if (schema !== undefined && !hasJson) {
        const extracted = extractJson(text);
        if (!extracted.ok) throw parseError(req.model, "JSON inválido", usage);
        json = extracted.value;
        hasJson = true;
      }
      return hasJson ? { text, json, usage, latencyMs } : { text, usage, latencyMs };
    } catch (error) {
      throw toProviderError(error, {
        model: req.model,
        timeoutMs: req.timeoutMs,
        timedOut,
        nowMs: now(),
      });
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    id: ZEN_PROVIDER_ID,
    async generate(req) {
      const info = await resolveModel(req.model);
      return semaphore.run(() => call(req, info));
    },
  };
}
