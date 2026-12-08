// @vitest-environment happy-dom
import { type Match, parseMatch } from "@iamigo/engine";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import classica8 from "../../../fixtures/matches/llm-classica-8.json?raw";
import test3 from "../../../fixtures/matches/llm-test-3.json?raw";
import prototipo from "../../../fixtures/matches/prototipo.json?raw";
import { FaixaCards, joinNames } from "../src/components/FaixaCards.tsx";
import { MatchPage } from "../src/components/MatchPage.tsx";
import { buildBeats } from "../src/scene/beats.ts";
import { hitsSentence } from "../src/scene/narration.ts";
import { type Scene, sceneAt } from "../src/scene/scene.ts";
import {
  BALLOON_BOTTOM,
  BALLOON_MAX_HEIGHT,
  BALLOON_MAX_WIDTH,
  balloonFit,
  balloonLength,
  MINI_MAX_WIDTH,
  mainBalloonBox,
  miniBalloonBox,
  miniBalloonSpan,
} from "../src/stage/balloons.ts";
import {
  CENTER_SCALE,
  centerPositions,
  MAX_SEATS,
  MIN_SEATS,
  STAGE_HEIGHT,
  STAGE_WIDTH,
  seatPositions,
} from "../src/stage/geometry.ts";
import { Stage, stageParticipants } from "../src/stage/Stage.tsx";

// Fixtures via ?raw: no happy-dom, `new URL(import.meta.url)` não é file:.
const FIXTURES = { prototipo, "llm-classica-8": classica8, "llm-test-3": test3 } as const;
type FixtureName = keyof typeof FIXTURES;
const FIXTURE_NAMES = Object.keys(FIXTURES) as FixtureName[];
const loadFixture = (name: FixtureName): Match => parseMatch(JSON.parse(FIXTURES[name]));

afterEach(cleanup);

function renderBeat(match: Match, index: number, scene: Scene = sceneAt(match, index)) {
  const view = render(
    <>
      <Stage scene={scene} participants={stageParticipants(match.participants)} />
      <FaixaCards scene={scene} />
    </>,
  );
  return { scene, ...view };
}

const textOf = (root: Element, selector: string) =>
  root.querySelector(selector)?.textContent ?? null;

// Resumo do balão principal no DOM (o "golden" dos passos 19-28).
function describeBalloon(container: HTMLElement) {
  const el = container.querySelector("[data-balloon]") as HTMLElement | null;
  if (!el) return null;
  return {
    kind: el.dataset.balloon,
    speaker: el.dataset.speaker,
    fit: el.dataset.fit,
    name: textOf(el, "[data-part='speaker']"),
    label: textOf(el, "[data-part='label']"),
    text: textOf(el, "[data-part='text']"),
    line: textOf(el, "[data-part='line']"),
    left: el.style.left,
    width: el.style.width,
    bottom: el.style.bottom,
    tail: el.style.getPropertyValue("--tail"),
    font: el.style.getPropertyValue("--balloon-font"),
  };
}

function describeMinis(container: HTMLElement) {
  return [...container.querySelectorAll<HTMLElement>("[data-mini]")].map((el) => ({
    seat: el.dataset.seatBalloon,
    kind: el.dataset.mini,
    text: el.querySelector(".mini-balloon__text")?.textContent ?? null,
    result: el.dataset.result ?? null,
  }));
}

function describeCards(container: HTMLElement) {
  return [...container.querySelectorAll<HTMLElement>("[data-card]")].map((card) => ({
    card: card.dataset.card,
    title: textOf(card, ".faixa-card__title"),
    items: [...card.querySelectorAll(".faixa-card__content")].map((item) => item.textContent),
  }));
}

const prototipoMatch = loadFixture("prototipo");
const HINT_1 =
  "O meu amigo oculto trabalha numa empresa batizada por causa de um disco de rock progressivo.";
const HINT_2 =
  "O meu amigo oculto já lia livros inteiros de uma vez quando todo mundo ainda engasgava com 8 mil tokens.";
