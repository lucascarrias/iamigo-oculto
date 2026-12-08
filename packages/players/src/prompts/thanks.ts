import type { ThanksView } from "@iamigo/engine";
import type { PlayerProfile } from "../profile.ts";
import { TEXT_LIMITS, thanksResponseJsonSchema } from "../schemas.ts";
import { blocks, bullets, nameAndLab, type Prompt, schemaCopy } from "./format.ts";
import { buildSystemPrompt } from "./system.ts";

// Agradecer (SPEC §4.4, §5): quem tirou o jogador, o presente e o dossiê de quem apresenta.
export function thanksPrompt(view: ThanksView<PlayerProfile>): Prompt {
  const presenter = view.presenter.profile;
  const user = blocks(
    "Ação: agradecer o presente.",
    `Quem tirou você: ${nameAndLab(view.presenter)}, que acabou de revelar isso.
Personalidade de ${presenter.name}: ${presenter.persona}
Provocações conhecidas sobre ${presenter.name}:
${bullets(presenter.roast)}`,
    `O presente: ${view.gift.name}\nA frase da entrega: "${view.gift.line}"`,
    `Agradeça com humor e carinho, reaja ao presente e, se quiser, provoque ${presenter.name} de leve.
- thanks: o agradecimento, até ${TEXT_LIMITS.thanks} caracteres.`,
    'Responda em JSON: {"thanks": "..."}',
  );
  return {
    system: buildSystemPrompt(view.self.profile),
    user,
    schema: schemaCopy(thanksResponseJsonSchema),
  };
}
