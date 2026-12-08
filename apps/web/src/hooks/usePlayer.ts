import { useCallback, useEffect, useState } from "react";
import {
  INITIAL_PLAYER_STATE,
  type PlayerAction,
  type PlayerState,
  reducePlayer,
} from "../player/playerState.ts";
import type { Beat } from "../scene/beats.ts";
import { delayFor } from "../scene/timing.ts";

// Relógio injetável: os testes passam um agendador falso em vez do da janela.
export type Scheduler = {
  setTimeout(callback: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
};

const windowScheduler: Scheduler = {
  setTimeout: (callback, ms) => window.setTimeout(callback, ms),
  clearTimeout: (handle) => window.clearTimeout(handle as number),
};

export type Player = PlayerState & {
  total: number;
  atStart: boolean;
  atEnd: boolean;
  next(): void;
  prev(): void;
  play(): void;
  pause(): void;
  toggle(): void;
  seek(index: number): void;
  reset(): void;
};

// Reprodução de uma lista de passos. Com `playing`, cada passo fica na tela pelo tempo do seu
// tipo (`delayFor`) e então avança; para no último passo. Um passo manual durante a reprodução
// recomeça a contagem do passo novo. Esconder a aba pausa (e não retoma sozinho).
export function usePlayer(
  beats: readonly Beat[],
  { scheduler = windowScheduler }: { scheduler?: Scheduler } = {},
): Player {
  const total = beats.length;
  const [state, setState] = useState<PlayerState>(INITIAL_PLAYER_STATE);
  const dispatch = useCallback(
    (action: PlayerAction) => setState((current) => reducePlayer(current, action, total)),
    [total],
  );

  const beat = beats[state.index];
  useEffect(() => {
    if (!state.playing || beat === undefined) return;
    const handle = scheduler.setTimeout(() => dispatch({ type: "next" }), delayFor(beat.kind));
    return () => scheduler.clearTimeout(handle);
  }, [state.playing, beat, scheduler, dispatch]);

  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === "hidden") dispatch({ type: "pause" });
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, [dispatch]);

  return {
    ...state,
    total,
    atStart: state.index <= 0,
    atEnd: state.index >= total - 1,
    next: useCallback(() => dispatch({ type: "next" }), [dispatch]),
    prev: useCallback(() => dispatch({ type: "prev" }), [dispatch]),
    play: useCallback(() => dispatch({ type: "play" }), [dispatch]),
    pause: useCallback(() => dispatch({ type: "pause" }), [dispatch]),
    toggle: useCallback(() => dispatch({ type: "toggle" }), [dispatch]),
    seek: useCallback((index: number) => dispatch({ type: "seek", index }), [dispatch]),
    reset: useCallback(() => dispatch({ type: "reset" }), [dispatch]),
  };
}
