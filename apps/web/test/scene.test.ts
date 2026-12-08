import { scoresFromEvents } from "@iamigo/engine";
import { describe, expect, it } from "vitest";
import { type BeatKind, buildBeats } from "../src/scene/beats.ts";
import { narrate } from "../src/scene/narration.ts";
import { type Scene, type SceneSeat, type SeatState, sceneAt } from "../src/scene/scene.ts";
import { FIXTURE_NAMES, loadFixture } from "./scene-fixtures.ts";

const prototipo = loadFixture("prototipo");
const beats = buildBeats(prototipo);
const indexOf = (kind: BeatKind, turn?: number, round?: number) =>
  beats.findIndex(
    (beat) =>
      beat.kind === kind &&
      (turn === undefined || beat.turn === turn) &&
      (round === undefined || beat.round === round),
  );

const COLORS = {
  kimi: ["Kimi", "#F3CF63"],
  gpt: ["GPT", "#7FD3AE"],
  glm: ["GLM", "#7FD0D8"],
  claude: ["Claude", "#F5B27A"],
  deepseek: ["DeepSeek", "#B3BCF7"],
  mistral: ["Mistral", "#F59AA6"],
  qwen: ["Qwen", "#CDAEF6"],
  gemini: ["Gemini", "#93B4F7"],
} as const;
type Id = keyof typeof COLORS;

// Assento compacto: [id, estado, revelado, pontos, ganhos no turno, presente embrulhado].
type Row = [Id, SeatState, boolean, number, number | null, boolean];
const seats = (rows: Row[]): SceneSeat[] =>
  rows.map(([id, state, revealed, points, pointsGained, giftWrapped]) => ({
    id,
    name: COLORS[id][0],
    color: COLORS[id][1],
    state,
    revealed,
    points,
    pointsGained,
    giftWrapped,
  }));

// Ordem da festa depois da revelação do turno 3 (tela 6-placar: "Kimi → ?" e "? → ?").
const ORDER_T3_BEFORE = [
  { from: "gpt", to: "mistral" },
  { from: "mistral", to: "claude" },
  { from: "claude", to: null },
  ...Array.from({ length: 5 }, () => ({ from: null, to: null })),
];
const ORDER_T3_AFTER = [
  { from: "gpt", to: "mistral" },
  { from: "mistral", to: "claude" },
  { from: "claude", to: "kimi" },
  { from: "kimi", to: null },
  ...Array.from({ length: 4 }, () => ({ from: null, to: null })),
];
const SCORES_T3_BEFORE = {
  kimi: 6,
  gpt: 3,
  glm: 6,
  claude: 6,
  deepseek: 5,
  mistral: 3,
  qwen: 5,
  gemini: 5,
};
// Tela 6-placar, "após 3 de 8 rodadas": Kimi 9, GLM 9, Qwen 8, Gemini 7, DeepSeek 7, Claude 6,
// Mistral 5, GPT 4.
const SCORES_T3_AFTER = {
  kimi: 9,
  gpt: 4,
  glm: 9,
  claude: 6,
  deepseek: 7,
  mistral: 5,
  qwen: 8,
  gemini: 7,
};
const HINT_1 =
  "O meu amigo oculto trabalha numa empresa batizada por causa de um disco de rock progressivo.";
const HINT_2 =
  "O meu amigo oculto já lia livros inteiros de uma vez quando todo mundo ainda engasgava com 8 mil tokens.";

// Turno 3 da partida de exemplo (Claude → Kimi), conferido com docs/design/mobile/*.html.
const thinkingT3 = (state: SeatState): Row[] => [
  ["kimi", state, false, 6, null, true],
  ["gpt", state, false, 3, null, false],
  ["glm", state, false, 6, null, true],
  ["claude", "presenter", true, 6, null, true],
  ["deepseek", state, false, 5, null, true],
  ["mistral", state, true, 3, null, false],
  ["qwen", state, false, 5, null, true],
  ["gemini", state, false, 5, null, true],
];
const afterRevealT3 = (claudeWrapped: boolean): Row[] => [
  ["kimi", "target", true, 9, 3, true],
  ["gpt", "idle", false, 4, 1, false],
  ["glm", "idle", false, 9, 3, true],
  ["claude", "presenter", true, 6, null, claudeWrapped],
  ["deepseek", "idle", false, 7, 2, true],
  ["mistral", "idle", true, 5, 2, false],
  ["qwen", "idle", false, 8, 3, true],
  ["gemini", "idle", false, 7, 2, true],
];
const allHit = ["kimi", "gpt", "glm", "deepseek", "mistral", "qwen", "gemini"].map((seat) => ({
  seat,
  result: "hit" as const,
}));