const HINT_3 =
  "O meu amigo oculto mora literalmente na Lua. Bom, pelo menos o nome da empresa dele mora.";
const THINKING = ["kimi", "gpt", "glm", "deepseek", "mistral", "qwen", "gemini"].map((seat) => ({
  seat,
  kind: "thinking",
  text: null,
  result: null,
}));
const guesses = (texts: string[]) =>
  ["kimi", "gpt", "glm", "deepseek", "mistral", "qwen", "gemini"].map((seat, i) => ({
    seat,
    kind: "guess",
    text: texts[i] ?? null,
    result: null,
  }));

describe("balão principal: golden de prototipo, turno 3 (passos 19-28)", () => {
  const golden: Record<
    number,
    {
      balloon: ReturnType<typeof describeBalloon>;
      minis: ReturnType<typeof describeMinis>;
      cards: ReturnType<typeof describeCards>;
    }
  > = {
    19: {
      balloon: {
        kind: "hint",
        speaker: "claude",
        fit: "normal",
        name: "Claude",
        label: "Dica 1 de 3",
        text: HINT_1,
        line: null,
        left: "60px",
        width: "270px",
        bottom: "112px",
        tail: "135px",
        font: "17px",
      },
      minis: THINKING,
      cards: [],
    },
    20: {
      balloon: {
        kind: "announce",
        speaker: "claude",
        fit: "normal",
        name: "Claude",
        label: "Resultado da dica 1",
        text: "3 de 7 acertaram!",
        line: "Ainda faltam 4. Lá vem a 2ª dica.",
        left: "70px",
        width: "250px",
        bottom: "112px",
        tail: "125px",
        font: "22px",
      },
      minis: guesses(["Sou eu!", "DeepSeek", "Kimi", "GLM", "Qwen", "Kimi", "DeepSeek"]),
      cards: [
        {
          card: "comments",
          title: "Comentários",
          items: ["Kimi: Essa eu conheço bem…", "GPT: Rock? O DeepSeek tem cara de quem curte."],
        },
      ],
    },
    21: {
      balloon: {
        kind: "hint",
        speaker: "claude",
        fit: "normal",
        name: "Claude",
        label: "Dica 2 de 3",
        text: HINT_2,
        line: null,
        left: "60px",
        width: "270px",
        bottom: "112px",
        tail: "135px",
        font: "17px",
      },
      minis: THINKING,
      cards: [
        {
          card: "hints",
          title: "Dicas anteriores",
          items: [`Dica 1: ${HINT_1}3 de 7 acertaram`],
        },
      ],
    },
    22: {
      balloon: {
        kind: "announce",
        speaker: "claude",
        fit: "normal",
        name: "Claude",
        label: "Resultado da dica 2",
        text: "6 de 7 acertaram!",
        line: "Ainda falta um. Lá vem a 3ª dica.",
        left: "70px",
        width: "250px",
        bottom: "112px",
        tail: "125px",
        font: "22px",
      },
      minis: guesses(["Sou eu!", "Gemini", "Kimi", "Kimi", "Kimi", "Kimi", "Kimi"]),
      cards: [
        { card: "hints", title: "Dicas anteriores", items: [`Dica 1: ${HINT_1}`] },
        {
          card: "comments",
          title: "Comentários",
          items: ["GPT: Contexto gigante é coisa do Gemini."],
        },
      ],
    },
    23: {
      balloon: {
        kind: "hint",
        speaker: "claude",
        fit: "normal",
        name: "Claude",
        label: "Dica 3 de 3",
        text: HINT_3,
        line: null,
        left: "60px",
        width: "270px",
        bottom: "112px",
        tail: "135px",
        font: "17px",
      },
      minis: THINKING,
      cards: [
        {
          card: "hints",
          title: "Dicas anteriores",
          items: [`Dica 1: ${HINT_1}`, `Dica 2: ${HINT_2}6 de 7 acertaram`],
        },
      ],
    },
    24: {
      balloon: {
        kind: "announce",
        speaker: "claude",
        fit: "normal",
        name: "Claude",
        label: "Resultado da dica 3",
        text: "7 de 7 acertaram!",
        line: "Todo mundo acertou!",
        left: "70px",
        width: "250px",
        bottom: "112px",
        tail: "125px",
        font: "22px",
      },
      minis: guesses(["Sou eu!", "Kimi", "Kimi", "Kimi", "Kimi", "Kimi", "Kimi"]),
      cards: [
        {
          card: "hints",
          title: "Dicas anteriores",
          items: [`Dica 1: ${HINT_1}`, `Dica 2: ${HINT_2}`],
        },
        { card: "comments", title: "Comentários", items: ["GPT: Ah. A Lua. Agora entendi."] },
      ],
    },
    25: {
      // Apresentador em (135, 420): balão preso à margem de 20 px, cauda em 135 − 20.
      balloon: {
        kind: "announce",
        speaker: "claude",
        fit: "normal",
        name: "Claude",
        label: "Revelação",
        text: "O meu amigo oculto é… Kimi!",
        line: null,
        left: "20px",
        width: "250px",
        bottom: "112px",
        tail: "115px",
        font: "22px",
      },
      minis: [
        ["kimi", "+3"],
        ["gpt", "+1"],
        ["glm", "+3"],
        ["deepseek", "+2"],
        ["mistral", "+2"],
        ["qwen", "+3"],
        ["gemini", "+2"],
      ].map(([seat, text]) => ({ seat, kind: "points", text: text ?? null, result: "hit" })),
      cards: [
        {
          card: "points",
          title: "Pontos da rodada",
          items: ["+3 Kimi, GLM e Qwen", "+2 DeepSeek, Mistral e Gemini", "+1 GPT"],
        },
      ],
    },
    26: {
      balloon: {
        kind: "gift",
        speaker: "claude",
        fit: "normal",
        name: "Claude",
        label: "O presente",
        text: "Um vinil de rock progressivo dos anos 70",
        line: "Pra combinar com o nome da sua empresa.",
        left: "20px",
        width: "260px",
        bottom: "112px",
        tail: "115px",
        font: "19px",
      },
      minis: [],
      cards: [],
    },
    27: {
      // Quem fala é o alvo, em (255, 420): balão preso à margem direita (tela mobile 5).
      balloon: {
        kind: "thanks",
        speaker: "kimi",
        fit: "compact",
        name: "Kimi",
        label: "agradece",
        text: "Obrigado, Claude! Vou ouvir o disco inteiro de uma vez, sem cortar o contexto. E você acertou em cheio, como sempre faz questão de dizer.",
        line: null,
        left: "100px",
        width: "270px",
        bottom: "112px",
        tail: "155px",
        font: "15px",
      },
      minis: [],
      cards: [],
    },
    28: {
      balloon: {
        kind: "announce",
        speaker: "kimi",
        fit: "normal",
        name: "Kimi",
        label: null,
        text: "Minha vez!",
        line: "Tirei alguém aqui… vamos às dicas.",
        left: "70px",
        width: "250px",
        bottom: "112px",
        tail: "125px",
        font: "22px",
      },
      minis: [],
      cards: [],
    },
  };

  it.each(Object.keys(golden).map(Number))("passo %i", (index) => {
    const { container } = renderBeat(prototipoMatch, index);
    const expected = golden[index];
    expect(describeBalloon(container)).toEqual(expected?.balloon);
    expect(describeMinis(container)).toEqual(expected?.minis);
    expect(describeCards(container)).toEqual(expected?.cards);
  });

  it("passos sem fala não têm balão principal (abertura, presentes, fim)", () => {
    const beats = buildBeats(prototipoMatch);
    for (const kind of ["intro", "gifts", "end"]) {
      const index = beats.findIndex((beat) => beat.kind === kind);
      const { container, unmount } = renderBeat(prototipoMatch, index);
      expect(container.querySelector("[data-balloon]"), kind).toBeNull();
      unmount();
    }
  });
});

