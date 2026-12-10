import type { HintView, Round } from "@iamigo/engine";
import type { FactLevel, PlayerProfile } from "../profile.ts";
import { hintResponseJsonSchema, TEXT_LIMITS } from "../schemas.ts";
import { giveawaysBlocked } from "../validate.ts";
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

/** Quantos fatos do nível da rodada o apresentador recebe (todos, se o alvo tiver menos). */
export const HINT_FACT_COUNT = { 1: 3, 2: 2, 3: 2 } as const satisfies Record<Round, number>;

/** Alvo de tamanho da 1ª dica no prompt; o limite validado continua `TEXT_LIMITS.hint` (200). */
export const FIRST_HINT_TARGET_LENGTH = 140;

const LADDER_INSTRUCTION: Record<Round, string> = {
  1: "Nível desta dica: obscura. É uma charada, não uma citação: conte o fato de lado, com uma piada ou uma metáfora.",
  2: "Nível desta dica: média. Use no máximo UM fato, só de relance, mais a personalidade do seu amigo oculto como cor: o jeito dele é tempero, não a pista principal.",
  3: "Nível desta dica: quase entregando. Deixe claríssimo quem é, sem dizer o nome nem os apelidos.",
};

const ROUND_RULES: Record<Round, readonly string[]> = {
  1: [
    "Sem datas, números, nomes de produtos, nomes de pessoas, cidades ou países.",
    `Mire em até ${FIRST_HINT_TARGET_LENGTH} caracteres.`,
    "Não use os seus próprios tiques como pista.",
    "Os fatos são só matéria-prima: reescreva de lado e não copie datas, números, nomes nem as palavras proibidas.",
  ],
  2: [
    'Sem números exatos, quantidades de parâmetros, preços, datas nem nomes de versão: diga de forma vaga ("um monte", "há uns anos", "bem barato"). Também sem nomes de produtos nem de pessoas.',
    "Os fatos são só matéria-prima: parafraseie e não copie números, datas, nomes de produtos, de pessoas nem as palavras proibidas.",
    "Use no máximo um fato e um traço de personalidade, de forma vaga; não despeje detalhes.",
  ],
  3: ["Vale tudo, menos o nome e os apelidos."],
};

const LATER_FACTS: Record<Round, string> = {
  1: "Os fatos mais fáceis ficam para as próximas dicas.",
  2: "Os fatos mais fáceis ficam para a última dica.",
  3: "Esta é a última dica: pode quase entregar.",
};

const key = (word: string): string => word.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

// Palavras sem repetição (ignorando maiúsculas e acentos), na ordem dada, pulando as de `skip`.
// Serve só para a lista do prompt não repetir a mesma palavra (mesma chave de `normalizeAlias`
// do schema dos dossiês). Não é o bloqueio: o validador casa por tokens (`findAliasLeak`), e uma
// palavra que este filtro tira da lista de giveaways continua bloqueada como nome ou apelido.
function unique(words: readonly string[], skip: ReadonlySet<string> = new Set()): string[] {
  const seen = new Set(skip);
  return words.filter((word) => {
    const normalized = key(word);
    if (seen.has(normalized)) return false;
    seen.add(normalized);
    return true;
  });
}

/** Hash FNV-1a de 32 bits sobre as unidades UTF-16: estável, puro e sem RNG. */
export function stableHash(text: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash;
}

/**
 * Fatos do nível da rodada oferecidos ao apresentador (SPEC §4.4): `HINT_FACT_COUNT[round]`
 * fatos seguidos (com volta ao início), na ordem do dossiê, a partir de um deslocamento tirado
 * do hash de `presenter id + target id`. O mesmo par recebe sempre os mesmos fatos (replay
 * idêntico) e pares diferentes em geral recebem fatos diferentes; se o alvo tem poucos fatos do
 * nível, todos entram.
 */
export function hintFacts(
  profile: PlayerProfile,
  round: Round,
  presenterId: string,
  targetId: string,
): string[] {
  const level = HINT_LADDER[round];
  const facts = profile.facts.filter((fact) => fact.level === level).map((fact) => fact.text);
  const count = HINT_FACT_COUNT[round];
  if (facts.length <= count) return facts;
  const offset = stableHash(`${presenterId}\u0000${targetId}`) % facts.length;
  return Array.from({ length: count }, (_, index) => {
    const fact = facts[(offset + index) % facts.length];
    if (fact === undefined) throw new Error("índice de fato fora da lista");
    return fact;
  });
}

// Dar dica (SPEC §4.4, §5): o alvo e seu dossiê, as dicas já dadas, a rodada e os acertos da
// rodada anterior. Só entram alguns fatos do nível da rodada (`hintFacts`); a personalidade do
// alvo entra a partir da 2ª dica. Nome e apelidos aparecem só como palavras proibidas, e os
// `giveaways` também, mas só nas rodadas em que são proibidos (1 e 2).
export function hintPrompt(view: HintView<PlayerProfile>): Prompt {
  const target = view.target.profile;
  const facts = hintFacts(target, view.round, view.self.id, view.target.id);
  const material = [`Fatos para esta dica:\n${bullets(facts)}`];
  if (view.round >= 2) material.push(`Personalidade: ${target.persona}`);
  material.push(LATER_FACTS[view.round]);

  const names = unique([target.name, ...target.aliases]);
  const giveaways = giveawaysBlocked(view.round)
    ? unique(target.giveaways ?? [], new Set(names.map(key)))
    : [];
  const forbidden = [`Palavras proibidas na dica (nome e apelidos): ${names.join(", ")}.`];
  if (giveaways.length > 0)
    forbidden.push(
      `Também proibidas nesta dica (entregam demais; liberadas só na 3ª): ${giveaways.join(", ")}.`,
    );

  const previous =
    view.previousHints.length === 0
      ? null
      : `Dicas que você já deu neste turno (traga algo novo):\n${numbered(view.previousHints)}`;
  const adapt =
    view.previousRoundHits === null
      ? null
      : "Se ninguém acertou a dica anterior, facilite; se quase todos acertaram, não tem problema: siga a escada.";

  const user = blocks(
    `Ação: dar a dica ${view.round} de 3 sobre o seu amigo oculto.`,
    `Seu amigo oculto: ${nameAndLab(view.target)}.\n${forbidden.join("\n")}`,
    `${LADDER_INSTRUCTION[view.round]}\n${material.join("\n")}`,
    previous,
    hitsLine(view.previousRoundHits),
    adapt,
    `Regras da dica:
- Começa exatamente com "O meu amigo oculto".
- Até ${TEXT_LIMITS.hint} caracteres, numa frase só.
- Não escreve o nome nem nenhum apelido do seu amigo oculto${giveaways.length > 0 ? ", nem as outras palavras proibidas acima" : ""}.
${bullets(ROUND_RULES[view.round])}
- Fale com a sua voz, mas a dica é sobre o seu amigo oculto, não sobre você.`,
    'Responda em JSON: {"hint": "O meu amigo oculto..."}',
  );
  return {
    system: buildSystemPrompt(view.self.profile),
    user,
    schema: schemaCopy(hintResponseJsonSchema),
  };
}
