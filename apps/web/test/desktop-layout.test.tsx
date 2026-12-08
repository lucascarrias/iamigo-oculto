// @vitest-environment happy-dom
import { type Match, parseMatch } from "@iamigo/engine";
import { act, cleanup, render, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import classica8 from "../../../fixtures/matches/llm-classica-8.json?raw";
import test3 from "../../../fixtures/matches/llm-test-3.json?raw";
import prototipo from "../../../fixtures/matches/prototipo.json?raw";
import { useIsDesktop } from "../src/hooks/useIsDesktop.ts";
import { useStageScale } from "../src/hooks/useStageScale.ts";
import { DESKTOP_QUERY } from "../src/layout/breakpoint.ts";
import { buildBeats } from "../src/scene/beats.ts";
import { type Scene, sceneAt } from "../src/scene/scene.ts";
import {
  BALLOON_LAYOUTS,
  balloonFit,
  DESKTOP_MINI_HEIGHT,
  DESKTOP_MINI_TAIL,
  mainBalloonBox,
  miniBalloonBox,
  miniBalloonSpan,
  miniBalloonWidth,
  type Placement,
  placementOf,
} from "../src/stage/balloons.ts";
import {
  centerPositions,
  DESKTOP_LAYOUT,
  MAX_SEATS,
  MIN_SEATS,
  MOBILE_LAYOUT,
  type Point,
  REFERENCE_SEATS,
  seatPositions,
  seatScale,
} from "../src/stage/geometry.ts";
import { Stage, stageParticipants } from "../src/stage/Stage.tsx";
import {
  DESKTOP_RESERVED_HEIGHT,
  desktopStageScale,
  MIN_STAGE_SCALE,
} from "../src/stage/stageScale.ts";

// M5-08: layout desktop em semicírculo (mesmos componentes, outra geometria a partir de 900 px).

const FIXTURES = { prototipo, "llm-classica-8": classica8, "llm-test-3": test3 } as const;
type FixtureName = keyof typeof FIXTURES;
const FIXTURE_NAMES = Object.keys(FIXTURES) as FixtureName[];
const loadFixture = (name: FixtureName): Match => parseMatch(JSON.parse(FIXTURES[name]));

afterEach(cleanup);

const L = DESKTOP_LAYOUT;
const B = BALLOON_LAYOUTS.desktop;
const counts = Array.from({ length: MAX_SEATS - MIN_SEATS + 1 }, (_, i) => MIN_SEATS + i);

// Modelo da coluna do assento desktop (stage.css): avatar de 72 px com o centro 16 px acima do
// ponto; crachá do nome de 26 px de altura entre y + 26 e y + 52, com até LABEL_WIDTH de largura
// (nome longo como "DeepSeek" em 16 px + marca de revelado). Tudo multiplicado pela escala.
const LABEL_WIDTH = 120;
type Box = { circle: { x: number; y: number; r: number }; rect: Rect };
type Rect = { left: number; right: number; top: number; bottom: number };

function seatBox(point: Point, scale: number): Box {
  return {
    circle: { x: point.x, y: point.y - L.avatarOffset * scale, r: (L.avatarSize / 2) * scale },
    rect: {
      left: point.x - (LABEL_WIDTH / 2) * scale,
      right: point.x + (LABEL_WIDTH / 2) * scale,
      top: point.y + 26 * scale,
      bottom: point.y + L.seatHalfHeight * scale,
    },
  };
}

const rectsOverlap = (a: Rect, b: Rect) =>
  a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

function circleRectOverlap(c: Box["circle"], r: Rect): boolean {
  const x = Math.min(Math.max(c.x, r.left), r.right);
  const y = Math.min(Math.max(c.y, r.top), r.bottom);
  return Math.hypot(c.x - x, c.y - y) < c.r;
}

function boxesOverlap(a: Box, b: Box): boolean {
  return (
    Math.hypot(a.circle.x - b.circle.x, a.circle.y - b.circle.y) < a.circle.r + b.circle.r ||
    rectsOverlap(a.rect, b.rect) ||
    circleRectOverlap(a.circle, b.rect) ||
    circleRectOverlap(b.circle, a.rect)
  );
}

describe("geometria desktop", () => {
  it("o mobile não muda: mesmas posições com e sem o layout explícito", () => {
    for (const n of counts) {
      expect(seatPositions(n, MOBILE_LAYOUT)).toEqual(seatPositions(n));
      expect(seatScale(n, MOBILE_LAYOUT)).toBe(1);
    }
    expect(seatPositions(8)).toEqual(REFERENCE_SEATS);
    expect(centerPositions(2, MOBILE_LAYOUT)).toEqual(centerPositions(2));
  });

  it("8 assentos: exatamente as posições do protótipo (POS) e a frente (CENTER)", () => {
    expect([L.width, L.height, L.avatarSize, L.centerScale]).toEqual([1200, 720, 72, 1.18]);
    expect(seatPositions(8, L)).toEqual(
      [
        [100, 560],
        [188, 425],
        [332, 330],
        [505, 282],
        [695, 282],
        [868, 330],
        [1012, 425],
        [1100, 560],
      ].map(([x, y]) => ({ x, y })),
    );
    expect(centerPositions(1, L)).toEqual([{ x: 600, y: 590 }]);
    expect(centerPositions(2, L)).toEqual([
      { x: 500, y: 590 },
      { x: 700, y: 590 },
    ]);
    expect(seatScale(8, L)).toBe(1);
  });

  it.each(counts)(
    "%i assentos: cantos de baixo nas pontas e simétrico em relação a x = 600",
    (n) => {
      const seats = seatPositions(n, L);
      expect(seats).toHaveLength(n);
      expect(seats[0]).toEqual({ x: 100, y: 560 });
      expect(seats[n - 1]).toEqual({ x: 1100, y: 560 });
      for (let i = 0; i < n; i++) {
        const a = seats[i] as Point;
        const b = seats[n - 1 - i] as Point;
        expect(a.x + b.x).toBeCloseTo(1200, 6);
        expect(a.y).toBe(b.y);
      }
      if (n % 2 === 1) expect(seats[(n - 1) / 2]).toEqual({ x: 600, y: 282 });
    },
  );

  it.each(counts)("%i assentos: igualmente espaçados pelo caminho", (n) => {
    if (n === 8) return;
    const seats = seatPositions(n, L);
    // Pontos consecutivos no mesmo segmento do caminho ficam à mesma distância (passo L/(n−1)).
    const gaps = seats
      .slice(1)
      .map((p, i) => Math.hypot(p.x - (seats[i] as Point).x, p.y - (seats[i] as Point).y));
    const longest = Math.max(...gaps);
    for (const gap of gaps) expect(gap).toBeLessThanOrEqual(longest + 0.02);
  });

  it.each(counts)("%i assentos: avatar e nome sem sobreposição, nem com a frente", (n) => {
    const scale = seatScale(n, L);
    const seats = seatPositions(n, L).map((p) => seatBox(p, scale));
    for (let i = 0; i < n; i++)
      for (let j = i + 1; j < n; j++)
        expect(boxesOverlap(seats[i] as Box, seats[j] as Box), `${i} x ${j}`).toBe(false);
    const front = [
      seatBox(L.centerAlone, L.centerScale),
      seatBox(L.centerPair[0], L.centerScale),
      seatBox(L.centerPair[1], 1),
    ];
    for (const seat of seats)
      for (const spot of front) expect(boxesOverlap(seat, spot)).toBe(false);
  });

  it.each(counts)("%i assentos: tudo dentro do palco, com margem", (n) => {
    const scale = seatScale(n, L);
    for (const point of seatPositions(n, L)) {
      const { circle, rect } = seatBox(point, scale);
      expect(Math.min(circle.x - circle.r, rect.left)).toBeGreaterThanOrEqual(16);
      expect(Math.max(circle.x + circle.r, rect.right)).toBeLessThanOrEqual(L.width - 16);
      expect(circle.y - circle.r).toBeGreaterThanOrEqual(16);
      expect(rect.bottom).toBeLessThanOrEqual(L.height - 16);
    }
  });

  it("só encolhe com 11 e 12 assentos", () => {
    expect(counts.map((n) => seatScale(n, L))).toEqual([1, 1, 1, 1, 1, 1, 1, 1, 0.93, 0.85]);
  });

  it("rejeita números de assentos fora da faixa", () => {
    expect(() => seatPositions(13, L)).toThrow(RangeError);
    expect(() => seatScale(2, L)).toThrow(RangeError);
  });
});

// Estimativa conservadora da altura do balão desktop (a mesma conta do teste do mobile, com as
// medidas de stage.css: padding 12/18, cabeçalho 16 px, linha de baixo 16 px).
function estimatedHeight(balloon: NonNullable<Scene["mainBalloon"]>): number {
  const { fontSize, width } = balloonFit(balloon, L);
  const inner = width - 2 * 18 - 2 * 2;
  const lines = (text: string, size: number) =>
    Math.ceil((Array.from(text).length * size * 0.56) / inner);
  const head = 16 * 1.2 + 4;
  const body = lines(balloon.text, fontSize) * fontSize * 1.32;
  const line = balloon.line ? 10 + 12 + lines(balloon.line, 16) * 16 * 1.35 : 0;
  return 2 * 12 + 2 * 2 + head + body + line;
}

describe("balões no desktop", () => {
  it("largura 1,6× e fonte 1,2× as do mobile; o mobile não muda", () => {
    const balloon = { speaker: "x", kind: "hint" as const, text: "a".repeat(50), line: null };
    expect(balloonFit(balloon)).toEqual({ fit: "normal", fontSize: 17, width: 270 });
    expect(balloonFit(balloon, L)).toEqual({ fit: "normal", fontSize: 20, width: 432 });
    const tiny = { ...balloon, text: "a".repeat(300) };
    expect(balloonFit(tiny, L)).toEqual({ fit: "tiny", fontSize: 16, width: 432 });
    expect(mainBalloonBox({ x: 195, y: 420 }, 270)).toEqual(
      mainBalloonBox({ x: 195, y: 420 }, 270, MOBILE_LAYOUT),
    );
    expect(mainBalloonBox(L.centerAlone, 432, L)).toEqual({
      left: 384,
      width: 432,
      bottom: 250,
      tail: 216,
    });
  });

  it("até 300 caracteres a estimativa cabe no teto, em todos os tipos", () => {
    const text = "Palavra ".repeat(40).slice(0, 300);
    for (const kind of ["hint", "announce", "gift", "thanks"] as const)
      expect(estimatedHeight({ speaker: "x", kind, text, line: null }), kind).toBeLessThanOrEqual(
        B.maxHeight,
      );
  });

  it("base acima do avatar e do chapéu do apresentador; topo abaixo dos mini-balões de cima", () => {
    const { y } = L.centerAlone;
    const avatarTop = y - L.seatHalfHeight * L.centerScale;
    const hatTop = avatarTop - 30 * L.centerScale;
    // Base do balão + cauda de 9 px acima do chapéu.
    expect(L.height - B.bottom + 9).toBeLessThan(hatTop);
    // O topo (com o teto, y = 250) pode cobrir a parte de baixo dos assentos da fileira de cima
    // (avatares de y = 230 a 302, crachás até 334) num texto muito longo, como no protótipo. Mas
    // nunca chega aos mini-balões dessa fileira, cuja base fica em y = 282 − 52 − 10 = 220.
    const top = L.height - B.bottom - B.maxHeight;
    const topRow = { point: { x: 505, y: 282 }, scale: 1 };
    const miniBase = L.height - miniBalloonBox(topRow, L).bottom;
    expect(miniBase).toBe(220);
    expect(top).toBeGreaterThan(miniBase + DESKTOP_MINI_TAIL);
  });

  it.each(FIXTURE_NAMES)(
    "%s: Stage desktop renderiza todos os passos, balões dentro do palco",
    (name) => {
      const match = loadFixture(name);
      const total = buildBeats(match).length;
      for (let i = 0; i < total; i++) {
        const scene = sceneAt(match, i);
        const { container, unmount } = render(
          <Stage
            scene={scene}
            participants={stageParticipants(match.participants)}
            layout="desktop"
          />,
        );
        const stage = container.querySelector(".stage") as HTMLElement;
        expect(stage.classList.contains("stage--desktop")).toBe(true);
        expect(stage.dataset.layout).toBe("desktop");
        expect(container.querySelectorAll("[data-seat]")).toHaveLength(scene.seats.length);
        const el = container.querySelector<HTMLElement>("[data-balloon]");
        if (scene.mainBalloon === null) expect(el).toBeNull();
        else {
          expect(el, `passo ${i}`).not.toBeNull();
          const left = Number.parseFloat(el?.style.left ?? "");
          const width = Number.parseFloat(el?.style.width ?? "");
          const tail = Number.parseFloat(el?.style.getPropertyValue("--tail") ?? "");
          expect(left).toBeGreaterThanOrEqual(B.margin);
          expect(left + width).toBeLessThanOrEqual(L.width - B.margin);
          expect(el?.style.bottom).toBe(`${B.bottom}px`);
          expect(estimatedHeight(scene.mainBalloon), `passo ${i}`).toBeLessThanOrEqual(B.maxHeight);
          const speaker = placementOf(scene, scene.mainBalloon.speaker, L);
          expect(left + tail).toBe(speaker?.point.x);
          // Quem fala está embaixo do balão, fora dele (a base fica acima da cabeça).
          const top = (speaker?.point.y ?? 0) - L.seatHalfHeight * (speaker?.scale ?? 1);
          expect(L.height - B.bottom).toBeLessThan(top);
        }
        for (const mini of container.querySelectorAll<HTMLElement>("[data-mini]")) {
          const bottom = Number.parseFloat(mini.style.bottom);
          expect(L.height - bottom - 40).toBeGreaterThanOrEqual(0);
        }
        unmount();
      }
    },
  );

  it("mini-balões dentro do palco para 3..12 assentos, no assento e na frente", () => {
    for (const count of counts) {
      const scale = seatScale(count, L);
      const placements = [
        ...seatPositions(count, L).map((point) => ({ point, scale })),
        ...centerPositions(2, L).map((point, i) => ({ point, scale: i === 0 ? L.centerScale : 1 })),
        ...centerPositions(1, L).map((point) => ({ point, scale: L.centerScale })),
      ];
      for (const placement of placements) {
        const box = miniBalloonBox(placement, L);
        const width = miniBalloonWidth(placement, L);
        const span = miniBalloonSpan(box, L, width);
        const where = `${count} assentos, (${placement.point.x}, ${placement.point.y})`;
        expect(span.left, where).toBeGreaterThanOrEqual(0);
        expect(span.right, where).toBeLessThanOrEqual(L.width);
        expect(span.right - span.left).toBeCloseTo(width);
        expect(width).toBeLessThanOrEqual(B.miniMaxWidth);
        // Uma linha de 16 px (~33 px) mais a cauda: nunca passa do topo do palco.
        expect(L.height - box.bottom - 40, where).toBeGreaterThanOrEqual(0);
        expect(placement.point.x).toBeGreaterThan(span.left);
        expect(placement.point.x).toBeLessThan(span.right);
      }
    }
  });

  // Todos os assentos com mini-balão ao mesmo tempo (passos de dica e palpite): nenhum mini-balão
  // (largura máxima, uma linha e a cauda) cruza o mini-balão de outro assento nem a coluna
  // (avatar e crachá) de outro assento.
  it.each(counts)("%i assentos: mini-balões sem cruzar vizinhos nem colunas vizinhas", (n) => {
    const scale = seatScale(n, L);
    const placements: Placement[] = seatPositions(n, L).map((point) => ({ point, scale }));
    const minis = placements.map((placement) => {
      const others = placements.filter((other) => other !== placement);
      const box = miniBalloonBox(placement, L, others);
      const span = miniBalloonSpan(box, L, miniBalloonWidth(placement, L));
      const base = L.height - box.bottom;
      return { ...span, top: base - DESKTOP_MINI_HEIGHT, bottom: base + DESKTOP_MINI_TAIL };
    });
    const seats = placements.map(({ point }) => seatBox(point, scale));
    for (let i = 0; i < n; i++) {
      const mini = minis[i] as Rect;
      expect(mini.top, `${i}`).toBeGreaterThanOrEqual(0);
      for (let j = 0; j < n; j++) {
        if (j === i) continue;
        const seat = seats[j] as Box;
        expect(rectsOverlap(mini, seat.rect), `mini ${i} x crachá ${j}`).toBe(false);
        expect(circleRectOverlap(seat.circle, mini), `mini ${i} x avatar ${j}`).toBe(false);
        expect(rectsOverlap(mini, minis[j] as Rect), `mini ${i} x mini ${j}`).toBe(false);
      }
    }
  });

  it("mini-balões abrem para fora do semicírculo; com 12 assentos encolhem com o assento", () => {
    const left = miniBalloonBox({ point: { x: 332, y: 330 }, scale: 1 }, L);
    expect(left).toMatchObject({ align: "end", edge: 360, tail: 28 });
    const right = miniBalloonBox({ point: { x: 868, y: 330 }, scale: 1 }, L);
    expect(right).toMatchObject({ align: "start", edge: 840, tail: 28 });
    expect(miniBalloonBox({ point: { x: 600, y: 590 }, scale: 1.18 }, L).align).toBe("center");
    // Canto: encosta na margem de 8 px.
    expect(miniBalloonBox({ point: { x: 100, y: 560 }, scale: 1 }, L)).toMatchObject({
      edge: 128,
      tail: 28,
    });
    expect(miniBalloonWidth({ point: { x: 0, y: 0 }, scale: 1 }, L)).toBe(120);
    expect(miniBalloonWidth({ point: { x: 0, y: 0 }, scale: 0.85 }, L)).toBe(102);
    // Mobile: largura fixa, mesma regra de antes.
    expect(miniBalloonWidth({ point: { x: 0, y: 0 }, scale: 0.85 })).toBe(96);
  });

  it("12 assentos: o mini-balão do canto sobe acima do crachá do vizinho", () => {
    const scale = seatScale(12, L);
    const placements = seatPositions(12, L).map((point) => ({ point, scale }));
    const [corner, ...others] = placements as [Placement, ...Placement[]];
    const alone = miniBalloonBox(corner, L);
    const lifted = miniBalloonBox(corner, L, others);
    expect(lifted.bottom).toBeGreaterThan(alone.bottom);
  });
});

describe("escala do palco desktop", () => {
  it("cabe na largura e deixa o começo do placar visível na altura", () => {
    // 1280 x 800: limitado pela altura (800 − 262) / 720.
    expect(desktopStageScale(1280, 800)).toBe(0.747);
    // 1024 x 768: (768 − 262) / 720 = 0,702.
    expect(desktopStageScale(1024, 768)).toBe(0.702);
    // Janela alta: limitado pela largura (900 − 52) / 1200 = 0,706.
    expect(desktopStageScale(900, 1200)).toBe(0.706);
    // Tela grande: tamanho natural, nunca maior que 1.
    expect(desktopStageScale(1920, 1200)).toBe(1);
    // Janela baixa: não reduz abaixo do mínimo (a página rola).
    expect(desktopStageScale(1280, 600)).toBe(MIN_STAGE_SCALE);
  });

  it("palco + reserva cabem na altura de 800 px", () => {
    const scale = desktopStageScale(1280, 800);
    expect(720 * scale + DESKTOP_RESERVED_HEIGHT).toBeLessThanOrEqual(800);
  });

  it("useStageScale: 1 fora do desktop; no desktop acompanha o resize", () => {
    const size = { width: 1280, height: 800 };
    const restore = fakeViewport(size);
    try {
      const { result: mobile } = renderHook(() => useStageScale(false));
      expect(mobile.current).toBe(1);
      const { result, unmount } = renderHook(() => useStageScale(true));
      expect(result.current).toBe(0.747);
      size.width = 1920;
      size.height = 1200;
      act(() => {
        window.dispatchEvent(new Event("resize"));
      });
      expect(result.current).toBe(1);
      size.width = 1024;
      size.height = 768;
      act(() => {
        window.dispatchEvent(new Event("resize"));
      });
      expect(result.current).toBe(0.702);
      unmount();
    } finally {
      restore();
    }
  });
});

// Janela falsa para os hooks de escala: largura (clientWidth e innerWidth) e altura do teste.
function fakeViewport(size: { width: number; height: number }): () => void {
  const restore = (
    [
      [window, "innerWidth", () => size.width],
      [window, "innerHeight", () => size.height],
      [document.documentElement, "clientWidth", () => size.width],
    ] as const
  ).map(([owner, name, get]) => {
    const previous = Object.getOwnPropertyDescriptor(owner, name);
    Object.defineProperty(owner, name, { configurable: true, get });
    return () => {
      if (previous) Object.defineProperty(owner, name, previous);
      else delete (owner as unknown as Record<string, unknown>)[name];
    };
  });
  return () => {
    for (const undo of restore) undo();
  };
}

describe("troca de layout sem animação", () => {
  const match = loadFixture("prototipo");
  const participants = stageParticipants(match.participants);
  const beats = buildBeats(match);
  // Um passo seguido de outro em que alguém vai à frente (os assentos andam).
  const index = beats.findIndex(
    (_, i) =>
      i + 1 < beats.length &&
      sceneAt(match, i).center.join() !== sceneAt(match, i + 1).center.join(),
  );
  const stageOf = (container: HTMLElement) => container.querySelector(".stage") as HTMLElement;
  const balloonsOf = (container: HTMLElement) =>
    container.querySelector("[data-layer='balloons']") as HTMLElement;

  it("o passo em que o layout muda salta (palco parado, balões sem espera); o seguinte anima", () => {
    expect(index).toBeGreaterThanOrEqual(0);
    const at = (i: number, layout: "mobile" | "desktop") => (
      <Stage scene={sceneAt(match, i)} participants={participants} layout={layout} />
    );
    const { container, rerender } = render(at(index, "mobile"));
    expect(stageOf(container).classList.contains("stage--still")).toBe(false);

    // Cruza 900 px: mesma cena, outra geometria, sem transição.
    rerender(at(index, "desktop"));
    expect(stageOf(container).classList.contains("stage--desktop")).toBe(true);
    expect(stageOf(container).classList.contains("stage--still")).toBe(true);
    expect(balloonsOf(container).dataset.afterMove).toBeUndefined();
    // Redesenho do mesmo passo (ex.: a escala muda no resize): continua parado.
    rerender(at(index, "desktop"));
    expect(stageOf(container).classList.contains("stage--still")).toBe(true);

    // Próximo passo: volta a animar, e os balões esperam os assentos andarem.
    rerender(at(index + 1, "desktop"));
    expect(stageOf(container).classList.contains("stage--still")).toBe(false);
    expect(balloonsOf(container).dataset.afterMove).toBe("true");

    // E na volta para o mobile, de novo sem animação.
    rerender(at(index + 1, "mobile"));
    expect(stageOf(container).classList.contains("stage--still")).toBe(true);
    expect(stageOf(container).classList.contains("stage--desktop")).toBe(false);
  });

  it("sem troca de layout nada muda: passo seguinte anima desde a primeira renderização", () => {
    const { container, rerender } = render(
      <Stage scene={sceneAt(match, index)} participants={participants} layout="desktop" />,
    );
    expect(stageOf(container).classList.contains("stage--still")).toBe(false);
    rerender(
      <Stage scene={sceneAt(match, index + 1)} participants={participants} layout="desktop" />,
    );
    expect(stageOf(container).classList.contains("stage--still")).toBe(false);
    expect(balloonsOf(container).dataset.afterMove).toBe("true");
  });
});

// Cada renderização do Probe registra [desktop, escala].
const scaleRenders: [boolean, number][] = [];
function Probe({ desktop }: { desktop: boolean }) {
  const scale = useStageScale(desktop);
  scaleRenders.push([desktop, scale]);
  return null;
}

describe("escala na primeira pintura do desktop", () => {
  it("quando desktop vira true, a mesma renderização já tem a escala certa", () => {
    const restore = fakeViewport({ width: 1280, height: 800 });
    try {
      const seen = scaleRenders;
      seen.length = 0;
      const { rerender } = render(<Probe desktop={false} />);
      rerender(<Probe desktop={true} />);
      const first = seen.find(([desktop]) => desktop);
      expect(first).toEqual([true, 0.747]);
      // Nenhuma renderização desktop com a escala de mobile (1).
      expect(seen.filter(([desktop, scale]) => desktop && scale !== 0.747)).toEqual([]);
      rerender(<Probe desktop={false} />);
      expect(seen.at(-1)).toEqual([false, 1]);
    } finally {
      restore();
    }
  });
});

describe("useIsDesktop", () => {
  const original = window.matchMedia;
  afterEach(() => {
    window.matchMedia = original;
  });

  function fakeMedia(matches: boolean) {
    const listeners = new Set<() => void>();
    const queries: string[] = [];
    const media = {
      matches,
      addEventListener: (_: string, fn: () => void) => listeners.add(fn),
      removeEventListener: (_: string, fn: () => void) => listeners.delete(fn),
    };
    window.matchMedia = ((q: string) => {
      queries.push(q);
      return media;
    }) as unknown as typeof window.matchMedia;
    return { media, listeners, queries };
  }

  it.each([true, false])("valor inicial já na primeira renderização (%s)", (matches) => {
    const { queries } = fakeMedia(matches);
    const seen: boolean[] = [];
    renderHook(() => {
      const value = useIsDesktop();
      seen.push(value);
      return value;
    });
    expect(seen[0]).toBe(matches);
    expect(new Set(seen)).toEqual(new Set([matches]));
    expect(new Set(queries)).toEqual(new Set([DESKTOP_QUERY]));
  });

  it("acompanha o evento change e remove o ouvinte ao desmontar", () => {
    const { media, listeners } = fakeMedia(false);
    const { result, unmount } = renderHook(() => useIsDesktop());
    expect(result.current).toBe(false);
    expect(listeners.size).toBe(1);
    media.matches = true;
    act(() => {
      for (const fn of listeners) fn();
    });
    expect(result.current).toBe(true);
    media.matches = false;
    act(() => {
      for (const fn of listeners) fn();
    });
    expect(result.current).toBe(false);
    unmount();
    expect(listeners.size).toBe(0);
  });

  it("sem matchMedia: mobile", () => {
    // biome-ignore lint/suspicious/noExplicitAny: simula ambiente sem matchMedia
    (window as any).matchMedia = undefined;
    const { result } = renderHook(() => useIsDesktop());
    expect(result.current).toBe(false);
  });
});