describe("textos longos", () => {
  const match = loadFixture("llm-classica-8");
  const beats = buildBeats(match);
  const scenes = beats.map((_, i) => sceneAt(match, i));
  const withBalloon = scenes.filter((scene) => scene.mainBalloon !== null);
  const longest = withBalloon.reduce((best, scene) =>
    balloonLength(scene.mainBalloon as NonNullable<Scene["mainBalloon"]>) >
    balloonLength(best.mainBalloon as NonNullable<Scene["mainBalloon"]>)
      ? scene
      : best,
  );

  // Estimativa conservadora da altura do balão: largura média de caractere de 0,56 em (a
  // Fredoka fica perto de 0,5 em em português) e a mesma conta para a linha de baixo (Nunito 12).
  function estimatedHeight(balloon: NonNullable<Scene["mainBalloon"]>): number {
    const { fontSize, width } = balloonFit(balloon);
    const inner = width - 2 * 14 - 2 * 2;
    const lines = (text: string, size: number) =>
      Math.ceil((Array.from(text).length * size * 0.56) / inner);
    const head = 14 + 4;
    const body = lines(balloon.text, fontSize) * fontSize * 1.32;
    const line = balloon.line ? 8 + 10 + lines(balloon.line, 12) * 12 * 1.35 : 0;
    return 2 * 10 + 2 * 2 + head + body + line;
  }

  it("o pior caso real (agradecimento de 227 caracteres) cabe no teto sem cortar o texto", () => {
    const balloon = longest.mainBalloon as NonNullable<Scene["mainBalloon"]>;
    expect(balloon.kind).toBe("thanks");
    expect(balloonLength(balloon)).toBe(227);
    const index = scenes.indexOf(longest);
    const { container } = renderBeat(match, index);
    const el = container.querySelector("[data-balloon]") as HTMLElement;
    expect(el.dataset.fit).toBe("tiny");
    expect(el.style.getPropertyValue("--balloon-font")).toBe("13px");
    expect(el.style.width).toBe(`${BALLOON_MAX_WIDTH}px`);
    // Texto inteiro no DOM (leitores de tela e rolagem interna leem tudo).
    expect(textOf(el, "[data-part='text']")).toBe(balloon.text);
    expect(estimatedHeight(balloon)).toBeLessThanOrEqual(BALLOON_MAX_HEIGHT);
  });

  it("até 300 caracteres a estimativa cabe no teto, em todos os tipos", () => {
    const text = "Palavra ".repeat(40).slice(0, 300);
    for (const kind of ["hint", "announce", "gift", "thanks"] as const) {
      const balloon = { speaker: "x", kind, text, line: null };
      expect(balloonFit(balloon).fit).toBe("tiny");
      expect(estimatedHeight(balloon), kind).toBeLessThanOrEqual(BALLOON_MAX_HEIGHT);
    }
    const gift = { speaker: "x", kind: "gift" as const, text: text.slice(0, 120), line: text };
    expect(balloonFit(gift).fontSize).toBe(13);
  });

  it("degraus de fonte pelo tamanho do texto", () => {
    const of = (length: number) =>
      balloonFit({ speaker: "x", kind: "hint", text: "a".repeat(length), line: null });
    expect(of(110)).toEqual({ fit: "normal", fontSize: 17, width: 270 });
    expect(of(111)).toEqual({ fit: "compact", fontSize: 15, width: 270 });
    expect(of(161)).toEqual({ fit: "small", fontSize: 14, width: 270 });
    expect(of(221)).toEqual({ fit: "tiny", fontSize: 13, width: 270 });
    // O tamanho nunca sobe acima do base do tipo (agradecimento: 16).
    expect(
      balloonFit({ speaker: "x", kind: "thanks", text: "a".repeat(50), line: null }).fontSize,
    ).toBe(16);
  });

  it.each(FIXTURE_NAMES)(
    "%s: todo balão principal fica dentro do palco, acima de quem fala",
    (name) => {
      const m = loadFixture(name);
      const total = buildBeats(m).length;
      for (let i = 0; i < total; i++) {
        const { scene, container, unmount } = renderBeat(m, i);
        const el = container.querySelector<HTMLElement>("[data-balloon]");
        if (scene.mainBalloon === null) {
          expect(el).toBeNull();
        } else {
          expect(el, `passo ${i}`).not.toBeNull();
          const left = Number.parseFloat(el?.style.left ?? "");
          const width = Number.parseFloat(el?.style.width ?? "");
          const tail = Number.parseFloat(el?.style.getPropertyValue("--tail") ?? "");
          expect(left).toBeGreaterThanOrEqual(0);
          expect(left + width).toBeLessThanOrEqual(STAGE_WIDTH);
          expect(width).toBeGreaterThanOrEqual(240);
          expect(width).toBeLessThanOrEqual(270);
          // Topo do balão (com o teto) dentro do palco; base acima da frente do palco.
          expect(STAGE_HEIGHT - BALLOON_BOTTOM - BALLOON_MAX_HEIGHT).toBeGreaterThan(0);
          // A cauda aponta para quem fala.
          const speakerX =
            scene.center.indexOf(scene.mainBalloon.speaker) >= 0
              ? centerPositions(scene.center.length)[
                  scene.center.indexOf(scene.mainBalloon.speaker)
                ]?.x
              : undefined;
          if (speakerX !== undefined) expect(left + tail).toBe(speakerX);
        }
        unmount();
      }
    },
  );

  it("base do balão acima do avatar (e do chapéu) de quem está na frente", () => {
    const presenterTop = 420 - (44 / 2) * CENTER_SCALE - 8 - 20 * CENTER_SCALE;
    expect(STAGE_HEIGHT - BALLOON_BOTTOM + 9).toBeLessThan(presenterTop + 9);
    const box = mainBalloonBox({ x: 195, y: 420 }, 270);
    expect(box).toEqual({ left: 60, width: 270, bottom: 112, tail: 135 });
  });
});

