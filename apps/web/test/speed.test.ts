import { describe, expect, it } from "vitest";
import {
  DEFAULT_SPEED,
  formatSpeed,
  loadSpeed,
  nextSpeed,
  PLAYBACK_SPEEDS,
  type PlaybackSpeed,
  parseSpeed,
  SPEED_STORAGE_KEY,
  type SpeedStorage,
  saveSpeed,
  scaleDelay,
} from "../src/player/speed.ts";

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  const storage: SpeedStorage = {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value);
    },
  };
  return { storage, data };
}

const throwing: SpeedStorage = {
  getItem: () => {
    throw new Error("bloqueado");
  },
  setItem: () => {
    throw new Error("cota");
  },
};

describe("velocidade da reprodução", () => {
  it("lista 0,5× 1× 1,5× 2×, padrão 1×", () => {
    expect(PLAYBACK_SPEEDS).toEqual([0.5, 1, 1.5, 2]);
    expect(DEFAULT_SPEED).toBe(1);
  });

  it("alterna em ciclo e volta ao início depois da última", () => {
    const seen: PlaybackSpeed[] = [];
    let speed: PlaybackSpeed = DEFAULT_SPEED;
    for (let i = 0; i < 5; i++) {
      speed = nextSpeed(speed);
      seen.push(speed);
    }
    expect(seen).toEqual([1.5, 2, 0.5, 1, 1.5]);
  });

  it("divide o tempo do passo pela velocidade, em ms inteiros", () => {
    expect(scaleDelay(2600, 1)).toBe(2600);
    expect(scaleDelay(2600, 2)).toBe(1300);
    expect(scaleDelay(2600, 0.5)).toBe(5200);
    expect(scaleDelay(2200, 1.5)).toBe(1467);
    expect(scaleDelay(0, 2)).toBe(0);
  });

  it("formata em pt-BR, com vírgula decimal", () => {
    expect(PLAYBACK_SPEEDS.map(formatSpeed)).toEqual(["0,5×", "1×", "1,5×", "2×"]);
  });

  it("lê os valores salvos válidos e cai no padrão com qualquer outra coisa", () => {
    expect(parseSpeed("0.5")).toBe(0.5);
    expect(parseSpeed("1.5")).toBe(1.5);
    expect(parseSpeed("2")).toBe(2);
    for (const raw of [null, undefined, "", "  ", "3", "0", "-1", "1,5", "abc", "NaN", "Infinity"])
      expect(parseSpeed(raw), String(raw)).toBe(DEFAULT_SPEED);
  });

  it("carrega e salva no storage", () => {
    const { storage, data } = memoryStorage({ [SPEED_STORAGE_KEY]: "2" });
    expect(loadSpeed(storage)).toBe(2);
    saveSpeed(storage, 0.5);
    expect(data.get(SPEED_STORAGE_KEY)).toBe("0.5");
    expect(loadSpeed(storage)).toBe(0.5);
  });

  it("sem storage, com storage que lança ou com valor inválido: 1× e nada quebra", () => {
    expect(loadSpeed(null)).toBe(DEFAULT_SPEED);
    expect(() => saveSpeed(null, 2)).not.toThrow();
    expect(loadSpeed(throwing)).toBe(DEFAULT_SPEED);
    expect(() => saveSpeed(throwing, 2)).not.toThrow();
    expect(loadSpeed(memoryStorage({ [SPEED_STORAGE_KEY]: "9" }).storage)).toBe(DEFAULT_SPEED);
  });
});