describe("sceneAt: cenas de referência (prototipo, turno 3 Claude → Kimi)", () => {
  it("1-dica: segunda dica, dicas anteriores, os outros pensando", () => {
    const index = indexOf("hint", 3, 2);
    expect(index).toBe(21);
    expect(sceneAt(prototipo, index)).toEqual({
      kind: "hint",
      turn: 3,
      round: 2,
      seats: seats(thinkingT3("thinking")),
      presenter: "claude",
      target: null,
      center: ["claude"],
      mainBalloon: { speaker: "claude", kind: "hint", text: HINT_2, line: null },
      miniBalloons: ["kimi", "gpt", "glm", "deepseek", "mistral", "qwen", "gemini"].map((seat) => ({
        seat,
        kind: "thinking",
        text: "…",
      })),
      previousHints: [{ round: 1, text: HINT_1 }],
      comments: [],
      roundResult: { round: 1, hits: 3, total: 7 },
      guessResults: [],
      partyOrder: ORDER_T3_BEFORE,
      scores: SCORES_T3_BEFORE,
      finished: false,
      narration: "Claude dá a 2ª dica. Os outros sete pensam…",
      progress: { index: 21, total: 65 },
    } satisfies Scene);
  });

  it("2-palpites: palpites nos mini-balões, só a contagem de acertos, sem cores", () => {
    const index = indexOf("guess", 3, 2);
    expect(sceneAt(prototipo, index)).toEqual({
      kind: "guess",
      turn: 3,
      round: 2,
      seats: seats(thinkingT3("guessing")),
      presenter: "claude",
      target: null,
      center: ["claude"],
      mainBalloon: {
        speaker: "claude",
        kind: "announce",
        text: "6 de 7 acertaram!",
        line: "Ainda falta um. Lá vem a 3ª dica.",
      },
      miniBalloons: [
        { seat: "kimi", kind: "guess", target: "kimi", text: "Sou eu!" },
        { seat: "gpt", kind: "guess", target: "gemini", text: "Gemini" },
        { seat: "glm", kind: "guess", target: "kimi", text: "Kimi" },
        { seat: "deepseek", kind: "guess", target: "kimi", text: "Kimi" },
        { seat: "mistral", kind: "guess", target: "kimi", text: "Kimi" },
        { seat: "qwen", kind: "guess", target: "kimi", text: "Kimi" },
        { seat: "gemini", kind: "guess", target: "kimi", text: "Kimi" },
      ],
      previousHints: [{ round: 1, text: HINT_1 }],
      comments: [{ by: "gpt", text: "Contexto gigante é coisa do Gemini." }],
      roundResult: { round: 2, hits: 6, total: 7 },
      guessResults: [],
      partyOrder: ORDER_T3_BEFORE,
      scores: SCORES_T3_BEFORE,
      finished: false,
      narration: "6 de 7 acertaram. Claude vai dar mais uma dica.",
      progress: { index: 22, total: 65 },
    } satisfies Scene);
  });

  it("3-revelacao: alvo vai à frente, +N por assento, acertos coloridos, placar atualizado", () => {
    const index = indexOf("reveal", 3);
    expect(sceneAt(prototipo, index)).toEqual({
      kind: "reveal",
      turn: 3,
      round: null,
      seats: seats(afterRevealT3(true)),
      presenter: "claude",
      target: "kimi",
      center: ["claude", "kimi"],
      mainBalloon: {
        speaker: "claude",
        kind: "announce",
        text: "O meu amigo oculto é… Kimi!",
        line: null,
      },
      miniBalloons: [
        { seat: "kimi", kind: "points", points: 3, text: "+3" },
        { seat: "gpt", kind: "points", points: 1, text: "+1" },
        { seat: "glm", kind: "points", points: 3, text: "+3" },
        { seat: "deepseek", kind: "points", points: 2, text: "+2" },
        { seat: "mistral", kind: "points", points: 2, text: "+2" },
        { seat: "qwen", kind: "points", points: 3, text: "+3" },
        { seat: "gemini", kind: "points", points: 2, text: "+2" },
      ],
      previousHints: [],
      comments: [],
      roundResult: { round: 3, hits: 7, total: 7 },
      guessResults: allHit,
      partyOrder: ORDER_T3_AFTER,
      scores: SCORES_T3_AFTER,
      finished: false,
      narration: "Claude revela: era Kimi! Kimi vai até a frente.",
      progress: { index: 25, total: 65 },
    } satisfies Scene);
  });

  it("4-presente: presente de Claude desembrulhado só agora", () => {
    const index = indexOf("gift", 3);
    expect(sceneAt(prototipo, index)).toEqual({
      kind: "gift",
      turn: 3,
      round: null,
      seats: seats(afterRevealT3(false)),
      presenter: "claude",
      target: "kimi",
      center: ["claude", "kimi"],
      mainBalloon: {
        speaker: "claude",
        kind: "gift",
        text: "Um vinil de rock progressivo dos anos 70",
        line: "Pra combinar com o nome da sua empresa.",
      },
      miniBalloons: [],
      previousHints: [],
      comments: [],
      roundResult: { round: 3, hits: 7, total: 7 },
      guessResults: allHit,
      partyOrder: ORDER_T3_AFTER,
      scores: SCORES_T3_AFTER,
      finished: false,
      narration: "Claude entrega o presente para Kimi.",
      progress: { index: 26, total: 65 },
    } satisfies Scene);
  });

  it("5-agradecimento: Kimi fala", () => {
    const index = indexOf("thanks", 3);
    expect(sceneAt(prototipo, index)).toEqual({
      kind: "thanks",
      turn: 3,
      round: null,
      seats: seats(afterRevealT3(false)),
      presenter: "claude",
      target: "kimi",
      center: ["claude", "kimi"],
      mainBalloon: {
        speaker: "kimi",
        kind: "thanks",
        text: "Obrigado, Claude! Vou ouvir o disco inteiro de uma vez, sem cortar o contexto. E você acertou em cheio, como sempre faz questão de dizer.",
        line: null,
      },
      miniBalloons: [],
      previousHints: [],
      comments: [],
      roundResult: { round: 3, hits: 7, total: 7 },
      guessResults: allHit,
      partyOrder: ORDER_T3_AFTER,
      scores: SCORES_T3_AFTER,
      finished: false,
      narration: "Kimi agradece e não perde a piada. Agora é a vez de Kimi ir para a frente.",
      progress: { index: 27, total: 65 },
    } satisfies Scene);
  });
});

