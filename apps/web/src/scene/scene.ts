import {
  type Gift,
  type Match,
  type MatchEvent,
  type ParticipantId,
  type Round,
  scoresFromEvents,
} from "@iamigo/engine";
import { type Beat, type BeatKind, buildBeats } from "./beats.ts";
import { hitsSentence, narrate } from "./narration.ts";

// O estado da tela num passo da reprodução. Dados puros e serializáveis (JSON), sem React nem DOM.
// Regra de ouro (SPEC §7, plano M5 Q4): nenhum campo guarda algo que os jogadores ainda não
// sabem naquele passo.

export type SeatState = "idle" | "presenter" | "target" | "thinking" | "guessing";

export type SceneSeat = {
  id: ParticipantId;
  name: string;
  color: string | null;
  state: SeatState;
  // Já foi revelado como amigo oculto de alguém.
  revealed: boolean;
  // Pontos acumulados (só mudam na revelação de cada turno).
  points: number;
  // Pontos ganhos no turno atual: só da revelação em diante, e nunca para o apresentador.
  pointsGained: number | null;
  // Tem um presente escolhido e ainda embrulhado (conteúdo escondido até a entrega).
  giftWrapped: boolean;
};

export type MainBalloon = {
  speaker: ParticipantId;
  kind: "hint" | "gift" | "thanks" | "announce";
  text: string;
  line: string | null;
};

export type MiniBalloon =
  | { seat: ParticipantId; kind: "thinking"; text: string }
  | { seat: ParticipantId; kind: "guess"; target: ParticipantId; text: string }
  | { seat: ParticipantId; kind: "points"; points: number; text: string };

export type Scene = {
  kind: BeatKind;
  turn: number | null;
  round: Round | null;
  // Na ordem dos participantes (ordem dos assentos).
  seats: SceneSeat[];
  presenter: ParticipantId | null;
  // Alvo do turno atual: null até a revelação.
  target: ParticipantId | null;
  // Quem está no centro do palco: [], [apresentador] ou [apresentador, alvo].
  center: ParticipantId[];
  mainBalloon: MainBalloon | null;
  miniBalloons: MiniBalloon[];
  // Dicas do turno atual anteriores à rodada do passo (só nos passos hint e guess).
  previousHints: { round: Round; text: string }[];
  // Comentários dos palpites da rodada (só no passo guess).
  comments: { by: ParticipantId; text: string }[];
  // Último resultado anunciado no turno atual: quantos acertaram, nunca quem.
  roundResult: { round: Round; hits: number; total: number } | null;
  // Acerto ou erro de cada palpiteiro no turno: só da revelação em diante.
  guessResults: { seat: ParticipantId; result: "hit" | "miss" }[];
  // Um item por turno; `from` só quando já se sabe quem apresenta, `to` só para pares revelados.
  partyOrder: { from: ParticipantId | null; to: ParticipantId | null }[];
  // Placar acumulado (só muda nas revelações).
  scores: Record<ParticipantId, number>;
  finished: boolean;
  narration: string;
  progress: { index: number; total: number };
};

// Eventos que a cena pode ler: todos até o passo, menos o sorteio completo. `at` e `meta` existem
// nos objetos, mas a cena não os lê (o teste de spoiler altera os dois e exige a mesma cena).
type VisibleEvent = Exclude<MatchEvent, { type: "draw_completed" }>;
type Visible<T extends VisibleEvent["type"]> = Extract<VisibleEvent, { type: T }>;

const AFTER_REVEAL: readonly BeatKind[] = ["reveal", "gift", "thanks"];

function visibleEvents(match: Match, beat: Beat): VisibleEvent[] {
  const visible: VisibleEvent[] = [];
  for (const event of match.events) {
    if (event.seq > beat.toSeq || event.type === "draw_completed") continue;
    visible.push(event);
  }
  return visible;
}

function ofType<T extends VisibleEvent["type"]>(events: readonly VisibleEvent[], type: T) {
  return events.filter((event): event is Visible<T> => event.type === type);
}

