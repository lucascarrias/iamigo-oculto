import type { ParticipantId } from "@iamigo/engine";
import type { MainBalloon, Scene } from "../scene/scene.ts";
import {
  centerPositions,
  MOBILE_LAYOUT,
  type Point,
  type StageLayout,
  type StageLayoutName,
  seatPositions,
  seatScale,
} from "./geometry.ts";

// Geometria e tipografia dos balões (docs/design/README.md, "Balão principal" e "Mini-balões").
// Funções puras: as mesmas entradas dão sempre as mesmas caixas.

// Balão principal: base a 112 px do pé do palco, 20 px de margem nas laterais (telas mobile).
export const BALLOON_BOTTOM = 112;
export const BALLOON_MARGIN = 20;
// Altura máxima do balão principal: o topo nunca passa de y = 470 − 112 − 220 = 138, abaixo da
// fileira de cima dos assentos (y = 89). Rede de segurança: o texto rola dentro do balão se uma
// fonte mais larga que a prevista ainda passar disso (ver `balloonFit`).
export const BALLOON_MAX_HEIGHT = 220;
// A cauda fica a pelo menos esta distância das bordas do balão (não encosta no canto arredondado).
export const TAIL_INSET = 22;

// Espaço entre o topo da coluna do assento e a base do mini-balão (tela mobile: 6 px).
export const MINI_GAP = 6;
// Largura máxima do mini-balão (o texto é cortado com reticências além disso) e margem do palco.
export const MINI_MAX_WIDTH = 96;
export const MINI_EDGE = 4;
// Perto das bordas, o mini-balão se alinha pelo lado e a cauda fica a 20 px dessa borda.
const MINI_SIDE_TAIL = 20;

// Medidas dos balões por layout. O mobile usa as constantes acima; o desktop segue o protótipo
// (balão grande de ~350 px, mini-balão de palpite de ~156 px) no palco de 1200 x 720.
export type BalloonLayout = {
  // Base do balão principal acima do pé do palco e margem lateral.
  bottom: number;
  margin: number;
  maxHeight: number;
  // Largura e fonte do balão principal em relação às do mobile (1 no mobile).
  widthScale: number;
  fontScale: number;
  // Mini-balão: espaço até o topo da coluna do assento, largura máxima, margem do palco e
  // distância da cauda à borda quando alinhado pelo lado.
  miniGap: number;
  miniMaxWidth: number;
  miniEdge: number;
  miniSideTail: number;
};

export const BALLOON_LAYOUTS: Record<StageLayoutName, BalloonLayout> = {
  mobile: {
    bottom: BALLOON_BOTTOM,
    margin: BALLOON_MARGIN,
    maxHeight: BALLOON_MAX_HEIGHT,
    widthScale: 1,
    fontScale: 1,
    miniGap: MINI_GAP,
    miniMaxWidth: MINI_MAX_WIDTH,
    miniEdge: MINI_EDGE,
    miniSideTail: MINI_SIDE_TAIL,
  },
  // Base a 250 px do pé (y = 470): acima do chapéu do apresentador (y ≈ 493) com a cauda de 9 px.
  // Teto de 220 px: o topo nunca passa de y = 250, abaixo da fileira de cima (avatares em y ≥ 230).
  // Largura 1,6× a do mobile (até 432 px) e fonte 1,2× (de 16 a 26 px): com o palco reduzido
  // até 0,7 para caber na tela (useStageScale), o menor texto ainda fica com 11,2 px.
  desktop: {
    bottom: 250,
    margin: 24,
    maxHeight: BALLOON_MAX_HEIGHT,
    widthScale: 1.6,
    fontScale: 1.2,
    miniGap: 10,
    miniMaxWidth: 150,
    miniEdge: 8,
    miniSideTail: 28,
  },
};

export function balloonLayout(layout: StageLayout): BalloonLayout {
  return BALLOON_LAYOUTS[layout.name];
}

export type Placement = { point: Point; scale: number };

// Onde está o participante no palco neste passo: na frente (scene.center) ou no próprio assento.
// É a mesma regra do componente Stage.
export function placementOf(
  scene: Scene,
  id: ParticipantId,
  layout: StageLayout = MOBILE_LAYOUT,
): Placement | null {
  const centerIndex = scene.center.indexOf(id);
  if (centerIndex >= 0) {
    const point = centerPositions(scene.center.length, layout)[centerIndex];
    return point ? { point, scale: centerIndex === 0 ? layout.centerScale : 1 } : null;
  }
  const index = scene.seats.findIndex((seat) => seat.id === id);
  const point = index >= 0 ? seatPositions(scene.seats.length, layout)[index] : undefined;
  return point ? { point, scale: seatScale(scene.seats.length, layout) } : null;
}

// Tipografia do balão principal conforme o tamanho do texto.
//
// Política para textos longos (até ~300 caracteres, ex.: agradecimentos de 227 em
// llm-classica-8): nada é cortado. O tamanho da fonte desce em degraus pelo número de
// caracteres (texto + linha de baixo) e o balão usa a largura máxima (270 px); a altura tem teto
// (BALLOON_MAX_HEIGHT) e, só se a fonte real for mais larga que a prevista, o texto rola dentro
// do balão. O texto inteiro está sempre no DOM (leitores de tela leem tudo).
export type BalloonFit = "normal" | "compact" | "small" | "tiny";