describe("sceneAt: primeiros passos e fim (prototipo)", () => {
  it("intro: ninguém no centro, nada embrulhado, só o primeiro apresentador na ordem", () => {
    const scene = sceneAt(prototipo, 0);
    expect(scene).toMatchObject({
      kind: "intro",
      turn: null,
      round: null,
      presenter: null,
      target: null,
      center: [],
      mainBalloon: null,
      miniBalloons: [],
      roundResult: null,
      partyOrder: [
        { from: "gpt", to: null },
        ...Array.from({ length: 7 }, () => ({ from: null, to: null })),
      ],
      finished: false,
      progress: { index: 0, total: 65 },
    });
    expect(scene.seats.every((seat) => seat.state === "idle" && !seat.giftWrapped)).toBe(true);
  });

  it("gifts: todo assento com presente embrulhado, sem conteúdo", () => {
    const scene = sceneAt(prototipo, 1);
    expect(scene.kind).toBe("gifts");
    expect(scene.seats.every((seat) => seat.giftWrapped)).toBe(true);
    expect(scene.mainBalloon).toBeNull();
    expect(JSON.stringify(scene)).not.toContain("baguete");
  });

  it("walk: GPT vai à frente", () => {
    expect(sceneAt(prototipo, indexOf("walk", 1))).toMatchObject({
      kind: "walk",
      turn: 1,
      presenter: "gpt",
      center: ["gpt"],
      mainBalloon: { speaker: "gpt", kind: "announce", text: "Minha vez!" },
      narration: "GPT vai para a frente.",
    });
  });

  it("primeira dica e primeiro passo de palpites", () => {
    const hint = sceneAt(prototipo, indexOf("hint", 1, 1));
    expect(hint).toMatchObject({
      presenter: "gpt",
      target: null,
      mainBalloon: {
        speaker: "gpt",
        kind: "hint",
        text: "O meu amigo oculto… se apresentou ao mundo postando só um link de torrent, sem escrever uma palavra.",
      },
      previousHints: [],
      roundResult: null,
    });
    const guess = sceneAt(prototipo, indexOf("guess", 1, 1));
    expect(guess).toMatchObject({
      target: null,
      roundResult: { round: 1, hits: 6, total: 7 },
      guessResults: [],
      comments: [
        { by: "mistral", text: "Hum… será que sou eu?" },
        { by: "qwen", text: "Pesos abertos sem explicação? Cara de DeepSeek." },
      ],
      mainBalloon: { text: "6 de 7 acertaram!", line: "Ainda falta um. Lá vem a 2ª dica." },
    });
    expect(guess.miniBalloons).toContainEqual({
      seat: "mistral",
      kind: "guess",
      target: "mistral",
      text: "Sou eu!",
    });
    expect(guess.seats.every((seat) => seat.pointsGained === null && seat.points === 0)).toBe(true);
  });

  it("primeira revelação e primeiro presente", () => {
    const reveal = sceneAt(prototipo, indexOf("reveal", 1));
    expect(reveal).toMatchObject({ target: "mistral", center: ["gpt", "mistral"] });
    expect(reveal.scores).toEqual(
      scoresFromEvents(Object.keys(COLORS), prototipo.events.slice(0, 30)),
    );
    const gift = sceneAt(prototipo, indexOf("gift", 1));
    expect(gift.mainBalloon).toEqual({
      speaker: "gpt",
      kind: "gift",
      text: "Uma baguete de 1 trilhão de parâmetros",
      line: "Fresquinha, assada num cluster de GPU.",
    });
    expect(gift.seats.find((seat) => seat.id === "gpt")?.giftWrapped).toBe(false);
  });

  it("end: ordem da festa completa, todos revelados", () => {
    const scene = sceneAt(prototipo, beats.length - 1);
    expect(scene).toMatchObject({
      kind: "end",
      finished: true,
      presenter: null,
      target: null,
      center: [],
      mainBalloon: null,
      partyOrder: [
        { from: "gpt", to: "mistral" },
        { from: "mistral", to: "claude" },
        { from: "claude", to: "kimi" },
        { from: "kimi", to: "gemini" },
        { from: "gemini", to: "glm" },
        { from: "glm", to: "deepseek" },
        { from: "deepseek", to: "qwen" },
        { from: "qwen", to: "gpt" },
      ],
    });
    expect(scene.seats.every((seat) => seat.revealed && !seat.giftWrapped)).toBe(true);
  });

  it("passo fora da partida é RangeError", () => {
    expect(() => sceneAt(prototipo, -1)).toThrow(RangeError);
    expect(() => sceneAt(prototipo, 65)).toThrow(RangeError);
    expect(() => sceneAt(prototipo, 1.5)).toThrow(RangeError);
  });
});

