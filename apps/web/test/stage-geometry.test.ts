import { MAX_PARTICIPANTS, MIN_PARTICIPANTS } from "@iamigo/engine";
import { describe, expect, it } from "vitest";
import {
  AVATAR_SIZE,
  CENTER_ALONE,
  CENTER_PAIR,
  CENTER_SCALE,
  centerPositions,
  MAX_SEATS,
  MIN_SEATS,
  type Point,
  REFERENCE_SEATS,
  STAGE_HEIGHT,
  STAGE_WIDTH,
  seatPositions,
} from "../src/stage/geometry.ts";

// Largura da coluna do assento (avatar + nome): o nome de 11 px mais longo cabe em 70 px.
const SEAT_BOX = 70;
// Margem mínima entre o avatar (com a escala da frente) e a borda do palco.
const MARGIN = 8;
// O centro do avatar fica ~8 px acima do ponto do assento (o nome vai embaixo).
const AVATAR_OFFSET = 8;

const counts = Array.from({ length: MAX_SEATS - MIN_SEATS + 1 }, (_, i) => MIN_SEATS + i);
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

describe("seatPositions", () => {
  it("cobre a faixa de participantes da engine", () => {
    expect([MIN_SEATS, MAX_SEATS]).toEqual([MIN_PARTICIPANTS, MAX_PARTICIPANTS]);
  });

  it("8 assentos: exatamente as posições de referência do design", () => {
    expect(seatPositions(8)).toEqual([
      { x: 45, y: 415 },
      { x: 38, y: 280 },
      { x: 78, y: 160 },
      { x: 152, y: 89 },
      { x: 238, y: 89 },
      { x: 312, y: 160 },
      { x: 352, y: 280 },
      { x: 345, y: 415 },
    ]);
    expect(seatPositions(8)).toEqual(REFERENCE_SEATS);
  });

  it("frente do palco: centro sozinho e par apresentador + alvo", () => {
    expect(CENTER_ALONE).toEqual({ x: 195, y: 420 });
    expect(CENTER_PAIR).toEqual([
      { x: 135, y: 420 },
      { x: 255, y: 420 },
    ]);
    expect(centerPositions(0)).toEqual([]);
    expect(centerPositions(1)).toEqual([{ x: 195, y: 420 }]);
    expect(centerPositions(2)).toEqual([
      { x: 135, y: 420 },
      { x: 255, y: 420 },
    ]);
    expect(CENTER_SCALE).toBe(1.15);
  });

  it.each(counts)("%i assentos: quantidade certa, cantos de baixo nas pontas", (n) => {
    const seats = seatPositions(n);
    expect(seats).toHaveLength(n);
    expect(seats[0]).toEqual({ x: 45, y: 415 });
    expect(seats[n - 1]).toEqual({ x: 345, y: 415 });
  });

  it.each(counts)("%i assentos: simétrico em relação a x = 195", (n) => {
    const seats = seatPositions(n);
    for (let i = 0; i < n; i++) {
      const a = seats[i] as Point;
      const b = seats[n - 1 - i] as Point;
      expect(a.x + b.x).toBeCloseTo(STAGE_WIDTH, 6);
      expect(a.y).toBe(b.y);
    }
  });

  it.each(counts)("%i assentos: sem sobreposição entre si nem com a frente", (n) => {
    const seats = seatPositions(n);
    for (let i = 0; i < n; i++)
      for (let j = i + 1; j < n; j++)
        expect(distance(seats[i] as Point, seats[j] as Point)).toBeGreaterThanOrEqual(SEAT_BOX);
    const front = [CENTER_ALONE, ...CENTER_PAIR];
    for (const seat of seats)
      for (const spot of front)
        expect(distance(seat, spot)).toBeGreaterThanOrEqual(AVATAR_SIZE * CENTER_SCALE + 18);
  });

  it.each(counts)("%i assentos: tudo dentro do palco, com margem", (n) => {
    for (const seat of seatPositions(n)) {
      const radius = (AVATAR_SIZE / 2) * CENTER_SCALE;
      expect(seat.x - radius).toBeGreaterThanOrEqual(MARGIN);
      expect(seat.x + radius).toBeLessThanOrEqual(STAGE_WIDTH - MARGIN);
      expect(seat.y - AVATAR_OFFSET - radius).toBeGreaterThanOrEqual(MARGIN);
      // Nome embaixo do avatar: a coluna inteira (~62 px) cabe acima do pé do palco.
      expect(seat.y + 31).toBeLessThanOrEqual(STAGE_HEIGHT - MARGIN);
    }
  });

  it.each(counts)("%i assentos: determinístico", (n) => {
    expect(seatPositions(n)).toEqual(seatPositions(n));
    expect(JSON.stringify(seatPositions(n))).toBe(JSON.stringify(seatPositions(n)));
  });

  it("assentos ímpares: o do meio fica no topo, no eixo", () => {
    for (const n of counts.filter((c) => c % 2 === 1))
      expect(seatPositions(n)[(n - 1) / 2]).toEqual({ x: 195, y: 89 });
  });

  it.each([2, 13, 0, 7.5, Number.NaN])("rejeita %s assentos", (n) => {
    expect(() => seatPositions(n)).toThrow(RangeError);
  });
});
