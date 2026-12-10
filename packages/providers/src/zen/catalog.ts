// Catálogo de modelos do OpenCode Zen: família de endpoint, saída estruturada e preço.

/** Protocolo nativo do modelo no Zen (um endpoint por família). */
export type ZenFamily = "responses" | "messages" | "google" | "chat-completions";

export const zenFamilies: readonly ZenFamily[] = [
  "responses",
  "messages",
  "google",
  "chat-completions",
];

export type ZenModelInfo = {
  family: ZenFamily;
  /** `capabilities.structured_output` do catálogo; sem `true`, o JSON é pedido no prompt. */
  structuredOutput?: boolean;
  /** US$ por 1M de tokens de entrada (`cost.text.input.price`). */
  inputPricePerMillion?: number;
  /** US$ por 1M de tokens de saída (`cost.text.output.price`). */
  outputPricePerMillion?: number;
};

export type ZenModelTable = Record<string, ZenModelInfo>;

/**
 * Tabela usada quando o catálogo `/models` não responde: os 8 modelos da "Clássica 8" e os 7 que a
 * "Clássica 8 Lite" troca, conforme `/models` em 2026-12-07 (ver tmp/notes/M3-02.md no
 * repositório do mantenedor), e os 6 dos 4 participantes novos da "Festa 12" e da "Festa 12 Lite",
 * conforme `/models` em 2026-12-09 (`minimax-m3` e `amazon-ergo-1.0` não declaram
 * `structured_output`, então ficam com `false`). `gemini-3.5-flash-lite` recomenda a API `interactions`, que o
 * adaptador não mapeia: usa a rota `generate-content` (família `google`), como o `gemini-3.5-flash`.
 */
export const zenStaticModels: ZenModelTable = {
  "kimi-k3": {
    family: "chat-completions",
    structuredOutput: true,
    inputPricePerMillion: 3,
    outputPricePerMillion: 15,
  },
  "gpt-5.5": {
    family: "responses",
    structuredOutput: true,
    inputPricePerMillion: 5,
    outputPricePerMillion: 30,
  },
  "glm-5.3": {
    family: "chat-completions",
    structuredOutput: true,
    inputPricePerMillion: 0.56,
    outputPricePerMillion: 1.76,
  },
  "claude-sonnet-5-5": {
    family: "messages",
    structuredOutput: false,
    inputPricePerMillion: 2,
    outputPricePerMillion: 10,
  },
  "deepseek-v4-pro": {
    family: "chat-completions",
    structuredOutput: true,
    inputPricePerMillion: 1.74,
    outputPricePerMillion: 3.48,
  },
  "mistral-large-4": {
    family: "chat-completions",
    structuredOutput: true,
    inputPricePerMillion: 0.68,
    outputPricePerMillion: 2.09,
  },
  "qwen3.8-max": {
    family: "chat-completions",
    structuredOutput: false,
    inputPricePerMillion: 2,
    outputPricePerMillion: 6,
  },
  "gemini-3.5-flash": {
    family: "google",
    structuredOutput: true,
    inputPricePerMillion: 1.5,
    outputPricePerMillion: 9,
  },
  "claude-haiku-5-5": {
    family: "messages",
    structuredOutput: true,
    inputPricePerMillion: 0.1,
    outputPricePerMillion: 0.5,
  },
  "gpt-5.6-luna": {
    family: "responses",
    structuredOutput: true,
    inputPricePerMillion: 0.2,
    outputPricePerMillion: 1.2,
  },
  "gemini-3.5-flash-lite": {
    family: "google",
    structuredOutput: true,
    inputPricePerMillion: 0.3,
    outputPricePerMillion: 2.5,
  },
  "deepseek-v4.1-flash": {
    family: "chat-completions",
    structuredOutput: true,
    inputPricePerMillion: 0.12,
    outputPricePerMillion: 0.48,
  },
  "glm-5.3-flash": {
    family: "chat-completions",
    structuredOutput: true,
    inputPricePerMillion: 0.15,
    outputPricePerMillion: 0.5,
  },
  "qwen3.8-flash": {
    family: "messages",
    structuredOutput: true,
    inputPricePerMillion: 0.15,
    outputPricePerMillion: 0.47,
  },
  "kimi-k3.1-pro": {
    family: "chat-completions",
    structuredOutput: true,
    inputPricePerMillion: 2,
    outputPricePerMillion: 10,
  },
  "grok-4.7": {
    family: "responses",
    structuredOutput: true,
    inputPricePerMillion: 2,
    outputPricePerMillion: 6,
  },
  "grok-4.5": {
    family: "responses",
    structuredOutput: true,
    inputPricePerMillion: 2,
    outputPricePerMillion: 6,
  },
  "minimax-m3": {
    family: "chat-completions",
    structuredOutput: false,
    inputPricePerMillion: 0.3,
    outputPricePerMillion: 1.2,
  },
  "muse-spark-1.3": {
    family: "responses",
    structuredOutput: true,
    inputPricePerMillion: 1.25,
    outputPricePerMillion: 4.25,
  },
  "muse-ember-1.0": {
    family: "responses",
    structuredOutput: true,
    inputPricePerMillion: 0.1,
    outputPricePerMillion: 0.5,
  },
  "amazon-ergo-1.0": {
    family: "chat-completions",
    structuredOutput: false,
    inputPricePerMillion: 1.1,
    outputPricePerMillion: 3.3,
  },
};

/** Nome da chave em `api` / `recommended_api` do catálogo para cada família. */
const apiKeyToFamily: Record<string, ZenFamily> = {
  responses: "responses",
  messages: "messages",
  "generate-content": "google",
  "chat-completions": "chat-completions",
};

/** Ordem de preferência quando `recommended_api` não é uma família suportada. */
const apiKeyPreference = ["responses", "messages", "generate-content", "chat-completions"];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function price(cost: unknown, side: "input" | "output"): number | undefined {
  if (!isRecord(cost) || !isRecord(cost.text)) return undefined;
  const entry = cost.text[side];
  if (!isRecord(entry)) return undefined;
  const value = entry.price;
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : undefined;
}

function familyOf(item: Record<string, unknown>): ZenFamily | undefined {
  const api = isRecord(item.api) ? item.api : {};
  const recommended = item.recommended_api;
  if (typeof recommended === "string" && recommended in api) {
    const family = apiKeyToFamily[recommended];
    if (family !== undefined) return family;
  }
  for (const key of apiKeyPreference) {
    if (key in api) return apiKeyToFamily[key];
  }
  return undefined;
}

/**
 * Interpreta a resposta de `GET /models` (formato de lista da OpenAI com os campos do
 * models.dev). Ignora itens sem uma família de texto suportada (embeddings, imagens…).
 */
export function parseZenCatalog(body: unknown): ZenModelTable {
  const table: ZenModelTable = {};
  if (!isRecord(body) || !Array.isArray(body.data)) return table;
  for (const item of body.data) {
    if (!isRecord(item) || typeof item.id !== "string") continue;
    const family = familyOf(item);
    if (family === undefined) continue;
    const info: ZenModelInfo = {
      family,
      structuredOutput: isRecord(item.capabilities) && item.capabilities.structured_output === true,
    };
    const input = price(item.cost, "input");
    const output = price(item.cost, "output");
    if (input !== undefined) info.inputPricePerMillion = input;
    if (output !== undefined) info.outputPricePerMillion = output;
    table[item.id] = info;
  }
  return table;
}
