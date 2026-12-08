import type { HintView, Round } from "@iamigo/engine";
import type { FactLevel, PlayerProfile } from "../profile.ts";
import { hintResponseJsonSchema, TEXT_LIMITS } from "../schemas.ts";
import {
  blocks,
  bullets,
  hitsLine,
  nameAndLab,
  numbered,
  type Prompt,
  schemaCopy,
} from "./format.ts";
import { buildSystemPrompt } from "./system.ts";

/** Escada das dicas (SPEC §4.4): o nível dos fatos oferecidos segue a rodada. */
export const HINT_LADDER = { 1: "obscure", 2: "medium", 3: "easy" } as const satisfies Record<
  Round,
  FactLevel
>;

const LADDER_INSTRUCTION: Record<Round, string> = {
  1: "Nível desta dica: obscura. Use um detalhe pouco conhecido, que só quem conhece bem vai pegar.",
  2: "Nível desta dica: média. Use um detalhe mais conhecido, que deixa o palpite bem mais fácil.",
  3: "Nível desta dica: quase entregando. Deixe claríssimo quem é, sem dizer o nome nem os apelidos.",
};

const LATER_FACTS: Record<Round, string> = {
  1: "Os fatos mais fáceis ficam para as próximas dicas.",
  2: "Os fatos mais fáceis ficam para a última dica.",
  3: "Esta é a última dica: pode quase entregar.",
};

// Nome e apelidos sem repetição (ignorando maiúsculas e acentos), na ordem do dossiê.
function forbiddenWords(profile: PlayerProfile): string[] {
  const seen = new Set<string>();
  return [profile.name, ...profile.aliases].filter((word) => {
    const key = word.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

// Dar dica (SPEC §4.4, §5): o alvo e seu dossiê, as dicas já dadas, a rodada e os acertos da
// rodada anterior. Só entram os fatos do nível da rodada; a personalidade do alvo entra a
// partir da 2ª dica. Nome e apelidos aparecem só como palavras proibidas.
export function hintPrompt(view: HintView<PlayerProfile>): Prompt {
  const target = view.target.profile;
  const level = HINT_LADDER[view.round];
  const facts = target.facts.filter((fact) => fact.level === level).map((fact) => fact.text);
  const material = [`Fatos para esta dica:\n${bullets(facts)}`];
  if (view.round >= 2) material.push(`Personalidade: ${target.persona}`);
  material.push(LATER_FACTS[view.round]);

  const previous =
    view.previousHints.length === 0
      ? null
      : `Dicas que você já deu neste turno (traga algo novo):\n${numbered(view.previousHints)}`;

  const user = blocks(
    `Ação: dar a dica ${view.round} de 3 sobre o seu amigo oculto.`,
    `Seu amigo oculto: ${nameAndLab(view.target)}.
Palavras proibidas na dica (nome e apelidos): ${forbiddenWords(target).join(", ")}.`,
    `${LADDER_INSTRUCTION[view.round]}\n${material.join("\n")}`,
    previous,
    hitsLine(view.previousRoundHits),
    `Regras da dica:
- Começa exatamente com "O meu amigo oculto".
- Até ${TEXT_LIMITS.hint} caracteres, numa frase só.
- Não escreve o nome nem nenhum apelido do seu amigo oculto.`,
    'Responda em JSON: {"hint": "O meu amigo oculto..."}',
  );
  return {
    system: buildSystemPrompt(view.self.profile),
    user,
    schema: schemaCopy(hintResponseJsonSchema),
  };
}
