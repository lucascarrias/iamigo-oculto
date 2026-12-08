// Geometria do palco: ferradura no mobile (docs/design/README.md, "Layout mobile") e
// semicírculo no desktop (docs/design/desktop/prototipo-desktop.dc.html). O componente é o
// mesmo; muda só a tabela de geometria (`StageLayout`), escolhida a partir de 900 px.
// Funções puras: as mesmas entradas dão sempre as mesmas posições.

export type Point = { x: number; y: number };

export const STAGE_WIDTH = 390;
// Altura fixa do palco: as posições de referência só valem com 470 px (o mesmo valor de
// --palco-height em tokens.css e da altura de .stage em stage.css).
export const STAGE_HEIGHT = 470;
export const AVATAR_SIZE = 44;
// Escala do apresentador na frente do palco (o alvo ao lado dele fica em 1).
export const CENTER_SCALE = 1.15;
export const MIN_SEATS = 3;
export const MAX_SEATS = 12;

// Posições de referência dos 8 assentos (centro do assento, relativo ao palco), na ordem dos
// assentos. São também os vértices do caminho em "U" usado para outros números de assentos.
export const REFERENCE_SEATS: readonly Point[] = [
  { x: 45, y: 415 },
  { x: 38, y: 280 },
  { x: 78, y: 160 },
  { x: 152, y: 89 },
  { x: 238, y: 89 },
  { x: 312, y: 160 },
  { x: 352, y: 280 },
  { x: 345, y: 415 },
];

// Frente do palco: o apresentador sozinho, ou apresentador + alvo lado a lado.
export const CENTER_ALONE: Point = { x: 195, y: 420 };
export const CENTER_PAIR: readonly [Point, Point] = [
  { x: 135, y: 420 },
  { x: 255, y: 420 },
];

// Desktop (protótipo): palco de 1200 x 720, avatares de 72 px, apresentador em 1,18.
export const DESKTOP_STAGE_WIDTH = 1200;
export const DESKTOP_STAGE_HEIGHT = 720;
export const DESKTOP_AVATAR_SIZE = 72;
export const DESKTOP_CENTER_SCALE = 1.18;

// Posições do protótipo de desktop para 8 assentos (POS) e a frente (CENTER).
export const DESKTOP_REFERENCE_SEATS: readonly Point[] = [
  { x: 100, y: 560 },
  { x: 188, y: 425 },
  { x: 332, y: 330 },
  { x: 505, y: 282 },
  { x: 695, y: 282 },
  { x: 868, y: 330 },
  { x: 1012, y: 425 },
  { x: 1100, y: 560 },
];
export const DESKTOP_CENTER_ALONE: Point = { x: 600, y: 590 };
// O protótipo não leva o alvo à frente; o par segue a regra do mobile (lado a lado, na mesma
// linha do apresentador), afastado na proporção dos avatares (±60 px com 44 → ±100 px com 72).
export const DESKTOP_CENTER_PAIR: readonly [Point, Point] = [
  { x: 500, y: 590 },
  { x: 700, y: 590 },
];

export type StageLayoutName = "mobile" | "desktop";

// Tabela de geometria de um layout do palco (coordenadas em px do próprio palco).
export type StageLayout = {
  name: StageLayoutName;
  width: number;
  height: number;
  avatarSize: number;
  // Escala do apresentador na frente do palco.
  centerScale: number;
  // Assentos de referência (8) e vértices do caminho usado para outros números de assentos.
  referenceSeats: readonly Point[];
  centerAlone: Point;
  centerPair: readonly [Point, Point];
  // Meia altura da coluna do assento (avatar + espaço + nome), centrada no ponto do assento.
  seatHalfHeight: number;
  // Distância do centro do avatar acima do ponto do assento (o nome vai embaixo).
  avatarOffset: number;
  // Crachá do nome embaixo do avatar: largura máxima prevista e altura (base da coluna).
  labelWidth: number;
  labelHeight: number;
  // Espaçamento (pelo caminho) abaixo do qual os assentos encolhem para não se sobrepor;
  // null: nunca encolhem.
  minSpacing: number | null;
};

export const MOBILE_LAYOUT: StageLayout = {
  name: "mobile",
  width: STAGE_WIDTH,
  height: STAGE_HEIGHT,
  avatarSize: AVATAR_SIZE,
  centerScale: CENTER_SCALE,
  referenceSeats: REFERENCE_SEATS,
  centerAlone: CENTER_ALONE,
  centerPair: CENTER_PAIR,
  // Avatar 44 + espaço 3 + nome ~13 = 60.
  seatHalfHeight: 30,
  avatarOffset: 8,
  labelWidth: 70,
  labelHeight: 13,
  minSpacing: null,
};