export function sceneAt(match: Match, beatIndex: number): Scene {
  const beats = buildBeats(match);
  const beat = beats[beatIndex];
  if (!Number.isInteger(beatIndex) || beat === undefined)
    throw new RangeError(`Passo ${beatIndex} fora da partida (0..${beats.length - 1})`);

  const events = visibleEvents(match, beat);
  const ids = match.participants.map((participant) => participant.id);
  const nameOf = (id: ParticipantId) =>
    match.participants.find((participant) => participant.id === id)?.name ?? id;

  const turn = beat.turn ?? null;
  const round = beat.round ?? null;
  const started = ofType(events, "turn_started");
  const reveals = ofType(events, "friend_revealed");
  const presenter = started.find((event) => event.turn === turn)?.presenter ?? null;
  const reveal = reveals.find((event) => event.turn === turn) ?? null;
  const target = reveal?.target ?? null;
  const afterReveal = target !== null && AFTER_REVEAL.includes(beat.kind);

  // Placar: o da engine sobre os eventos visíveis, que só pontua em `friend_revealed`.
  const scores = scoresFromEvents(ids, events);
  const beforeReveal = reveal
    ? scoresFromEvents(
        ids,
        events.filter((e) => e.seq < reveal.seq),
      )
    : scores;

  const turnGuesses = ofType(events, "guess_made").filter((event) => event.turn === turn);
  const roundGuesses = turnGuesses.filter((event) => event.round === round);
  const turnScored = ofType(events, "round_scored").filter((event) => event.turn === turn);
  const lastScored = turnScored.at(-1) ?? null;
  const roundScored = turnScored.find((event) => event.round === round) ?? null;
  const turnHints = ofType(events, "hint_given").filter((event) => event.turn === turn);
  const revealedIds = new Set(reveals.map((event) => event.target));
  const delivered = new Set(ofType(events, "gift_delivered").map((event) => event.from));
  const gifts = new Map<ParticipantId, Gift>(
    ofType(events, "gift_chosen").map((event) => [event.by, event.gift]),
  );

  const seatState = (id: ParticipantId): SeatState => {
    if (id === presenter) return "presenter";
    if (afterReveal && id === target) return "target";
    if (presenter !== null && beat.kind === "hint") return "thinking";
    if (presenter !== null && beat.kind === "guess") return "guessing";
    return "idle";
  };

  const seats: SceneSeat[] = match.participants.map((participant) => {
    const id = participant.id;
    return {
      id,
      name: participant.name,
      color: participant.color ?? null,
      state: seatState(id),
      revealed: revealedIds.has(id),
      points: scores[id] ?? 0,
      pointsGained:
        afterReveal && id !== presenter ? (scores[id] ?? 0) - (beforeReveal[id] ?? 0) : null,
      giftWrapped: gifts.has(id) && !delivered.has(id),
    };
  });

  const center: ParticipantId[] = [];
  if (presenter !== null) center.push(presenter);
  if (presenter !== null && afterReveal && target !== null) center.push(target);

  let mainBalloon: MainBalloon | null = null;
  let narration = "";
  const presenterName = presenter !== null ? nameOf(presenter) : "";
  const targetName = target !== null ? nameOf(target) : "";

  switch (beat.kind) {
    case "intro":
      narration = narrate.intro();
      break;
    case "gifts":
      narration = narrate.gifts();
      break;
    case "walk":
      narration = narrate.walk(presenterName);
      if (presenter !== null)
        mainBalloon = {
          speaker: presenter,
          kind: "announce",
          text: "Minha vez!",
          line: "Tirei alguém aqui… vamos às dicas.",
        };
      break;
    case "hint": {
      const hint = turnHints.find((event) => event.round === round);
      narration = narrate.hint(presenterName, round ?? 1, ids.length - 1);
      if (presenter !== null && hint)
        mainBalloon = { speaker: presenter, kind: "hint", text: hint.text, line: null };
      break;
    }
    case "guess":
      if (roundScored) {
        const { hits, total } = roundScored;
        narration = narrate.guess(presenterName, roundScored.round, hits, total);
        if (presenter !== null)
          mainBalloon = {
            speaker: presenter,
            kind: "announce",
            text: `${hitsSentence(hits, total)}!`,
            line: announceLine(hits, total, roundScored.round),
          };
      } else {
        // Passo de palpites sem o anúncio (partida incompleta): só os palpites.
        narration = `${presenterName} espera os palpites.`;
      }
      break;
    case "reveal":
      narration = narrate.reveal(presenterName, targetName);
      if (presenter !== null && target !== null)
        mainBalloon = {
          speaker: presenter,
          kind: "announce",
          text: `O meu amigo oculto é… ${targetName}!`,
          line: null,
        };
      break;
    case "gift": {
      narration = narrate.gift(presenterName, targetName);
      const gift =
        presenter !== null && delivered.has(presenter) ? gifts.get(presenter) : undefined;
      if (presenter !== null && gift)
        mainBalloon = { speaker: presenter, kind: "gift", text: gift.name, line: gift.line };
      break;
    }
    case "thanks": {
      const thanks = ofType(events, "thanks_given").find((event) => event.turn === turn);
      narration = narrate.thanks(targetName, revealedIds.size >= ids.length);
      if (thanks)
        mainBalloon = { speaker: thanks.by, kind: "thanks", text: thanks.text, line: null };
      break;
    }
    case "end":
      narration = narrate.end();
      break;
  }

  const miniBalloons: MiniBalloon[] = [];
  for (const id of ids) {
    if (id === presenter) continue;
    if (beat.kind === "hint" && presenter !== null) {
      miniBalloons.push({ seat: id, kind: "thinking", text: "…" });
    } else if (beat.kind === "guess") {
      const guess = roundGuesses.find((event) => event.by === id);
      if (guess)
        miniBalloons.push({
          seat: id,
          kind: "guess",
          target: guess.target,
          text: guess.target === id ? "Sou eu!" : nameOf(guess.target),
        });
    } else if (beat.kind === "reveal") {
      const gained = seats.find((seat) => seat.id === id)?.pointsGained ?? 0;
      if (gained > 0)
        miniBalloons.push({ seat: id, kind: "points", points: gained, text: `+${gained}` });
    }
  }

  const guessResults: Scene["guessResults"] = [];
  if (afterReveal && target !== null) {
    for (const id of ids) {
      if (id === presenter || !turnGuesses.some((event) => event.by === id)) continue;
      // Acerto = qualquer rodada do turno acertou o alvo (primeiro acerto pontua, SPEC 4.6); o protótipo colore pela última rodada.
      const hit = turnGuesses.some((event) => event.by === id && event.target === target);
      guessResults.push({ seat: id, result: hit ? "hit" : "miss" });
    }
  }

  return {
    kind: beat.kind,
    turn,
    round,
    seats,
    presenter,
    target: afterReveal ? target : null,
    center,
    mainBalloon,
    miniBalloons,
    previousHints:
      beat.kind === "hint" || beat.kind === "guess"
        ? turnHints
            .filter((event) => round !== null && event.round < round)
            .map((event) => ({ round: event.round, text: event.text }))
        : [],
    comments:
      beat.kind === "guess"
        ? roundGuesses.flatMap((event) =>
            event.quip !== undefined ? [{ by: event.by, text: event.quip }] : [],
          )
        : [],
    roundResult: lastScored
      ? { round: lastScored.round, hits: lastScored.hits, total: lastScored.total }
      : null,
    guessResults,
    partyOrder: partyOrder(ids.length, events),
    scores,
    finished: beat.kind === "end",
    narration,
    progress: { index: beatIndex, total: beats.length },
  };
}

