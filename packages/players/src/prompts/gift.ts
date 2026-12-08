import type { GiftView } from "@iamigo/engine";
import type { PlayerProfile } from "../profile.ts";
import { giftResponseJsonSchema, TEXT_LIMITS } from "../schemas.ts";
import { blocks, bullets, nameAndLab, type Prompt, schemaCopy } from "./format.ts";
import { buildSystemPrompt } from "./system.ts";

// Escolher presente (SPEC §4.3, §5): o alvo, o dossiê do alvo e a lista de participantes.
export function giftPrompt(view: GiftView<PlayerProfile>): Prompt {
  const target = view.target.profile;
  const user = blocks(
    "Ação: escolher o presente do seu amigo oculto.",
    `Seu amigo oculto: ${nameAndLab(view.target)}.
Personalidade: ${target.persona}
Fatos:
${bullets(target.facts.map((fact) => fact.text))}
Provocações conhecidas:
${bullets(target.roast)}`,
    `A festa tem ${view.participants.length} participantes. O presente só aparece na revelação, depois das dicas, e a frase é dita na entrega, na frente de todo mundo.
Escolha um presente engraçado e carinhoso, que brinque com algo do seu amigo oculto.
- name: o nome do presente, até ${TEXT_LIMITS.giftName} caracteres.
- line: a frase da entrega, até ${TEXT_LIMITS.giftLine} caracteres.`,
    'Responda em JSON: {"name": "...", "line": "..."}',
  );
  return {
    system: buildSystemPrompt(view.self.profile),
    user,
    schema: schemaCopy(giftResponseJsonSchema),
  };
}
