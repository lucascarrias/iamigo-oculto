import type { BeatKind } from "./beats.ts";

// Quanto tempo (ms) cada tipo de passo fica na tela na reprodução automática. Valores do `DELAY`
// do protótipo de desktop (docs/design/desktop/prototipo-desktop.dc.html). `end` é 0: a
// reprodução para no fim.
export const BEAT_DELAY_MS = {
  intro: 2600,
  gifts: 2600,
  walk: 2200,
  hint: 3800,
  guess: 4200,
  reveal: 3000,
  gift: 3400,
  thanks: 4200,
  end: 0,
} as const satisfies Record<BeatKind, number>;

export function delayFor(kind: BeatKind): number {
  return BEAT_DELAY_MS[kind];
}
