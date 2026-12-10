import type { GuessView } from "@iamigo/engine";
import type { PlayerProfile } from "../profile.ts";
import { guessResponseJsonSchema, TEXT_LIMITS } from "../schemas.ts";
import {
  blocks,
  bullets,
  hitsLine,
  nameAndLab,
  numbered,
  type Profiled,
  type Prompt,
  schemaCopy,
} from "./format.ts";
import { buildSystemPrompt } from "./system.ts";

/** Alvo de tamanho do comentário no prompt; o limite validado continua `TEXT_LIMITS.quip`. */
export const QUIP_TARGET_LENGTH = 80;

// Só nome, laboratório e personalidade (SPEC §5): fatos e provocações dos candidatos ficam
// fora do palpite, para o modelo chutar pelo que sabe e não procurar a dica num texto.
function candidateBlock(candidate: Profiled, selfId: string): string {
  const you = candidate.id === selfId ? " (você)" : "";
  return `- ${candidate.id}: ${nameAndLab(candidate)}${you}
  Personalidade: ${candidate.profile.persona}`;
}

// Palpitar (SPEC §4.5, §5): as dicas do turno, os candidatos (nome, laboratório e
// personalidade), quem apresenta, o próprio alvo, os próprios palpites anteriores e os acertos
// da rodada anterior. A view traz os perfis inteiros; é este prompt que recorta.
export function guessPrompt(view: GuessView<PlayerProfile>): Prompt {
  const presenter = view.presenter.profile;
  const nameOf = (id: string): string => {
    const candidate = view.candidates.find((entry) => entry.id === id);
    return candidate ? `${candidate.profile.name} (${id})` : id;
  };
  const ownGuesses =
    view.ownPreviousGuesses.length === 0
      ? null
      : `Seus palpites anteriores neste turno:\n${bullets(
          view.ownPreviousGuesses.map((guess) => `dica ${guess.round}: ${nameOf(guess.target)}`),
        )}`;

  const user = blocks(
    `Ação: palpitar quem é o amigo oculto de ${presenter.name}, depois da dica ${view.round} de 3.`,
    `Quem apresenta: ${nameAndLab(view.presenter)}.\nPersonalidade: ${presenter.persona}`,
    `Dicas deste turno:\n${numbered(view.hints)}`,
    hitsLine(view.previousRoundHits),
    ownGuesses,
    `Candidatos (use o id no campo target):\n${view.candidates
      .map((candidate) => candidateBlock(candidate, view.self.id))
      .join("\n")}`,
    `Lembrete: o seu amigo oculto é ${nameAndLab(view.ownTarget)}, id ${view.ownTarget.id}. Cada participante foi tirado por uma pessoa só. Chutar você mesmo ou o seu próprio amigo oculto é permitido.`,
    `Como palpitar:
- A 1ª dica é feita para ser difícil: errar nela é normal e não custa nada.
- Chute pela dica e pelo que você sabe dos modelos, não por quem sobrou na lista.`,
    `Resposta:
- target: o id de um dos candidatos.
- quip: opcional, até ${QUIP_TARGET_LENGTH} caracteres (nunca mais de ${TEXT_LIMITS.quip}). Só inclua o quip se tiver uma piada boa e nova: uma alfinetada em quem apresenta, no suposto alvo ou em você mesmo, ou a sua confiança no chute. Não repita palavras da dica. Se não tiver nada novo, omita o campo quip (não escreva texto vazio; "quip": null também vale): um palpite sem comentário é melhor que um comentário fraco.`,
    'Responda em JSON, só com o target quando não houver piada: {"target": "id"}. Com piada: {"target": "id", "quip": "..."}',
  );
  return {
    system: buildSystemPrompt(view.self.profile),
    user,
    schema: schemaCopy(guessResponseJsonSchema),
  };
}