describe("mini-balões", () => {
  it("dentro do palco para 3..12 assentos, no assento e na frente", () => {
    for (let count = MIN_SEATS; count <= MAX_SEATS; count++) {
      const placements = [
        ...seatPositions(count).map((point) => ({ point, scale: 1 })),
        ...centerPositions(2).map((point, i) => ({ point, scale: i === 0 ? CENTER_SCALE : 1 })),
        ...centerPositions(1).map((point) => ({ point, scale: CENTER_SCALE })),
      ];
      for (const placement of placements) {
        const box = miniBalloonBox(placement);
        const span = miniBalloonSpan(box);
        const where = `${count} assentos, (${placement.point.x}, ${placement.point.y})`;
        expect(span.left, where).toBeGreaterThanOrEqual(0);
        expect(span.right, where).toBeLessThanOrEqual(STAGE_WIDTH);
        expect(span.right - span.left).toBeCloseTo(MINI_MAX_WIDTH);
        // Altura de uma linha (~24 px) mais a cauda: nunca passa do topo do palco.
        expect(STAGE_HEIGHT - box.bottom - 24, where).toBeGreaterThanOrEqual(0);
        // A cauda (no x do assento) fica dentro da caixa.
        expect(placement.point.x).toBeGreaterThan(span.left);
        expect(placement.point.x).toBeLessThan(span.right);
      }
    }
  });

  it("alinha pela borda perto dos cantos e centra no resto", () => {
    expect(miniBalloonBox({ point: { x: 38, y: 280 }, scale: 1 })).toEqual({
      anchor: 38,
      bottom: 226,
      align: "start",
      edge: 18,
      tail: 20,
    });
    expect(miniBalloonBox({ point: { x: 352, y: 280 }, scale: 1 })).toMatchObject({
      align: "end",
      edge: 372,
      tail: 20,
    });
    expect(miniBalloonBox({ point: { x: 195, y: 89 }, scale: 1 })).toMatchObject({
      align: "center",
      bottom: 417,
    });
  });

  it("um mini-balão por item da cena, no assento certo, em todos os passos", () => {
    for (const name of FIXTURE_NAMES) {
      const m = loadFixture(name);
      const total = buildBeats(m).length;
      for (let i = 0; i < total; i++) {
        const { scene, container, unmount } = renderBeat(m, i);
        const minis = describeMinis(container);
        expect(
          minis.map((mini) => [mini.seat, mini.kind]),
          `${name} passo ${i}`,
        ).toEqual(scene.miniBalloons.map((mini) => [mini.seat, mini.kind]));
        unmount();
      }
    }
  });

  it("cor de acerto/erro só de scene.guessResults, em todos os passos", () => {
    for (const name of FIXTURE_NAMES) {
      const m = loadFixture(name);
      const total = buildBeats(m).length;
      for (let i = 0; i < total; i++) {
        const { scene, container, unmount } = renderBeat(m, i);
        const results = new Map(scene.guessResults.map((entry) => [entry.seat, entry.result]));
        for (const el of container.querySelectorAll<HTMLElement>("[data-mini]")) {
          const seat = el.dataset.seatBalloon as string;
          const expected = results.get(seat) ?? null;
          expect(el.dataset.result ?? null, `${name} passo ${i} ${seat}`).toBe(expected);
          expect(el.classList.contains("mini-balloon--hit")).toBe(expected === "hit");
          expect(el.classList.contains("mini-balloon--miss")).toBe(expected === "miss");
        }
        if (scene.guessResults.length === 0)
          expect(container.querySelectorAll("[data-result]")).toHaveLength(0);
        unmount();
      }
    }
  });

  it("não calcula acerto sozinho: os mesmos palpites sem guessResults ficam sem cor", () => {
    const beats = buildBeats(prototipoMatch);
    const guess = beats.findIndex((beat) => beat.kind === "guess");
    const scene = sceneAt(prototipoMatch, guess);
    // Palpites certos e errados no passo de palpite, antes da revelação: sem cor.
    const plain = renderBeat(prototipoMatch, guess, scene);
    expect(plain.container.querySelectorAll("[data-mini='guess']").length).toBeGreaterThan(0);
    expect(plain.container.querySelectorAll("[data-result]")).toHaveLength(0);
    plain.unmount();
    // A mesma cena com guessResults inventados: a cor segue só o que a cena diz.
    const [first, second] = scene.miniBalloons;
    const forced: Scene = {
      ...scene,
      guessResults: [
        { seat: first?.seat as string, result: "miss" },
        { seat: second?.seat as string, result: "hit" },
      ],
    };
    const view = renderBeat(prototipoMatch, guess, forced);
    const miss = view.container.querySelector(`[data-seat-balloon='${first?.seat}']`);
    const hit = view.container.querySelector(`[data-seat-balloon='${second?.seat}']`);
    expect(miss?.classList.contains("mini-balloon--miss")).toBe(true);
    expect(miss?.querySelector("svg")?.getAttribute("aria-label")).toBe("errou");
    expect(hit?.classList.contains("mini-balloon--hit")).toBe(true);
    expect(hit?.querySelector("svg")?.getAttribute("aria-label")).toBe("acertou");
    expect(view.container.querySelectorAll("[data-result]")).toHaveLength(2);
  });

  it("'pensando' é só visual (o rótulo do assento já diz)", () => {
    const beats = buildBeats(prototipoMatch);
    const { container } = renderBeat(
      prototipoMatch,
      beats.findIndex((beat) => beat.kind === "hint"),
    );
    const thinking = container.querySelectorAll("[data-mini='thinking']");
    expect(thinking.length).toBe(7);
    for (const el of thinking) expect(el.getAttribute("aria-hidden")).toBe("true");
  });
});

