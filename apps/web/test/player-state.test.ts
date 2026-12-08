import { describe, expect, it } from "vitest";
import {
  clampIndex,
  INITIAL_PLAYER_STATE,
  type PlayerAction,
  type PlayerState,
  reducePlayer,
} from "../src/player/playerState.ts";

const TOTAL = 5;
const run = (state: PlayerState, ...actions: PlayerAction[]) =>
  actions.reduce((current, action) => reducePlayer(current, action, TOTAL), state);
const at = (index: number, playing = false): PlayerState => ({ index, playing });

describe("clampIndex", () => {
  it("limita a 0..total-1 e trunca", () => {
    expect(clampIndex(-3, 5)).toBe(0);
    expect(clampIndex(9, 5)).toBe(4);
    expect(clampIndex(2.7, 5)).toBe(2);
    expect(clampIndex(Number.NaN, 5)).toBe(0);
    expect(clampIndex(3, 0)).toBe(0);
  });
});

describe("reducePlayer", () => {
  it("começa parado no primeiro passo", () => {
    expect(INITIAL_PLAYER_STATE).toEqual(at(0));
  });

  it("avança e volta sem sair das pontas", () => {
    expect(run(at(0), { type: "prev" })).toEqual(at(0));
    expect(run(at(0), { type: "next" }, { type: "next" })).toEqual(at(2));
    expect(run(at(4), { type: "next" })).toEqual(at(4));
    expect(run(at(3), { type: "prev" })).toEqual(at(2));
  });

  it("um passo manual durante a reprodução mantém a reprodução", () => {
    expect(run(at(1, true), { type: "next" })).toEqual(at(2, true));
    expect(run(at(2, true), { type: "prev" })).toEqual(at(1, true));
  });

  it("a reprodução para ao chegar no último passo", () => {
    expect(run(at(3, true), { type: "next" })).toEqual(at(4, false));
  });

  it("play no fim recomeça do primeiro passo", () => {
    expect(run(at(4), { type: "play" })).toEqual(at(0, true));
    expect(run(at(4), { type: "toggle" })).toEqual(at(0, true));
  });

  it("play, pausa e toggle", () => {
    expect(run(at(2), { type: "play" })).toEqual(at(2, true));
    expect(run(at(2, true), { type: "pause" })).toEqual(at(2));
    expect(run(at(2), { type: "toggle" })).toEqual(at(2, true));
    expect(run(at(2, true), { type: "toggle" })).toEqual(at(2));
  });

  it("seek limita o índice e para se cair no fim", () => {
    expect(run(at(0), { type: "seek", index: 3 })).toEqual(at(3));
    expect(run(at(0), { type: "seek", index: 99 })).toEqual(at(4));
    expect(run(at(2), { type: "seek", index: -1 })).toEqual(at(0));
    expect(run(at(1, true), { type: "seek", index: 2 })).toEqual(at(2, true));
    expect(run(at(1, true), { type: "seek", index: 4 })).toEqual(at(4, false));
  });

  it("reset volta ao início, parado", () => {
    expect(run(at(3, true), { type: "reset" })).toEqual(at(0));
  });

  it("partida sem passos ou com um só passo nunca fica tocando", () => {
    expect(reducePlayer(at(0), { type: "play" }, 0)).toEqual(at(0));
    expect(reducePlayer(at(0), { type: "next" }, 0)).toEqual(at(0));
    expect(reducePlayer(at(0), { type: "play" }, 1)).toEqual(at(0));
  });
});