// Tamanho base por tipo (telas mobile 1 a 5) e largura dentro de 240–270 px.
const BASE_FONT: Record<MainBalloon["kind"], number> = {
  hint: 17,
  announce: 22,
  gift: 19,
  thanks: 16,
};
const BASE_WIDTH: Record<MainBalloon["kind"], number> = {
  hint: 270,
  announce: 250,
  gift: 260,
  thanks: 270,
};
export const BALLOON_MAX_WIDTH = 270;

// Degraus: até 110 caracteres, o tamanho do design; depois 15, 14 e 13 px.
const FIT_STEPS: readonly { fit: BalloonFit; upTo: number; font: number | null }[] = [
  { fit: "normal", upTo: 110, font: null },
  { fit: "compact", upTo: 160, font: 15 },
  { fit: "small", upTo: 220, font: 14 },
  { fit: "tiny", upTo: Number.POSITIVE_INFINITY, font: 13 },
];

export function balloonLength(balloon: MainBalloon): number {
  return Array.from(balloon.text).length + (balloon.line ? Array.from(balloon.line).length : 0);
}

// No desktop, largura e fonte são as do mobile vezes `widthScale` e `fontScale` (arredondadas).
export function balloonFit(
  balloon: MainBalloon,
  layout: StageLayout = MOBILE_LAYOUT,
): {
  fit: BalloonFit;
  fontSize: number;
  width: number;
} {
  const { widthScale, fontScale } = balloonLayout(layout);
  const length = balloonLength(balloon);
  const step = FIT_STEPS.find((candidate) => length <= candidate.upTo) ?? FIT_STEPS[3];
  const base = BASE_FONT[balloon.kind];
  const font = (size: number) => Math.round(size * fontScale);
  const width = (size: number) => Math.round(size * widthScale);
  if (!step || step.font === null)
    return { fit: "normal", fontSize: font(base), width: width(BASE_WIDTH[balloon.kind]) };
  return {
    fit: step.fit,
    fontSize: font(Math.min(base, step.font)),
    width: width(BALLOON_MAX_WIDTH),
  };
}

// Caixa do balão principal: centrado em quem fala, preso às margens do palco; a cauda aponta
// para quem fala (posição horizontal da cauda relativa à borda esquerda do balão).
export function mainBalloonBox(
  speaker: Point,
  width: number,
  layout: StageLayout = MOBILE_LAYOUT,
): { left: number; width: number; bottom: number; tail: number } {
  const { margin, bottom } = balloonLayout(layout);
  const left = Math.min(Math.max(speaker.x - width / 2, margin), layout.width - margin - width);
  const tail = Math.min(Math.max(speaker.x - left, TAIL_INSET), width - TAIL_INSET);
  return { left, width, bottom, tail };
}

// Caixa do mini-balão sobre um assento. `anchor` é o x da ponta da cauda; `bottom` é a distância
// da base do balão ao pé do palco. Alinhamento:
// - "center": centrado na cauda (cabe inteiro, porque fica a mais de MINI_MAX_WIDTH/2 das bordas);
// - "start": perto da borda esquerda, a borda esquerda do balão fica em `edge`;
// - "end": perto da borda direita, a borda direita do balão fica em `edge`.
// `tail` é a distância da cauda à borda alinhada (só em start/end).
export type MiniBox = {
  anchor: number;
  bottom: number;
  align: "center" | "start" | "end";
  edge: number;
  tail: number;
};

export function miniBalloonBox(
  { point, scale }: Placement,
  layout: StageLayout = MOBILE_LAYOUT,
): MiniBox {
  const { miniGap, miniMaxWidth, miniEdge, miniSideTail } = balloonLayout(layout);
  const base = point.y - layout.seatHalfHeight * scale - miniGap;
  const bottom = Math.round((layout.height - base) * 100) / 100;
  const half = miniMaxWidth / 2;
  if (point.x - half < miniEdge) {
    const edge = Math.max(miniEdge, point.x - miniSideTail);
    return { anchor: point.x, bottom, align: "start", edge, tail: point.x - edge };
  }
  if (point.x + half > layout.width - miniEdge) {
    const edge = Math.min(layout.width - miniEdge, point.x + miniSideTail);
    return { anchor: point.x, bottom, align: "end", edge, tail: edge - point.x };
  }
  return { anchor: point.x, bottom, align: "center", edge: point.x, tail: 0 };
}

// Extensão horizontal máxima que o mini-balão pode ocupar (com a largura máxima).
export function miniBalloonSpan(
  box: MiniBox,
  layout: StageLayout = MOBILE_LAYOUT,
): { left: number; right: number } {
  const max = balloonLayout(layout).miniMaxWidth;
  if (box.align === "start") return { left: box.edge, right: box.edge + max };
  if (box.align === "end") return { left: box.edge - max, right: box.edge };
  return { left: box.anchor - max / 2, right: box.anchor + max / 2 };
}