export const DESKTOP_LAYOUT: StageLayout = {
  name: "desktop",
  width: DESKTOP_STAGE_WIDTH,
  height: DESKTOP_STAGE_HEIGHT,
  avatarSize: DESKTOP_AVATAR_SIZE,
  centerScale: DESKTOP_CENTER_SCALE,
  referenceSeats: DESKTOP_REFERENCE_SEATS,
  centerAlone: DESKTOP_CENTER_ALONE,
  centerPair: DESKTOP_CENTER_PAIR,
  // Avatar 72 + espaço 6 + crachá do nome 26 (18 de linha + 2×2 de padding + 2×2 de borda) = 104.
  seatHalfHeight: 52,
  avatarOffset: 16,
  // Nome longo ("DeepSeek" em Nunito 800 de 16 px) + marca de revelado + padding e borda.
  labelWidth: 120,
  labelHeight: 26,
  // Com 11 e 12 assentos o caminho do semicírculo fica curto demais para colunas de 104 px:
  // os assentos (fora da frente) encolhem na razão espaçamento / 130.
  minSpacing: 130,
};

export const STAGE_LAYOUTS: Record<StageLayoutName, StageLayout> = {
  mobile: MOBILE_LAYOUT,
  desktop: DESKTOP_LAYOUT,
};

const round2 = (value: number) => Math.round(value * 100) / 100;

// Ponto à distância `distance` do início do caminho poligonal que liga os pontos de referência.
function pointAt(path: readonly Point[], distance: number): Point {
  let left = distance;
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1] as Point;
    const b = path[i] as Point;
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    if (left <= length || i === path.length - 1) {
      const t = length === 0 ? 0 : Math.min(left / length, 1);
      return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
    }
    left -= length;
  }
  return path[0] as Point;
}

function pathLength(path: readonly Point[]): number {
  let total = 0;
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1] as Point;
    const b = path[i] as Point;
    total += Math.hypot(b.x - a.x, b.y - a.y);
  }
  return total;
}

function checkCount(count: number): void {
  if (!Number.isInteger(count) || count < MIN_SEATS || count > MAX_SEATS)
    throw new RangeError(`Número de assentos fora de ${MIN_SEATS}..${MAX_SEATS}: ${count}`);
}

// Posições dos assentos para `count` participantes (3..12), na ordem dos assentos.
//
// Regra (a mesma nos dois layouts, cada um com os seus pontos de referência):
// - 8 assentos: exatamente as posições de referência do design.
// - Outros números: o caminho ("U" no mobile, semicírculo no desktop) é a poligonal que liga as
//   8 posições de referência, do canto inferior esquerdo ao inferior direito. Os assentos ficam
//   igualmente espaçados pelo comprimento desse caminho (parametrização por comprimento de arco):
//   o primeiro e o último nos cantos de baixo, o assento i na distância i·L/(count−1). Como o
//   caminho é simétrico em relação ao eixo do palco, só a metade esquerda é calculada e a direita
//   é o seu espelho, o que garante simetria exata. Coordenadas arredondadas a 0,01 px.
export function seatPositions(count: number, layout: StageLayout = MOBILE_LAYOUT): Point[] {
  checkCount(count);
  const reference = layout.referenceSeats;
  if (count === reference.length) return reference.map((point) => ({ ...point }));

  const axis = layout.width / 2;
  const total = pathLength(reference);
  const step = total / (count - 1);
  const seats: Point[] = new Array(count);
  for (let i = 0; i < Math.ceil(count / 2); i++) {
    const point = pointAt(reference, i * step);
    const mirror = count - 1 - i;
    if (mirror === i) {
      // Assento do meio (número ímpar): sempre no eixo.
      seats[i] = { x: axis, y: round2(point.y) };
    } else {
      seats[i] = { x: round2(point.x), y: round2(point.y) };
      seats[mirror] = { x: round2(2 * axis - point.x), y: round2(point.y) };
    }
  }
  return seats;
}

// Escala dos assentos (fora da frente) para `count` participantes: 1, a não ser que o
// espaçamento pelo caminho fique abaixo de `minSpacing` (só no desktop, com 11 e 12 assentos).
export function seatScale(count: number, layout: StageLayout = MOBILE_LAYOUT): number {
  checkCount(count);
  if (layout.minSpacing === null || count === layout.referenceSeats.length) return 1;
  const step = pathLength(layout.referenceSeats) / (count - 1);
  return Math.min(1, Math.floor((step / layout.minSpacing) * 100) / 100);
}

// Posições na frente do palco: [apresentador] ou [apresentador, alvo].
export function centerPositions(count: number, layout: StageLayout = MOBILE_LAYOUT): Point[] {
  if (count <= 0) return [];
  if (count === 1) return [{ ...layout.centerAlone }];
  return layout.centerPair.map((point) => ({ ...point }));
}
