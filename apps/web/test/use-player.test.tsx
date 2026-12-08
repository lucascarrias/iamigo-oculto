// @vitest-environment happy-dom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { type Scheduler, usePlayer } from "../src/hooks/usePlayer.ts";
import type { Beat, BeatKind } from "../src/scene/beats.ts";
import { BEAT_DELAY_MS } from "../src/scene/timing.ts";

afterEach(cleanup);

// Relógio falso: guarda os timers pendentes e os dispara sob comando.
function fakeScheduler() {
  let nextId = 1;
  const pending = new Map<number, { callback: () => void; ms: number }>();
  const scheduler: Scheduler = {
    setTimeout(callback, ms) {
      const id = nextId++;
      pending.set(id, { callback, ms });
      return id;
    },
    clearTimeout(handle) {
      pending.delete(handle as number);
    },
  };
  return {
    scheduler,
    pending,
    // Atrasos dos timers pendentes, em ordem de criação.
    delays: () => [...pending.values()].map((timer) => timer.ms),
    // Dispara o único timer pendente.
    fire() {
      expect(pending.size).toBe(1);
      const [id, timer] = [...pending.entries()][0] as [number, { callback: () => void }];
      pending.delete(id);
      act(() => timer.callback());
    },
  };
}

const KINDS: BeatKind[] = ["intro", "gifts", "walk", "hint", "guess", "end"];
const BEATS: Beat[] = KINDS.map((kind, i) => ({ kind, fromSeq: i, toSeq: i }));

function setup(beats: Beat[] = BEATS) {
  const clock = fakeScheduler();
  const hook = renderHook(() => usePlayer(beats, { scheduler: clock.scheduler }));
  return { clock, hook, player: () => hook.result.current };
}

function setVisibility(state: DocumentVisibilityState) {
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => state });
  act(() => {
    document.dispatchEvent(new Event("visibilitychange"));
  });
}

describe("usePlayer", () => {
  afterEach(() => setVisibility("visible"));

  it("começa parado, sem timer", () => {
    const { clock, player } = setup();
    expect(player().index).toBe(0);
    expect(player().playing).toBe(false);
    expect(player().atStart).toBe(true);
    expect(player().atEnd).toBe(false);
    expect(player().total).toBe(BEATS.length);
    expect(clock.pending.size).toBe(0);
  });

  it("agenda cada passo com o tempo do seu tipo e para no fim", () => {
    const { clock, player } = setup();
    act(() => player().play());
    const seen: number[] = [];
    for (let i = 0; i < BEATS.length - 1; i++) {
      expect(player().index).toBe(i);
      seen.push(...clock.delays());
      clock.fire();
    }
    expect(seen).toEqual(KINDS.slice(0, -1).map((kind) => BEAT_DELAY_MS[kind]));
    expect(player().index).toBe(BEATS.length - 1);
    expect(player().playing).toBe(false);
    expect(player().atEnd).toBe(true);
    expect(clock.pending.size).toBe(0);
  });

  it("play no fim recomeça do primeiro passo", () => {
    const { clock, player } = setup();
    act(() => player().seek(BEATS.length - 1));
    act(() => player().play());
    expect(player().index).toBe(0);
    expect(player().playing).toBe(true);
    expect(clock.delays()).toEqual([BEAT_DELAY_MS.intro]);
  });

  it("passo manual durante a reprodução recomeça o timer no passo novo", () => {
    const { clock, player } = setup();
    act(() => player().play());
    const first = [...clock.pending.keys()];
    act(() => player().next());
    expect(player().index).toBe(1);
    expect(player().playing).toBe(true);
    expect([...clock.pending.keys()]).not.toEqual(first);
    expect(clock.delays()).toEqual([BEAT_DELAY_MS.gifts]);
    act(() => player().prev());
    expect(clock.delays()).toEqual([BEAT_DELAY_MS.intro]);
    clock.fire();
    expect(player().index).toBe(1);
  });

  it("pausa cancela o timer", () => {
    const { clock, player } = setup();
    act(() => player().toggle());
    expect(clock.pending.size).toBe(1);
    act(() => player().toggle());
    expect(player().playing).toBe(false);
    expect(clock.pending.size).toBe(0);
  });

  it("esconder a aba pausa e não retoma sozinho", () => {
    const { clock, player } = setup();
    act(() => player().play());
    setVisibility("hidden");
    expect(player().playing).toBe(false);
    expect(clock.pending.size).toBe(0);
    setVisibility("visible");
    expect(player().playing).toBe(false);
    expect(clock.pending.size).toBe(0);
    expect(player().index).toBe(0);
  });

  it("visibilitychange para visível não pausa", () => {
    const { player } = setup();
    act(() => player().play());
    setVisibility("visible");
    expect(player().playing).toBe(true);
  });

  it("desmontar limpa o timer e o ouvinte de visibilidade", () => {
    const { clock, hook, player } = setup();
    act(() => player().play());
    expect(clock.pending.size).toBe(1);
    hook.unmount();
    expect(clock.pending.size).toBe(0);
    setVisibility("hidden"); // sem ouvinte: não deve lançar nem agendar nada
    expect(clock.pending.size).toBe(0);
  });

  it("partida sem passos não agenda nada", () => {
    const { clock, player } = setup([]);
    act(() => player().play());
    expect(player().playing).toBe(false);
    expect(clock.pending.size).toBe(0);
  });
});
