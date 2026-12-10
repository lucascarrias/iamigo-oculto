import {
  type ChooseGiftValue,
  type GiftView,
  type GuessValue,
  type GuessView,
  HINT_MAX_LENGTH,
  HINT_PREFIX,
  type HintView,
  type ThanksView,
} from "@iamigo/engine";
import type { PlayerProfile } from "./profile.ts";
import { TEXT_LIMITS } from "./schemas.ts";

// Validação das respostas dos modelos (SPEC §8). Funções puras: recebem a saída bruta do modelo
// e a MESMA view usada para montar o prompt, e devolvem o valor pronto para a engine ou uma
// falha tipada. Nada aqui lança erro por saída ruim do modelo: isso é esperado e vira
// `{ ok: false }`, para as novas tentativas decidirem o que fazer.
//
// As mensagens de falha podem voltar ao modelo como correção, então descrevem só a regra e
// usam apenas dados que a view da ação já entrega ao jogador (SPEC §5): o apelido citado no
// `alias_leak` e no `giveaway_leak` está na lista de palavras proibidas do prompt da dica (o
// giveaway só é bloqueado nas rodadas em que o prompt o lista), e os ids dos candidatos
// estão no prompt do palpite. Nenhuma mensagem repete o texto enviado pelo modelo.

export type ValidationCode =
  | "not_json"
  | "wrong_shape"
  | "empty"
  | "hint_prefix"
  | "hint_too_long"
  | "alias_leak"
  | "giveaway_leak"
  | "text_too_long"
  | "target_not_candidate";

export type ValidationFailure = {
  code: ValidationCode;
  /** pt-BR; descreve a regra violada e pode ser mostrada ao modelo. */
  message: string;
  detail?: {
    field?: string;
    limit?: number;
    length?: number;
    /** Nome, apelido ou giveaway citado, como está no dossiê (`alias_leak` e `giveaway_leak`). */
    alias?: string;
    /** `target` recebido, já sem espaços nas pontas (só em `target_not_candidate`). */
    target?: string;
  };
};

export type Validation<T> = { ok: true; value: T } | { ok: false; error: ValidationFailure };

/**
 * Saída do modelo: o texto bruto, ou o resultado do provedor (`{ text, json? }`, o mesmo formato
 * de `GenerateResult`). Quando o provedor já entregou `json`, ele é usado no lugar do texto.
 */
export type ModelOutput = string | { text: string; json?: unknown };

const ok = <T>(value: T): Validation<T> => ({ ok: true, value });
const fail = (
  code: ValidationCode,
  message: string,
  detail?: ValidationFailure["detail"],
): { ok: false; error: ValidationFailure } => ({
  ok: false,
  error: detail === undefined ? { code, message } : { code, message, detail },
});

/** Tamanho em pontos de código Unicode (como a engine conta), não em unidades UTF-16. */
export function codePointLength(text: string): number {
  return [...text].length;
}

// ---------------------------------------------------------------------------------------------
// Extração tolerante de JSON

function tryParse(text: string): { ok: true; value: unknown } | { ok: false } {
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch {
    return { ok: false };
  }
}

