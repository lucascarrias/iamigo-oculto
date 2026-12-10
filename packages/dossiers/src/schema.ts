import { z } from "zod";

// Schema dos dossiês e das seleções (SPEC §9 e §10). Só APIs web: nada de `node:*` aqui.

export const ID_PATTERN = /^[a-z0-9][a-z0-9-]*$/;
export const FACT_LEVELS = ["obscure", "medium", "easy"] as const;
export const MIN_FACTS_PER_LEVEL = 2;
export const MIN_SELECTION_PARTICIPANTS = 2;

export type FactLevel = (typeof FACT_LEVELS)[number];

/** Um problema de validação, com o caminho do campo (ex.: `facts[2].source`). */
export interface Problem {
  path: string;
  message: string;
}

/** Normaliza um alias para comparar duplicatas: NFD, sem acentos, minúsculas. */
export function normalizeAlias(alias: string): string {
  return alias.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

const text = (field: string) =>
  z.string().refine((value) => value.trim().length > 0, { error: `${field} não pode ser vazio` });

const nonEmptyList = (field: string, item: string) =>
  z.array(text(item)).min(1, { error: `${field} precisa de pelo menos 1 item` });

const isHttpsUrl = (value: string): boolean => {
  if (!URL.canParse(value)) return false;
  return new URL(value).protocol === "https:";
};

// Caminho relativo à pasta dos dossiês; a existência do arquivo é checada no lado Node.
const relativePath = (field: string) =>
  text(field).refine(
    (value) =>
      !value.startsWith("/") &&
      !value.includes("\\") &&
      !/^[a-zA-Z]:/.test(value) &&
      !value.split("/").includes(".."),
    { error: `${field} precisa ser um caminho relativo dentro da pasta dos dossiês` },
  );

// Lista sem itens repetidos, comparando com `normalizeAlias` (ignora maiúsculas e acentos).
const noDuplicates =
  (item: string, field: string) => (values: readonly string[], ctx: z.RefinementCtx) => {
    const seen = new Map<string, number>();
    values.forEach((value, index) => {
      const key = normalizeAlias(value);
      const first = seen.get(key);
      if (first === undefined) {
        seen.set(key, index);
        return;
      }
      ctx.addIssue({
        code: "custom",
        path: [index],
        message: `${item} duplicado de ${field}[${first}] (ignorando maiúsculas e acentos)`,
      });
    });
  };

export const factSchema = z.strictObject({
  level: z.enum(FACT_LEVELS, {
    error: (issue) =>
      issue.input === undefined ? undefined : "level precisa ser obscure, medium ou easy",
  }),
  text: text("text"),
  source: z.string().refine(isHttpsUrl, { error: "source precisa ser uma URL https" }),
});

export const dossierSchema = z
  .strictObject({
    id: z
      .string()
      .regex(ID_PATTERN, { error: "id precisa ter só minúsculas, dígitos e hífens (ex.: kimi)" }),
    name: text("name"),
    lab: text("lab"),
    models: nonEmptyList("models", "modelo"),
    aliases: nonEmptyList("aliases", "alias").superRefine(noDuplicates("alias", "aliases")),
    // Pistas que entregam demais (fundadores, produtos famosos, sede, termos marcantes): proibidas
    // nas dicas 1 e 2, liberadas na 3ª (SPEC §8). Opcional.
    giveaways: z
      .array(text("giveaway"))
      .superRefine(noDuplicates("giveaway", "giveaways"))
      .optional(),
    persona: text("persona"),
    facts: z.array(factSchema).superRefine((facts, ctx) => {
      for (const level of FACT_LEVELS) {
        const count = facts.filter((fact) => fact.level === level).length;
        if (count < MIN_FACTS_PER_LEVEL) {
          ctx.addIssue({
            code: "custom",
            message: `precisa de pelo menos ${MIN_FACTS_PER_LEVEL} fatos de nível ${level} (tem ${count})`,
          });
        }
      }
    }),
    roast: nonEmptyList("roast", "roast"),
    avatar: relativePath("avatar"),
    avatarThinking: relativePath("avatarThinking").optional(),
    color: z
      .string()
      .regex(/^#[0-9a-fA-F]{6}$/, { error: "color precisa ser uma cor hex #RRGGBB" }),
  })
  .superRefine((dossier, ctx) => {
    // Um giveaway não repete um alias: o alias já é proibido em todas as dicas.
    const aliases = new Map(dossier.aliases.map((alias, index) => [normalizeAlias(alias), index]));
    dossier.giveaways?.forEach((giveaway, index) => {
      const alias = aliases.get(normalizeAlias(giveaway));
      if (alias === undefined) return;
      ctx.addIssue({
        code: "custom",
        path: ["giveaways", index],
        message: `giveaway repete aliases[${alias}] (ignorando maiúsculas e acentos)`,
      });
    });
  });

export type Dossier = z.infer<typeof dossierSchema>;
export type Fact = z.infer<typeof factSchema>;

export const selectionParticipantSchema = z.strictObject({
  id: text("id"),
  dossier: text("dossier"),
  model: text("model"),
  provider: text("provider"),
});

export const selectionSchema = z.strictObject({
  id: text("id"),
  name: text("name"),
  participants: z
    .array(selectionParticipantSchema)
    .min(MIN_SELECTION_PARTICIPANTS, {
      error: `participants precisa de pelo menos ${MIN_SELECTION_PARTICIPANTS} participantes`,
    })
    .superRefine((participants, ctx) => {
      const seen = new Set<string>();
      participants.forEach((participant, index) => {
        if (seen.has(participant.id)) {
          ctx.addIssue({
            code: "custom",
            path: [index, "id"],
            message: `id de participante repetido: ${participant.id}`,
          });
        }
        seen.add(participant.id);
      });
    }),
});

export type Selection = z.infer<typeof selectionSchema>;
export type SelectionParticipant = z.infer<typeof selectionParticipantSchema>;

export type ValidationResult<T> = { ok: true; value: T } | { ok: false; problems: Problem[] };

export class DossierValidationError extends Error {
  readonly problems: readonly Problem[];

  constructor(problems: readonly Problem[]) {
    super(problems.map((problem) => `${problem.path}: ${problem.message}`).join("\n"));
    this.name = "DossierValidationError";
    this.problems = problems;
  }
}

/** Formata um caminho do zod como `facts[2].source`; a raiz vira `(raiz)`. */
export function formatPath(path: readonly PropertyKey[]): string {
  let result = "";
  for (const segment of path) {
    if (typeof segment === "number") result += `[${segment}]`;
    else result += result === "" ? String(segment) : `.${String(segment)}`;
  }
  return result === "" ? "(raiz)" : result;
}

const TYPE_NAMES: Record<string, string> = {
  string: "um texto",
  array: "uma lista",
  object: "um objeto",
  number: "um número",
};

// Mensagens em pt-BR para os erros genéricos do zod (as regras do schema já têm as suas).
function genericMessage(issue: z.core.$ZodRawIssue): string | undefined {
  switch (issue.code) {
    case "invalid_type":
      if (issue.input === undefined) return "campo obrigatório ausente";
      return `precisa ser ${TYPE_NAMES[issue.expected] ?? issue.expected}`;
    case "invalid_value":
      return "valor inválido";
    case "too_small":
      return "valor pequeno demais";
    default:
      return undefined;
  }
}

function toProblems(issues: readonly z.core.$ZodIssue[]): Problem[] {
  const problems: Problem[] = [];
  for (const issue of issues) {
    if (issue.code === "unrecognized_keys") {
      for (const key of issue.keys) {
        problems.push({ path: formatPath([...issue.path, key]), message: "campo desconhecido" });
      }
      continue;
    }
    problems.push({ path: formatPath(issue.path), message: issue.message });
  }
  return problems;
}

function validate<T>(schema: z.ZodType<T>, input: unknown): ValidationResult<T> {
  const result = schema.safeParse(input, { error: genericMessage });
  if (result.success) return { ok: true, value: result.data };
  return { ok: false, problems: toProblems(result.error.issues) };
}

export function validateDossier(input: unknown): ValidationResult<Dossier> {
  return validate(dossierSchema, input);
}

export function validateSelection(input: unknown): ValidationResult<Selection> {
  return validate(selectionSchema, input);
}

export function parseDossier(input: unknown): Dossier {
  const result = validateDossier(input);
  if (!result.ok) throw new DossierValidationError(result.problems);
  return result.value;
}

export function parseSelection(input: unknown): Selection {
  const result = validateSelection(input);
  if (!result.ok) throw new DossierValidationError(result.problems);
  return result.value;
}

/**
 * Confere a seleção contra os dossiês válidos: o dossiê existe e o modelo está em `models`.
 */
export function checkSelectionAgainstDossiers(
  selection: Selection,
  dossiers: readonly Dossier[],
): Problem[] {
  const byId = new Map(dossiers.map((dossier) => [dossier.id, dossier]));
  const problems: Problem[] = [];
  selection.participants.forEach((participant, index) => {
    const dossier = byId.get(participant.dossier);
    if (dossier === undefined) {
      problems.push({
        path: `participants[${index}].dossier`,
        message: `dossiê não encontrado ou inválido: ${participant.dossier}`,
      });
      return;
    }
    if (!dossier.models.includes(participant.model)) {
      problems.push({
        path: `participants[${index}].model`,
        message: `modelo ${participant.model} não está em models do dossiê ${dossier.id}`,
      });
    }
  });
  return problems;
}
