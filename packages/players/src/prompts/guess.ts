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

function candidateBlock(candidate: Profiled, selfId: string): string {
  const you = candidate.id === selfId ? " (você)" : "";
  return `- ${candidate.id}: ${nameAndLab(candidate)}${you}
  Personalidade: ${candidate.profile.persona}
  Fatos:
${bullets(
  candidate.profile.facts.map((fact) => fact.text),
  "  ",
)}`;
}

// Palpitar (SPEC §4.5, §5): as dicas do turno, os candidatos e seus dossiês, quem apresenta,
// o próprio alvo, os próprios palpites anteriores e os acertos da rodada anterior.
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
    `- target: o id de um dos candidatos.
- quip: opcional, um comentário curto e engraçado sobre o palpite, até ${TEXT_LIMITS.quip} caracteres.`,
    'Responda em JSON: {"target": "id", "quip": "..."}',
  );
  return {
    system: buildSystemPrompt(view.self.profile),
    user,
    schema: schemaCopy(guessResponseJsonSchema),
  };
}