describe("sceneAt: casos da partida real e da partida de 3", () => {
  it("llm-classica-8: turnos de uma rodada só, todos acertam e quem é alvo chuta a si mesmo", () => {
    const match = loadFixture("llm-classica-8");
    const list = buildBeats(match);
    const guess = list.findIndex((beat) => beat.kind === "guess" && beat.turn === 1);
    const scene = sceneAt(match, guess);
    expect(scene.mainBalloon).toMatchObject({
      text: "7 de 7 acertaram!",
      line: "Todo mundo acertou!",
    });
    expect(scene.narration).toBe("7 de 7 acertaram. Hora de revelar!");
    expect(scene.miniBalloons).toContainEqual({
      seat: "deepseek",
      kind: "guess",
      target: "deepseek",
      text: "Sou eu!",
    });
    expect(list[guess + 1]?.kind).toBe("reveal");
  });

  it("llm-test-3: 0 acertos, três rodadas, palpite de emergência igual aos outros", () => {
    const match = loadFixture("llm-test-3");
    const list = buildBeats(match);
    const at = (kind: BeatKind, turn: number, round?: number) =>
      sceneAt(
        match,
        list.findIndex(
          (b) => b.kind === kind && b.turn === turn && (round === undefined || b.round === round),
        ),
      );
    expect(at("guess", 1, 1).mainBalloon).toMatchObject({
      text: "0 de 2 acertaram!",
      line: "Ainda faltam 2. Lá vem a 2ª dica.",
    });
    expect(at("guess", 1, 2).narration).toBe("1 de 2 acertou. GPT vai dar mais uma dica.");
    expect(at("hint", 1, 1).narration).toBe("GPT dá a 1ª dica. Os outros dois pensam…");
    const reveal = at("reveal", 1);
    expect(reveal.miniBalloons).toEqual([
      { seat: "kimi", kind: "points", points: 2, text: "+2" },
      { seat: "glm", kind: "points", points: 1, text: "+1" },
    ]);
    // Turno 2, rodada 1: o palpite de emergência (meta.fallback) aparece como qualquer outro.
    expect(at("guess", 2, 1).miniBalloons).toHaveLength(2);
    expect(at("thanks", 3).narration).toBe(
      "GPT agradece e não perde a piada. Último presente entregue!",
    );
  });

  it("textos longos passam sem corte", () => {
    const match = loadFixture("llm-classica-8");
    const longest = match.events
      .filter((event) => event.type === "thanks_given")
      .reduce((a, b) => (b.text.length > a.text.length ? b : a));
    const index = buildBeats(match).findIndex((beat) => beat.fromSeq === longest.seq);
    expect(sceneAt(match, index).mainBalloon?.text).toBe(longest.text);
  });
});

