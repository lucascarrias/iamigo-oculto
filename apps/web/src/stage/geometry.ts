// Geometria do palco mobile em ferradura (docs/design/README.md, "Layout mobile").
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

const AXIS = STAGE_WIDTH / 2;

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

// Posições dos assentos para `count` participantes (3..12), na ordem dos assentos.
//
// Regra:
// - 8 assentos: exatamente as posições de referência do design.
// - Outros números: o caminho em "U" é a poligonal que liga as 8 posições de referência, do
//   canto inferior esquerdo ao inferior direito. Os assentos ficam igualmente espaçados pelo
//   comprimento desse caminho (parametrização por comprimento de arco): o primeiro e o último
//   nos cantos de baixo, o assento i na distância i·L/(count−1). Como o caminho é simétrico em
//   relação a x = 195, só a metade esquerda é calculada e a direita é o seu espelho, o que
//   garante simetria exata. Coordenadas arredondadas a 0,01 px.
export function seatPositions(count: number): Point[] {
  if (!Number.isInteger(count) || count < MIN_SEATS || count > MAX_SEATS)
    throw new RangeError(`Número de assentos fora de ${MIN_SEATS}..${MAX_SEATS}: ${count}`);
  if (count === REFERENCE_SEATS.length) return REFERENCE_SEATS.map((point) => ({ ...point }));

  const total = pathLength(REFERENCE_SEATS);
  const step = total / (count - 1);
  const seats: Point[] = new Array(count);
  for (let i = 0; i < Math.ceil(count / 2); i++) {
    const point = pointAt(REFERENCE_SEATS, i * step);
    const mirror = count - 1 - i;
    if (mirror === i) {
      // Assento do meio (número ímpar): sempre no eixo.
      seats[i] = { x: AXIS, y: round2(point.y) };
    } else {
      seats[i] = { x: round2(point.x), y: round2(point.y) };
      seats[mirror] = { x: round2(2 * AXIS - point.x), y: round2(point.y) };
    }
  }
  return seats;
}

// Posições na frente do palco: [apresentador] ou [apresentador, alvo].
export function centerPositions(count: number): Point[] {
  if (count <= 0) return [];
  if (count === 1) return [{ ...CENTER_ALONE }];
  return CENTER_PAIR.map((point) => ({ ...point }));
}