// Linha de baixo do anúncio do resultado da rodada (tela mobile 2-palpites).
function announceLine(hits: number, total: number, round: Round): string {
  const missing = total - hits;
  if (missing === 0) return "Todo mundo acertou!";
  const left = missing === 1 ? "Ainda falta um." : `Ainda faltam ${missing}.`;
  return round < 3 ? `${left} Lá vem a ${round + 1}ª dica.` : `${left} Acabaram as dicas!`;
}

// Ordem da festa: um item por turno (o ciclo tem um turno por participante). Quem apresenta um
// turno é conhecido quando ele começa, ou antes: o primeiro apresentador vem do início da
// partida e o próximo é o alvo recém-revelado. O alvo só aparece depois da revelação.
function partyOrder(turns: number, events: readonly VisibleEvent[]): Scene["partyOrder"] {
  const order: Scene["partyOrder"] = Array.from({ length: turns }, () => ({
    from: null,
    to: null,
  }));
  const first = ofType(events, "match_started")[0];
  const firstItem = order[0];
  if (first && firstItem) firstItem.from = first.firstPresenter;
  for (const event of ofType(events, "turn_started")) {
    const item = order[event.turn - 1];
    if (item) item.from = event.presenter;
  }
  for (const event of ofType(events, "friend_revealed")) {
    const item = order[event.turn - 1];
    if (item) item.to = event.target;
    const next = order[event.turn];
    if (next && next.from === null) next.from = event.target;
  }
  return order;
}
