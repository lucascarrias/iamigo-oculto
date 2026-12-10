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
    `Como agradecer:
- Não comece com frases genéricas como "Obrigado", "Obrigada", "Adorei", "Amei", "Que presente" ou "Que presente certeiro".
- Reaja a UM detalhe engraçado do presente e faça uma alfinetada de leve ou um gancho ligado à personalidade ou às provocações de ${presenter.name}.
- Mencione o detalhe, não reconte o presente inteiro: não repita a descrição nem a frase da entrega, o público já ouviu.
- Fale com a sua voz; o carinho aparece no jeito, não na fórmula de agradecimento.
- thanks: o agradecimento, até ${TEXT_LIMITS.thanks} caracteres.`,
    'Responda em JSON: {"thanks": "..."}',
  );
  return {
    system: buildSystemPrompt(view.self.profile),
    user,
    schema: schemaCopy(thanksResponseJsonSchema),
  };
}