describe("faixa", () => {
  it("cartões por passo: dicas anteriores, comentários e pontos", () => {
    for (const name of FIXTURE_NAMES) {
      const m = loadFixture(name);
      const total = buildBeats(m).length;
      for (let i = 0; i < total; i++) {
        const { scene, container, unmount } = renderBeat(m, i);
        const cards = describeCards(container).map((card) => card.card);
        const expected: string[] = [];
        if (scene.previousHints.length > 0) expected.push("hints");
        if (scene.comments.length > 0) expected.push("comments");
        if (scene.kind === "reveal" && scene.guessResults.length > 0) expected.push("points");
        expect(cards, `${name} passo ${i}`).toEqual(expected);
        unmount();
      }
    }
  });

  it("quem errou aparece nos pontos da rodada, só pela cena (as fixtures não têm erro)", () => {
    // Revelação do turno 3 (Claude → Kimi), o mesmo passo 25 do golden.
    const index = 25;
    const scene = sceneAt(prototipoMatch, index);
    // Cena editada: GPT e Gemini erraram (sem pontos), o resto como na fixture.
    const miss = new Set(["gpt", "gemini"]);
    const edited: Scene = {
      ...scene,
      seats: scene.seats.map((seat) => (miss.has(seat.id) ? { ...seat, pointsGained: 0 } : seat)),
      guessResults: scene.guessResults.map((entry) =>
        miss.has(entry.seat) ? { ...entry, result: "miss" as const } : entry,
      ),
    };
    const { container } = renderBeat(prototipoMatch, index, edited);
    expect(describeCards(container)).toEqual([
      {
        card: "points",
        title: "Pontos da rodada",
        items: ["+3 Kimi, GLM e Qwen", "+2 DeepSeek e Mistral", "Erraram: GPT e Gemini"],
      },
    ]);
    const missDots = container.querySelectorAll<HTMLElement>(".faixa-card__dot");
    expect(missDots[2]?.style.background).toBe("var(--orange)");
    expect(container.querySelectorAll("[data-result='miss']")).toHaveLength(2);
  });

  it("MatchPage põe os cartões na faixa, depois da narração e fora da região aria-live", async () => {
    render(<MatchPage id="prototipo" fetchFn={async () => new Response(prototipo)} />);
    await screen.findByRole("list", { name: "Assentos" });
    const guess = buildBeats(prototipoMatch).findIndex((beat) => beat.kind === "guess");
    for (let i = 0; i < guess; i++)
      fireEvent.click(screen.getByRole("button", { name: "Avançar" }));
    const faixa = document.querySelector("[data-slot='faixa']") as HTMLElement;
    const live = faixa.querySelector("[aria-live='polite']") as HTMLElement;
    const cards = faixa.querySelector("[data-part='faixa-cards']") as HTMLElement;
    await waitFor(() => expect(live.textContent).toBe(sceneAt(prototipoMatch, guess).narration));
    expect(cards.querySelector("[data-card='comments']")).not.toBeNull();
    expect(live.contains(cards)).toBe(false);
    expect(live.compareDocumentPosition(cards) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(document.querySelectorAll("[aria-live]")).toHaveLength(1);
  });

  it("junta nomes em pt-BR", () => {
    expect(joinNames(["A"])).toBe("A");
    expect(joinNames(["A", "B"])).toBe("A e B");
    expect(joinNames(["A", "B", "C"])).toBe("A, B e C");
  });
});

// Teste de spoiler do DOM: em todo passo de toda fixture, todo texto dos balões e da faixa vem da
// cena (ou é um rótulo fixo), e nenhum segredo daquele passo aparece.
describe("spoiler no DOM", () => {
  const FIXED_LABELS = [
    /^Dica [123] de 3$/,
    /^Dica [123]:$/,
    /^Resultado da dica [123]$/,
    /^Revelação$/,
    /^O presente$/,
    /^agradece$/,
    /^Dicas anteriores$/,
    /^Comentários$/,
    /^Pontos da rodada$/,
    /^Errou:$/,
    /^Erraram:$/,
  ];

  function allowedTexts(scene: Scene): Set<string> {
    const names = scene.seats.map((seat) => seat.name);
    const allowed = new Set<string>(names);
    const nameOf = (id: string) => scene.seats.find((seat) => seat.id === id)?.name ?? id;
    if (scene.mainBalloon) {
      allowed.add(scene.mainBalloon.text);
      if (scene.mainBalloon.line !== null) allowed.add(scene.mainBalloon.line);
    }
    for (const mini of scene.miniBalloons) allowed.add(mini.text);
    for (const hint of scene.previousHints) allowed.add(hint.text);
    for (const comment of scene.comments) {
      allowed.add(comment.text);
      allowed.add(`${nameOf(comment.by)}:`);
    }
    if (scene.roundResult)
      allowed.add(hitsSentence(scene.roundResult.hits, scene.roundResult.total));
    for (const seat of scene.seats)
      if (seat.pointsGained !== null && seat.pointsGained > 0) allowed.add(`+${seat.pointsGained}`);
    return allowed;
  }

  // Listas de nomes ("A, B e C") dos pontos: cada nome tem de ser de quem pontuou/errou na cena.
  function isNameList(text: string, scene: Scene): boolean {
    const known = new Set([
      ...scene.seats.filter((seat) => (seat.pointsGained ?? 0) > 0).map((seat) => seat.name),
      ...scene.guessResults
        .filter((entry) => entry.result === "miss")
        .map((entry) => scene.seats.find((seat) => seat.id === entry.seat)?.name),
    ]);
    return text.split(/, | e /).every((name) => known.has(name));
  }

  function textNodes(root: Element): string[] {
    const texts: string[] = [];
    const walker = root.ownerDocument.createTreeWalker(root, 4 /* NodeFilter.SHOW_TEXT */);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = node.textContent?.trim() ?? "";
      if (text !== "") texts.push(text);
    }
    return texts;
  }

  // Segredos do passo: textos de eventos futuros e presentes ainda não entregues.
  function secretsAt(match: Match, toSeq: number): string[] {
    const delivered = new Set(
      match.events.flatMap((e) => (e.type === "gift_delivered" && e.seq <= toSeq ? [e.from] : [])),
    );
    const secrets: string[] = [];
    for (const event of match.events) {
      if (event.type === "gift_chosen" && !delivered.has(event.by))
        secrets.push(event.gift.name, event.gift.line);
      if (event.seq <= toSeq) continue;
      if (event.type === "hint_given" || event.type === "thanks_given") secrets.push(event.text);
      if (event.type === "guess_made" && event.quip !== undefined) secrets.push(event.quip);
    }
    return secrets;
  }

  it.each(FIXTURE_NAMES)("%s: só texto da cena, nenhum segredo, em todos os passos", (name) => {
    const m = loadFixture(name);
    const beats = buildBeats(m);
    for (let i = 0; i < beats.length; i++) {
      const beat = beats[i] as (typeof beats)[number];
      const { scene, container, unmount } = renderBeat(m, i);
      const layer = container.querySelector("[data-layer='balloons']") as Element;
      const roots = [layer, ...container.querySelectorAll("[data-part='faixa-cards']")];
      const allowed = allowedTexts(scene);
      const visible = [...allowed].join("\n");
      for (const root of roots)
        for (const text of textNodes(root))
          expect(
            allowed.has(text) ||
              FIXED_LABELS.some((label) => label.test(text)) ||
              isNameList(text, scene),
            `${name} passo ${i}: "${text}"`,
          ).toBe(true);

      const dom = roots.map((root) => root.textContent ?? "").join("\n");
      for (const secret of secretsAt(m, beat.toSeq)) {
        // Um segredo idêntico a algo já visível (ex.: comentário repetido) não é segredo.
        if (secret.length < 8 || visible.includes(secret)) continue;
        expect(dom.includes(secret), `${name} passo ${i}: segredo "${secret}"`).toBe(false);
      }

      // Antes da revelação do turno: sem cor de acerto/erro, sem pontos, sem frase de revelação.
      const revealed = m.events.some(
        (e) => e.type === "friend_revealed" && e.turn === beat.turn && e.seq <= beat.toSeq,
      );
      if (!revealed) {
        expect(container.querySelectorAll("[data-result]")).toHaveLength(0);
        expect(container.querySelector("[data-card='points']")).toBeNull();
        expect(dom.includes("O meu amigo oculto é…")).toBe(false);
      }
      unmount();
    }
  });
});
