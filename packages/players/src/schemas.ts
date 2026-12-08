import { HINT_MAX_LENGTH } from "@iamigo/engine";
import { z } from "zod";

// Formato JSON da resposta de cada ação (SPEC §6.1 e §8). A validação completa (prefixo,
// apelidos, limite em pontos de código, candidatos) fica para a validação das respostas; aqui
// fica só o formato, que também vira o JSON Schema enviado ao provedor.

/** JSON Schema enviado ao provedor (definido aqui enquanto `providers` não existe). */
export type JsonSchema = Record<string, unknown>;

// Limites dos textos (SPEC §8), em pontos de código. A engine só impõe o da dica; os outros
// são orientação nos prompts e validados em `validate.ts`.
export const TEXT_LIMITS = {
  giftName: 80,
  giftLine: 120,
  hint: HINT_MAX_LENGTH,
  quip: 100,
  thanks: 240,
} as const;

const text = z.string().min(1);

export const giftResponseSchema = z.strictObject({ name: text, line: text });
export const hintResponseSchema = z.strictObject({ hint: text });
// `quip` aceita `null` (= ausente) para que provedores em modo estrito possam exigir o campo.
export const guessResponseSchema = z.strictObject({
  target: text,
  quip: text.nullable().optional(),
});
export const thanksResponseSchema = z.strictObject({ thanks: text });

export type GiftResponse = z.infer<typeof giftResponseSchema>;
export type HintResponse = z.infer<typeof hintResponseSchema>;
export type GuessResponse = z.infer<typeof guessResponseSchema>;
export type ThanksResponse = z.infer<typeof thanksResponseSchema>;

const toJson = (schema: z.ZodType): JsonSchema => z.toJSONSchema(schema) as JsonSchema;

export const giftResponseJsonSchema = toJson(giftResponseSchema);
export const hintResponseJsonSchema = toJson(hintResponseSchema);
export const guessResponseJsonSchema = toJson(guessResponseSchema);
export const thanksResponseJsonSchema = toJson(thanksResponseSchema);
