// Estado puro da reprodução (plano M5, Q8): qual passo está na tela e se a reprodução
// automática está ligada. Sem React, sem relógio: o hook `usePlayer` agenda os passos.
//
// Invariante: `playing` só é verdadeiro antes do último passo. A reprodução para sozinha
// quando chega ao fim, e apertar play no fim recomeça do primeiro passo.

export type PlayerState = { index: number; playing: boolean };

export type PlayerAction =
  | { type: "next" }
  | { type: "prev" }
  | { type: "play" }
  | { type: "pause" }
  | { type: "toggle" }
  | { type: "seek"; index: number }
  | { type: "reset" };

export const INITIAL_PLAYER_STATE: PlayerState = { index: 0, playing: false };

// Limita o índice a 0..total-1 (0 quando não há passos).
export function clampIndex(index: number, total: number): number {
  if (total <= 0 || !Number.isFinite(index)) return 0;
  return Math.min(Math.max(0, Math.trunc(index)), total - 1);
}

function settle(index: number, playing: boolean, total: number): PlayerState {
  const clamped = clampIndex(index, total);
  return { index: clamped, playing: playing && clamped < total - 1 };
}

export function reducePlayer(state: PlayerState, action: PlayerAction, total: number): PlayerState {
  switch (action.type) {
    case "next":
      return settle(state.index + 1, state.playing, total);
    case "prev":
      return settle(state.index - 1, state.playing, total);
    case "play":
      return state.index >= total - 1 ? settle(0, true, total) : settle(state.index, true, total);
    case "pause":
      return settle(state.index, false, total);
    case "toggle":
      return reducePlayer(state, { type: state.playing ? "pause" : "play" }, total);
    case "seek":
      return settle(action.index, state.playing, total);
    case "reset":
      return INITIAL_PLAYER_STATE;
    default: {
      const unexpected: never = action;
      throw new Error(`Ação desconhecida: ${JSON.stringify(unexpected)}`);
    }
  }
}