// Fim do objeto `{...}` que começa em `start`, respeitando strings e escapes; -1 se não fecha.
function balancedEnd(text: string, start: number): number {
  let depth = 0;
  let inString = false;
  for (let i = start; i < text.length; i++) {
    const char = text[i];
    if (inString) {
      if (char === "\\") i++;
      else if (char === '"') inString = false;
    } else if (char === '"') inString = true;
    else if (char === "{") depth++;
    else if (char === "}") {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

// Teto do passo 3 para saídas enormes ou maliciosas (ex.: 200 mil "{"): só os primeiros
// `SCAN_LIMIT` caracteres e no máximo `MAX_STARTS` aberturas são tentados, então o custo fica
// limitado (≈ MAX_STARTS × SCAN_LIMIT) em vez de quadrático no tamanho da saída.
const SCAN_LIMIT = 65_536;
const MAX_STARTS = 32;

function firstObject(input: string): { ok: true; value: unknown } | { ok: false } {
  const text = input.slice(0, SCAN_LIMIT);
  let tries = 0;
  for (let start = text.indexOf("{"); start >= 0; start = text.indexOf("{", start + 1)) {
    if (++tries > MAX_STARTS) break;
    const end = balancedEnd(text, start);
    if (end < 0) continue;
    const parsed = tryParse(text.slice(start, end + 1));
    if (parsed.ok) return parsed;
  }
  return { ok: false };
}

const FENCE = /```[a-zA-Z]*[^\S\n]*\n?([\s\S]*?)```/g;

/**
 * Extrai o JSON da saída do modelo, nesta ordem:
 * 1. o texto inteiro (sem BOM e sem espaços nas pontas) é JSON: vale qualquer valor JSON
 *    (objeto, lista, número…); a validação da ação recusa o formato errado depois;
 * 2. o conteúdo de cada bloco cercado por ``` (com ou sem `json`), na ordem;
 * 3. o primeiro objeto `{...}` balanceado no meio do texto que seja JSON válido (o primeiro
 *    vence quando há dois), olhando só os primeiros 64 mil caracteres e as primeiras 32
 *    aberturas `{`; listas soltas no meio de prosa não são extraídas.
 * Se o resultado for uma string que contém JSON (JSON codificado duas vezes), ela é aberta uma
 * vez. Nada aproveitável → `not_json`.
 */
export function extractJson(text: string): Validation<unknown> {
  const result = extractOnce(text);
  if (result.ok && typeof result.value === "string") {
    const inner = extractOnce(result.value);
    if (inner.ok) return inner;
  }
  return result;
}

function extractOnce(text: string): Validation<unknown> {
  const clean = text.replace(/^﻿/, "").trim();
  const whole = tryParse(clean);
  if (whole.ok) return ok(whole.value);
  for (const match of clean.matchAll(FENCE)) {
    const fenced = tryParse((match[1] ?? "").trim());
    if (fenced.ok) return ok(fenced.value);
  }
  const object = firstObject(clean);
  if (object.ok) return ok(object.value);
  return fail("not_json", "a resposta não tem um JSON válido; responda só com o objeto JSON");
}

function jsonOf(output: ModelOutput): Validation<unknown> {
  if (typeof output !== "string" && output.json !== undefined) return ok(output.json);
  return extractJson(typeof output === "string" ? output : output.text);
}

// ---------------------------------------------------------------------------------------------
// Formato e textos

type Fields<K extends string> = { [key in K]?: unknown };

function objectWithKeys<K extends string>(
  value: unknown,
  keys: readonly K[],
  shape: string,
): Validation<Fields<K>> {
  const wrong = fail("wrong_shape", `a resposta deve ser exatamente ${shape}`);
  if (typeof value !== "object" || value === null || Array.isArray(value)) return wrong;
  if (Object.keys(value).some((key) => !(keys as readonly string[]).includes(key))) return wrong;
  return ok(value as Fields<K>);
}

// Texto obrigatório: tem de ser string, não vazio (por `trim`) e caber no limite. O texto volta
// como foi enviado, sem `trim` (SPEC §8).
function requiredText(
  value: unknown,
  field: string,
  label: string,
  limit: number,
  shape: string,
): Validation<string> {
  if (typeof value !== "string")
    return fail("wrong_shape", `o campo "${field}" deve ser um texto; formato: ${shape}`, {
      field,
    });
  const empty = label.startsWith("a ") ? "vazia" : "vazio";
  if (value.trim().length === 0) return fail("empty", `${label} está ${empty}`, { field });
  const length = codePointLength(value);
  if (length > limit)
    return fail("text_too_long", `${label} passa de ${limit} caracteres`, {
      field,
      limit,
      length,
    });
  return ok(value);
}

// ---------------------------------------------------------------------------------------------
// Vazamento de nome e apelidos na dica
//
// Regra: texto e apelido são normalizados (NFKC, que desfaz larguras e compatibilidades como
// "ＧＥＭＩＮＩ"; sem caracteres de formatação `\p{Cf}`, como hífen suave e os de largura zero;
// minúsculas; NFD; sem marcas combinantes) e quebrados
// em tokens = sequências máximas de letras e dígitos (`[\p{L}\p{N}]+`); qualquer outro caractere
// (espaço, pontuação, hífen, apóstrofo, ponto, emoji) separa tokens. O apelido vaza quando:
// - a sequência de tokens dele aparece em tokens consecutivos do texto ("gpt-5" casa com
//   "GPT 5", "gpt-5" e "Gpt—5"; "mistral vibe" casa com "Mistral, vibe"); ou
// - ele tem mais de um token e a junção deles é um token do texto ("gpt-5" casa com "gpt5").
// Assim "professora" não casa com "sora", nem "qwen" com "qwen3" (que é apelido próprio).
// Apelidos em escritas sem espaço entre palavras (chinês, japonês, tailandês) casam como
// substring do texto normalizado, já que ali não há fronteira de palavra visível.
// Os indicadores ordinais "º" e "ª" viram separadores antes do NFKC (que os transformaria em
// "o"/"a"), para que "4º lugar" não case com o apelido "4o".
//
// Limites aceitos (não são pegos, de propósito ou por custo): letras espaçadas ("k i m i"),
// leetspeak ("k1m1"), plurais e compostos colados ("kimis", "geminizinho"), o "ı" sem ponto do
// turco (não vira "i"), e grafias que só diferem por espaço quando o dossiê não lista as duas
// ("deep seek" × "deepseek"; os dossiês devem listar as variantes).

function normalize(text: string): string {
  return text
    .replace(/[ºª]/gu, " ")
    .normalize("NFKC")
    .replace(/\p{Cf}/gu, "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "");
}

function tokens(text: string): string[] {
  return normalize(text).match(/[\p{L}\p{N}]+/gu) ?? [];
}

const UNSPACED_SCRIPT = /[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Thai}]/u;

function containsSequence(haystack: readonly string[], needle: readonly string[]): boolean {
  for (let i = 0; i + needle.length <= haystack.length; i++)
    if (needle.every((token, j) => haystack[i + j] === token)) return true;
  return false;
}

/** Primeiro nome ou apelido (na ordem: nome, depois `aliases`) que vaza no texto, ou `null`. */
export function findAliasLeak(text: string, words: readonly string[]): string | null {
  const textTokens = tokens(text);
  const normalizedText = normalize(text);
  for (const word of words) {
    if (UNSPACED_SCRIPT.test(word)) {
      const needle = normalize(word).trim();
      if (needle.length > 0 && normalizedText.includes(needle)) return word;
      continue;
    }
    const wordTokens = tokens(word);
    if (wordTokens.length === 0) continue;
    if (containsSequence(textTokens, wordTokens)) return word;
    if (wordTokens.length > 1 && textTokens.includes(wordTokens.join(""))) return word;
  }
  return null;
}

// ---------------------------------------------------------------------------------------------
// Validadores por ação

const GIFT_SHAPE = '{"name": "...", "line": "..."}';
const HINT_SHAPE = '{"hint": "O meu amigo oculto..."}';
const GUESS_SHAPE =
  '{"target": "id"} (quip só se houver uma boa piada: {"target": "id", "quip": "..."})';
const THANKS_SHAPE = '{"thanks": "..."}';

/** Presente: `{ name, line }`, os dois não vazios e dentro dos limites. */
export function validateGift(
  output: ModelOutput,
  _view: GiftView<PlayerProfile>,
): Validation<ChooseGiftValue> {
  const json = jsonOf(output);
  if (!json.ok) return json;
  const fields = objectWithKeys(json.value, ["name", "line"], GIFT_SHAPE);
  if (!fields.ok) return fields;
  const name = requiredText(
    fields.value.name,
    "name",
    "o nome do presente",
    TEXT_LIMITS.giftName,
    GIFT_SHAPE,
  );
  if (!name.ok) return name;
  const line = requiredText(
    fields.value.line,
    "line",
    "a frase do presente",
    TEXT_LIMITS.giftLine,
    GIFT_SHAPE,
  );
  if (!line.ok) return line;
  return ok({ name: name.value, line: line.value });
}

/** Rodadas em que os `giveaways` do alvo são proibidos na dica (SPEC §8); na 3ª eles valem. */
export function giveawaysBlocked(round: HintView<PlayerProfile>["round"]): boolean {
  return round < 3;
}

/**
 * Dica: `{ hint }`, não vazia, começando com "O meu amigo oculto" no texto bruto (um espaço ou
 * BOM no início é recusado), até 200 pontos de código e sem o nome nem os apelidos do alvo.
 * Nas rodadas 1 e 2 (a rodada vem da view), também sem os `giveaways` do alvo, com o mesmo
 * casamento dos apelidos.
 */
export function validateHint(
  output: ModelOutput,
  view: HintView<PlayerProfile>,
): Validation<string> {
  const json = jsonOf(output);
  if (!json.ok) return json;
  const fields = objectWithKeys(json.value, ["hint"], HINT_SHAPE);
  if (!fields.ok) return fields;
  const hint = fields.value.hint;
  if (typeof hint !== "string")
    return fail("wrong_shape", `o campo "hint" deve ser um texto; formato: ${HINT_SHAPE}`, {
      field: "hint",
    });
  if (hint.trim().length === 0) return fail("empty", "a dica está vazia", { field: "hint" });
  if (!hint.startsWith(HINT_PREFIX))
    return fail(
      "hint_prefix",
      `a dica deve começar exatamente com "${HINT_PREFIX}", sem nada antes`,
      { field: "hint" },
    );
  const length = codePointLength(hint);
  if (length > HINT_MAX_LENGTH)
    return fail("hint_too_long", `a dica passa de ${HINT_MAX_LENGTH} caracteres`, {
      field: "hint",
      limit: HINT_MAX_LENGTH,
      length,
    });
  const target = view.target.profile;
  const alias = findAliasLeak(hint, [target.name, ...target.aliases]);
  if (alias !== null)
    return fail(
      "alias_leak",
      `a dica cita uma palavra proibida (o nome ou um apelido do seu amigo oculto): "${alias}"`,
      { field: "hint", alias },
    );
  if (giveawaysBlocked(view.round)) {
    const giveaway = findAliasLeak(hint, target.giveaways ?? []);
    if (giveaway !== null)
      return fail(
        "giveaway_leak",
        `a dica cita uma palavra proibida nas dicas 1 e 2 (entrega demais o seu amigo oculto): "${giveaway}"`,
        { field: "hint", alias: giveaway },
      );
  }
  return ok(hint);
}

/**
 * Palpite: `{ target, quip? }`. `target` é o id exato de um candidato da view, diferenciando
 * maiúsculas (nome não vale); só os espaços nas pontas são ignorados. Chutar a si mesmo ou o
 * próprio alvo vale quando eles estão entre os candidatos (SPEC §4.5). `quip` `null` conta como
 * ausente; presente, não pode ser vazio nem passar do limite.
 */
export function validateGuess(
  output: ModelOutput,
  view: GuessView<PlayerProfile>,
): Validation<GuessValue> {
  const json = jsonOf(output);
  if (!json.ok) return json;
  const fields = objectWithKeys(json.value, ["target", "quip"], GUESS_SHAPE);
  if (!fields.ok) return fields;
  const { target: rawTarget, quip } = fields.value;
  if (typeof rawTarget !== "string")
    return fail("wrong_shape", `o campo "target" deve ser um texto; formato: ${GUESS_SHAPE}`, {
      field: "target",
    });
  const target = rawTarget.trim();
  const ids = view.candidates.map((candidate) => candidate.id);
  if (!ids.includes(target))
    return fail(
      "target_not_candidate",
      `o palpite deve ser o id de um dos candidatos: ${ids.join(", ")}`,
      { field: "target", target },
    );
  if (quip === undefined || quip === null) return ok({ target });
  const checked = requiredText(
    quip,
    "quip",
    "o comentário do palpite",
    TEXT_LIMITS.quip,
    GUESS_SHAPE,
  );
  if (!checked.ok) return checked;
  return ok({ target, quip: checked.value });
}

/** Agradecimento: `{ thanks }`, não vazio e dentro do limite. */
export function validateThanks(
  output: ModelOutput,
  _view: ThanksView<PlayerProfile>,
): Validation<string> {
  const json = jsonOf(output);
  if (!json.ok) return json;
  const fields = objectWithKeys(json.value, ["thanks"], THANKS_SHAPE);
  if (!fields.ok) return fields;
  return requiredText(
    fields.value.thanks,
    "thanks",
    "o agradecimento",
    TEXT_LIMITS.thanks,
    THANKS_SHAPE,
  );
}