describe("sceneAt: placar", () => {
  it.each(FIXTURE_NAMES)("%s: placar final = scoresFromEvents = match_finished", (name) => {
    const match = loadFixture(name);
    const list = buildBeats(match);
    const final = sceneAt(match, list.length - 1);
    const ids = match.participants.map((participant) => participant.id);
    expect(final.scores).toEqual(scoresFromEvents(ids, match.events));
    const finished = match.events.find((event) => event.type === "match_finished");
    expect(finished?.type === "match_finished" && finished.scores).toEqual(final.scores);
    for (const seat of final.seats) expect(seat.points).toBe(final.scores[seat.id]);
  });

  it.each(FIXTURE_NAMES)("%s: placar acumulado nunca diminui", (name) => {
    const match = loadFixture(name);
    let previous: Record<string, number> | null = null;
    for (let index = 0; index < buildBeats(match).length; index++) {
      const { scores } = sceneAt(match, index);
      if (previous)
        for (const [id, points] of Object.entries(scores))
          expect(points).toBeGreaterThanOrEqual(previous[id] ?? 0);
      previous = scores;
    }
  });
});

describe("sceneAt: determinismo e serialização", () => {
  it.each(FIXTURE_NAMES)("%s: ida e volta dão a mesma cena; JSON e structuredClone", (name) => {
    const match = loadFixture(name);
    const total = buildBeats(match).length;
    const forward = Array.from({ length: total }, (_, index) => sceneAt(match, index));
    for (let index = total - 1; index >= 0; index--) {
      const scene = sceneAt(match, index);
      expect(scene).toEqual(forward[index]);
      expect(JSON.parse(JSON.stringify(scene))).toEqual(scene);
      expect(structuredClone(scene)).toEqual(scene);
    }
    // Saltos aleatórios (ordem fixa) também.
    for (const index of [5, 0, total - 1, 3, 3, 1])
      expect(sceneAt(match, index)).toEqual(forward[index]);
  });
});

describe("narração: um modelo por tipo de passo", () => {
  const expected: Record<BeatKind, [number, string]> = {
    intro: [
      0,
      "O sorteio foi feito em segredo. Cada modelo só sabe quem tirou, e quem já foi revelado.",
    ],
    gifts: [1, "Antes de começar, cada modelo escolheu um presente para o seu amigo oculto."],
    walk: [indexOf("walk", 3), "Claude vai para a frente."],
    hint: [indexOf("hint", 3, 1), "Claude dá a 1ª dica. Os outros sete pensam…"],
    guess: [indexOf("guess", 3, 3), "7 de 7 acertaram. Hora de revelar!"],
    reveal: [indexOf("reveal", 3), "Claude revela: era Kimi! Kimi vai até a frente."],
    gift: [indexOf("gift", 3), "Claude entrega o presente para Kimi."],
    thanks: [
      indexOf("thanks", 3),
      "Kimi agradece e não perde a piada. Agora é a vez de Kimi ir para a frente.",
    ],
    end: [64, "Fim de festa! Todos os amigos ocultos foram revelados."],
  };
  it.each(Object.entries(expected))("%s", (kind, [index, text]) => {
    const scene = sceneAt(prototipo, index);
    expect(scene.kind).toBe(kind);
    expect(scene.narration).toBe(text);
  });

  it("guess na 3ª dica sem todos acertarem", () => {
    expect(narrate.guess("Claude", 3, 5, 7)).toBe(
      "5 de 7 acertaram. Acabaram as dicas, hora de revelar.",
    );
  });
});
