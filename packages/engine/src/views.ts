import { ViewError } from "./errors.ts";
import { validCandidates } from "./rules.ts";
import type { Gift, ParticipantId, Round } from "./schema.ts";

export type ProfiledParticipant<P> = { id: ParticipantId; profile: P };
export type ViewSource<P> = {
  participants: readonly ProfiledParticipant<P>[];
  cycle: readonly ParticipantId[];
  gifts: Readonly<Record<ParticipantId, Gift>>;
  revealedTargets: readonly ParticipantId[];
  turn: {
    presenter: ParticipantId;
    hints: readonly string[];
    guesses: readonly { round: Round; by: ParticipantId; target: ParticipantId }[];
    roundHits: readonly { hits: number; total: number }[];
  } | null;
};
type RoundHits = { hits: number; total: number };
export type GiftView<P> = {
  action: "chooseGift";
  self: ProfiledParticipant<P>;
  target: ProfiledParticipant<P>;
  participants: ParticipantId[];
};
export type HintView<P> = {
  action: "giveHint";
  self: ProfiledParticipant<P>;
  target: ProfiledParticipant<P>;
  round: Round;
  previousHints: string[];
  previousRoundHits: RoundHits | null;
};
export type GuessView<P> = {
  action: "guess";
  self: ProfiledParticipant<P>;
  round: Round;
  presenter: ProfiledParticipant<P>;
  hints: string[];
  candidates: ProfiledParticipant<P>[];
  ownTarget: ProfiledParticipant<P>;
  ownPreviousGuesses: { round: Round; target: ParticipantId }[];
  previousRoundHits: RoundHits | null;
};
export type ThanksView<P> = {
  action: "thank";
  self: ProfiledParticipant<P>;
  presenter: ProfiledParticipant<P>;
  gift: Gift;
};
export type PlayerView<P> = GiftView<P> | HintView<P> | GuessView<P> | ThanksView<P>;

function participant<P>(
  src: ViewSource<P>,
  id: ParticipantId,
  action: string,
  self: ParticipantId,
): ProfiledParticipant<P> {
  const entry = src.participants.find((item) => item.id === id);
  if (!entry)
    throw new ViewError(`${action}: participante ${self}: participante ${id} desconhecido`);
  return { id: entry.id, profile: structuredClone(entry.profile) };
}
function targetId<P>(
  src: ViewSource<P>,
  id: ParticipantId,
  action: string,
  self: ParticipantId,
): ParticipantId {
  const index = src.cycle.indexOf(id);
  const target = index < 0 ? undefined : src.cycle[(index + 1) % src.cycle.length];
  if (target === undefined)
    throw new ViewError(`${action}: participante ${self}: alvo indisponível`);
  return target;
}
function openTurn<P>(
  src: ViewSource<P>,
  action: string,
  self: ParticipantId,
): NonNullable<ViewSource<P>["turn"]> {
  if (!src.turn) throw new ViewError(`${action}: participante ${self}: não há turno aberto`);
  return src.turn;
}
function roundOf(value: number, action: string, self: ParticipantId): Round {
  if (value !== 1 && value !== 2 && value !== 3)
    throw new ViewError(`${action}: participante ${self}: rodada inválida`);
  return value;
}
function lastHits(hits: readonly RoundHits[]): RoundHits | null {
  const last = hits.at(-1);
  return last ? { hits: last.hits, total: last.total } : null;
}
export function giftView<P>(src: ViewSource<P>, self: ParticipantId): GiftView<P> {
  const action = "chooseGift";
  return {
    action,
    self: participant(src, self, action, self),
    target: participant(src, targetId(src, self, action, self), action, self),
    participants: src.participants.map((entry) => entry.id),
  };
}
export function hintView<P>(src: ViewSource<P>, self: ParticipantId): HintView<P> {
  const action = "giveHint";
  const selfEntry = participant(src, self, action, self);
  const turn = openTurn(src, action, self);
  if (turn.presenter !== self)
    throw new ViewError(`${action}: participante ${self}: não é o apresentador`);
  return {
    action,
    self: selfEntry,
    target: participant(src, targetId(src, self, action, self), action, self),
    round: roundOf(turn.hints.length + 1, action, self),
    previousHints: [...turn.hints],
    previousRoundHits: lastHits(turn.roundHits),
  };
}
export function guessView<P>(src: ViewSource<P>, self: ParticipantId): GuessView<P> {
  const action = "guess";
  const selfEntry = participant(src, self, action, self);
  const turn = openTurn(src, action, self);
  if (turn.presenter === self)
    throw new ViewError(`${action}: participante ${self}: é o apresentador`);
  const round = roundOf(turn.hints.length, action, self);
  return {
    action,
    self: selfEntry,
    round,
    presenter: participant(src, turn.presenter, action, self),
    hints: [...turn.hints],
    candidates: validCandidates(
      src.participants.map((entry) => entry.id),
      turn.presenter,
      src.revealedTargets,
    ).map((id) => participant(src, id, action, self)),
    ownTarget: participant(src, targetId(src, self, action, self), action, self),
    ownPreviousGuesses: turn.guesses
      .filter((guess) => guess.by === self && guess.round < round)
      .map(({ round: previousRound, target }) => ({ round: previousRound, target })),
    previousRoundHits: lastHits(turn.roundHits),
  };
}
export function thanksView<P>(src: ViewSource<P>, self: ParticipantId): ThanksView<P> {
  const action = "thank";
  const selfEntry = participant(src, self, action, self);
  const turn = openTurn(src, action, self);
  if (targetId(src, turn.presenter, action, self) !== self)
    throw new ViewError(`${action}: participante ${self}: não é o alvo do apresentador`);
  const gift = src.gifts[turn.presenter];
  if (!gift) throw new ViewError(`${action}: participante ${self}: presente indisponível`);
  return {
    action,
    self: selfEntry,
    presenter: participant(src, turn.presenter, action, self),
    gift: { name: gift.name, line: gift.line },
  };
}
