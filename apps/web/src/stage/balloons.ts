import type { ParticipantId } from "@iamigo/engine";
import type { MainBalloon, Scene } from "../scene/scene.ts";
import {
  CENTER_SCALE,
  centerPositions,
  type Point,
  STAGE_HEIGHT,
  STAGE_WIDTH,
  seatPositions,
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

// Meia altura da coluna do assento (avatar 44 + espaço 3 + nome ~13), centrada no ponto do assento.
const SEAT_HALF_HEIGHT = 30;
// Espaço entre o topo da coluna do assento e a base do mini-balão (tela mobile: 6 px).
export const MINI_GAP = 6;
// Largura máxima do mini-balão (o texto é cortado com reticências além disso) e margem do palco.
export const MINI_MAX_WIDTH = 96;
export const MINI_EDGE = 4;
// Perto das bordas, o mini-balão se alinha pelo lado e a cauda fica a 20 px dessa borda.
const MINI_SIDE_TAIL = 20;

export type Placement = { point: Point; scale: number };

// Onde está o participante no palco neste passo: na frente (scene.center) ou no próprio assento.
// É a mesma regra do componente Stage.
export function placementOf(scene: Scene, id: ParticipantId): Placement | null {
  const centerIndex = scene.center.indexOf(id);
  if (centerIndex >= 0) {
    const point = centerPositions(scene.center.length)[centerIndex];
    return point ? { point, scale: centerIndex === 0 ? CENTER_SCALE : 1 } : null;
  }
  const index = scene.seats.findIndex((seat) => seat.id === id);
  const point = index >= 0 ? seatPositions(scene.seats.length)[index] : undefined;
  return point ? { point, scale: 1 } : null;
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

export function balloonFit(balloon: MainBalloon): {
  fit: BalloonFit;
  fontSize: number;
  width: number;
} {
  const length = balloonLength(balloon);
  const step = FIT_STEPS.find((candidate) => length <= candidate.upTo) ?? FIT_STEPS[3];
  const base = BASE_FONT[balloon.kind];
  if (!step || step.font === null)
    return { fit: "normal", fontSize: base, width: BASE_WIDTH[balloon.kind] };
  return { fit: step.fit, fontSize: Math.min(base, step.font), width: BALLOON_MAX_WIDTH };
}

// Caixa do balão principal: centrado em quem fala, preso às margens do palco; a cauda aponta
// para quem fala (posição horizontal da cauda relativa à borda esquerda do balão).
export function mainBalloonBox(
  speaker: Point,
  width: number,
): { left: number; width: number; bottom: number; tail: number } {
  const left = Math.min(
    Math.max(speaker.x - width / 2, BALLOON_MARGIN),
    STAGE_WIDTH - BALLOON_MARGIN - width,
  );
  const tail = Math.min(Math.max(speaker.x - left, TAIL_INSET), width - TAIL_INSET);
  return { left, width, bottom: BALLOON_BOTTOM, tail };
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

export function miniBalloonBox({ point, scale }: Placement): MiniBox {
  const base = point.y - SEAT_HALF_HEIGHT * scale - MINI_GAP;
  const bottom = Math.round((STAGE_HEIGHT - base) * 100) / 100;
  const half = MINI_MAX_WIDTH / 2;
  if (point.x - half < MINI_EDGE) {
    const edge = Math.max(MINI_EDGE, point.x - MINI_SIDE_TAIL);
    return { anchor: point.x, bottom, align: "start", edge, tail: point.x - edge };
  }
  if (point.x + half > STAGE_WIDTH - MINI_EDGE) {
    const edge = Math.min(STAGE_WIDTH - MINI_EDGE, point.x + MINI_SIDE_TAIL);
    return { anchor: point.x, bottom, align: "end", edge, tail: edge - point.x };
  }
  return { anchor: point.x, bottom, align: "center", edge: point.x, tail: 0 };
}

// Extensão horizontal máxima que o mini-balão pode ocupar (com a largura máxima).
export function miniBalloonSpan(box: MiniBox): { left: number; right: number } {
  if (box.align === "start") return { left: box.edge, right: box.edge + MINI_MAX_WIDTH };
  if (box.align === "end") return { left: box.edge - MINI_MAX_WIDTH, right: box.edge };
  return { left: box.anchor - MINI_MAX_WIDTH / 2, right: box.anchor + MINI_MAX_WIDTH / 2 };
}
