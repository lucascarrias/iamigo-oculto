import { useCallback, useEffect, useState } from "react";
import {
  INITIAL_PLAYER_STATE,
  type PlayerAction,
  type PlayerState,
  reducePlayer,
} from "../player/playerState.ts";
import {
  loadSpeed,
  nextSpeed,
  type PlaybackSpeed,
  type SpeedStorage,
  saveSpeed,
  scaleDelay,
} from "../player/speed.ts";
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

// O localStorage da janela, se existir e puder ser acessado (o próprio acesso pode lançar, por
// exemplo com cookies bloqueados).
function browserStorage(): SpeedStorage | null {
  try {
    return window.localStorage ?? null;
  } catch {
    return null;
  }
}

export type Player = PlayerState & {
  total: number;
  speed: PlaybackSpeed;
  atStart: boolean;
  atEnd: boolean;
  next(): void;
  prev(): void;
  play(): void;
  pause(): void;
  toggle(): void;
  seek(index: number): void;
  reset(): void;
  cycleSpeed(): void;
};

export type PlayerOptions = {
  scheduler?: Scheduler;
  // Onde a velocidade fica salva. Ausente: o localStorage da janela (se der); `null`: não salva.
  storage?: SpeedStorage | null;
};

// Reprodução de uma lista de passos. Com `playing`, cada passo fica na tela pelo tempo do seu
// tipo (`delayFor`) e então avança; para no último passo. Um passo manual durante a reprodução
// recomeça a contagem do passo novo. Esconder a aba pausa (e não retoma sozinho).
// A velocidade (M5-11) divide o tempo de cada passo; trocá-la durante a reprodução recomeça a
// contagem do passo atual com o tempo novo, sem pausar.
export function usePlayer(
  beats: readonly Beat[],
  { scheduler = windowScheduler, storage: storageOption }: PlayerOptions = {},
): Player {
  const total = beats.length;
  const [state, setState] = useState<PlayerState>(INITIAL_PLAYER_STATE);
  const dispatch = useCallback(
    (action: PlayerAction) => setState((current) => reducePlayer(current, action, total)),
    [total],
  );
  const [storage] = useState(() =>
    storageOption === undefined ? browserStorage() : storageOption,
  );
  const [speed, setSpeed] = useState<PlaybackSpeed>(() => loadSpeed(storage));
  const cycleSpeed = useCallback(() => {
    const next = nextSpeed(speed);
    setSpeed(next);
    saveSpeed(storage, next);
  }, [speed, storage]);

  const beat = beats[state.index];
  useEffect(() => {
    if (!state.playing || beat === undefined) return;
    const handle = scheduler.setTimeout(
      () => dispatch({ type: "next" }),
      scaleDelay(delayFor(beat.kind), speed),
    );
    return () => scheduler.clearTimeout(handle);
  }, [state.playing, beat, speed, scheduler, dispatch]);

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
    speed,
    atStart: state.index <= 0,
    atEnd: state.index >= total - 1,
    next: useCallback(() => dispatch({ type: "next" }), [dispatch]),
    prev: useCallback(() => dispatch({ type: "prev" }), [dispatch]),
    play: useCallback(() => dispatch({ type: "play" }), [dispatch]),
    pause: useCallback(() => dispatch({ type: "pause" }), [dispatch]),
    toggle: useCallback(() => dispatch({ type: "toggle" }), [dispatch]),
    seek: useCallback((index: number) => dispatch({ type: "seek", index }), [dispatch]),
    reset: useCallback(() => dispatch({ type: "reset" }), [dispatch]),
    cycleSpeed,
  };
}
