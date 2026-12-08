import type { ProfiledParticipant } from "@iamigo/engine";
import type { PlayerProfile } from "../profile.ts";
import type { JsonSchema } from "../schemas.ts";

/** O que cada ação envia ao provedor: system prompt, mensagem do usuário e schema da resposta. */
export type Prompt = { system: string; user: string; schema: JsonSchema };

export type Profiled = ProfiledParticipant<PlayerProfile>;

/** "Claude (Anthropic)". */
export function nameAndLab(participant: Profiled): string {
  return `${participant.profile.name} (${participant.profile.lab})`;
}

export function bullets(items: readonly string[], indent = ""): string {
  return items.map((item) => `${indent}- ${item}`).join("\n");
}

export function numbered(items: readonly string[]): string {
  return items.map((item, index) => `${index + 1}. ${item}`).join("\n");
}

export function hitsLine(hits: { hits: number; total: number } | null): string | null {
  if (hits === null) return null;
  return `Na dica anterior, ${hits.hits} de ${hits.total} acertaram.`;
}

/** Junta blocos com uma linha em branco entre eles, pulando os ausentes. */
export function blocks(...parts: readonly (string | null)[]): string {
  return parts.filter((part): part is string => part !== null).join("\n\n");
}

// Cópia por chamada, para ninguém alterar o schema compartilhado.
export function schemaCopy(schema: JsonSchema): JsonSchema {
  return structuredClone(schema);
}
