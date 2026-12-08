import type { Match, MatchEvent, Round } from "@iamigo/engine";

// Um "passo" (beat) é um momento visível da reprodução: um grupo contíguo de eventos que a tela
// mostra de uma vez (plano M5, Q3).
export const BEAT_KINDS = [
  "intro",
  "gifts",
  "walk",
  "hint",
  "guess",
  "reveal",
  "gift",
  "thanks",
  "end",
] as const;

export type BeatKind = (typeof BEAT_KINDS)[number];

// `turn` existe nos passos de um turno (walk..thanks); `round` só em `hint` e `guess`.
// `fromSeq..toSeq` é o intervalo de eventos do passo, inclusive nas duas pontas.
export type Beat = {
  kind: BeatKind;
  turn?: number;
  round?: Round;
  fromSeq: number;
  toSeq: number;
};

// Mapeamento exato evento → passo:
//   match_started   → intro (um passo)
//   draw_completed  → ignorado: é a verdade completa do sorteio e nunca vai para a tela
//   gift_chosen     → gifts (todos os gift_chosen seguidos formam um passo só)
//   turn_started    → walk
//   hint_given      → hint
//   guess_made      → guess (todos os palpites da rodada + o round_scored dela)
//   round_scored    → fecha o guess da mesma rodada (ou abre um, se não houver palpites)
//   friend_revealed → reveal
//   gift_delivered  → gift
//   thanks_given    → thanks
//   match_finished  → end
export const EVENT_BEAT = {
  match_started: "intro",
  draw_completed: null,
  gift_chosen: "gifts",
  turn_started: "walk",
  hint_given: "hint",
  guess_made: "guess",
  round_scored: "guess",
  friend_revealed: "reveal",
  gift_delivered: "gift",
  thanks_given: "thanks",
  match_finished: "end",
} as const satisfies Record<MatchEvent["type"], BeatKind | null>;

export function buildBeats(match: Match): Beat[] {
  const beats: Beat[] = [];
  // Passo de palpites ainda aberto (sem round_scored), que recebe os próximos palpites da rodada.
  let openGuess: Beat | null = null;

  for (const event of match.events) {
    const last = beats.at(-1);
    switch (event.type) {
      case "draw_completed":
        break;
      case "match_started":
        beats.push({ kind: "intro", fromSeq: event.seq, toSeq: event.seq });
        break;
      case "gift_chosen":
        if (last?.kind === "gifts") last.toSeq = event.seq;
        else beats.push({ kind: "gifts", fromSeq: event.seq, toSeq: event.seq });
        break;
      case "turn_started":
        beats.push({ kind: "walk", turn: event.turn, fromSeq: event.seq, toSeq: event.seq });
        break;
      case "hint_given":
        beats.push({
          kind: "hint",
          turn: event.turn,
          round: event.round,
          fromSeq: event.seq,
          toSeq: event.seq,
        });
        break;
      case "guess_made":
      case "round_scored": {
        const open: Beat | null = openGuess;
        if (open && open === last && open.turn === event.turn && open.round === event.round) {
          open.toSeq = event.seq;
        } else {
          const beat: Beat = {
            kind: "guess",
            turn: event.turn,
            round: event.round,
            fromSeq: event.seq,
            toSeq: event.seq,
          };
          beats.push(beat);
          openGuess = beat;
        }
        if (event.type === "round_scored") openGuess = null;
        break;
      }
      case "friend_revealed":
        beats.push({ kind: "reveal", turn: event.turn, fromSeq: event.seq, toSeq: event.seq });
        break;
      case "gift_delivered":
        beats.push({ kind: "gift", turn: event.turn, fromSeq: event.seq, toSeq: event.seq });
        break;
      case "thanks_given":
        beats.push({ kind: "thanks", turn: event.turn, fromSeq: event.seq, toSeq: event.seq });
        break;
      case "match_finished":
        beats.push({ kind: "end", fromSeq: event.seq, toSeq: event.seq });
        break;
      default: {
        const unexpected: never = event;
        throw new Error(`Evento desconhecido: ${JSON.stringify(unexpected)}`);
      }
    }
  }

  return beats;
}
