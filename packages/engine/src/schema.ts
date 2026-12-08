import { z } from "zod";
import { MatchValidationError } from "./errors.ts";

export const SCHEMA_VERSION = 1 as const;
export const MIN_PARTICIPANTS = 3;
export const MAX_PARTICIPANTS = 12;

// "index" é reservado: `matches/index.json` é o índice, não uma partida.
export const matchIdSchema = z
  .string()
  .regex(/^[a-z0-9][a-z0-9-]*$/)
  .refine((id) => id !== "index", { message: 'O identificador "index" é reservado' });
export const participantIdSchema = z.string().min(1);
export const participantSchema = z.strictObject({
  id: participantIdSchema,
  name: z.string().min(1),
  dossier: z.string().min(1),
  model: z.string().min(1),
  provider: z.string().min(1),
  color: z.string().optional(),
  avatar: z.string().optional(),
});
export const giftSchema = z.strictObject({ name: z.string().min(1), line: z.string().min(1) });
export const eventMetaSchema = z.strictObject({
  model: z.string().min(1),
  provider: z.string().min(1),
  attempts: z.number().int().min(1).max(4),
  fallback: z.boolean(),
  usage: z
    .strictObject({
      inputTokens: z.number().int().nonnegative(),
      outputTokens: z.number().int().nonnegative(),
      costUsd: z.number().nonnegative().optional(),
    })
    .optional(),
  latencyMs: z.number().nonnegative(),
});
export const roundSchema = z.union([z.literal(1), z.literal(2), z.literal(3)]);
const common = { seq: z.number().int().positive(), at: z.iso.datetime() };
const turn = z.number().int().positive();
const meta = eventMetaSchema.optional();
export const matchStartedSchema = z.strictObject({
  ...common,
  type: z.literal("match_started"),
  participants: z.array(participantIdSchema),
  firstPresenter: participantIdSchema,
});
export const drawCompletedSchema = z.strictObject({
  ...common,
  type: z.literal("draw_completed"),
  cycle: z.array(participantIdSchema),
});
export const giftChosenSchema = z.strictObject({
  ...common,
  type: z.literal("gift_chosen"),
  by: participantIdSchema,
  gift: giftSchema,
  meta,
});
export const turnStartedSchema = z.strictObject({
  ...common,
  type: z.literal("turn_started"),
  turn,
  presenter: participantIdSchema,
});
export const hintGivenSchema = z.strictObject({
  ...common,
  type: z.literal("hint_given"),
  turn,
  round: roundSchema,
  text: z.string().min(1),
  meta,
});
export const guessMadeSchema = z.strictObject({
  ...common,
  type: z.literal("guess_made"),
  turn,
  round: roundSchema,
  by: participantIdSchema,
  target: participantIdSchema,
  quip: z.string().min(1).optional(),
  meta,
});
export const roundScoredSchema = z.strictObject({
  ...common,
  type: z.literal("round_scored"),
  turn,
  round: roundSchema,
  hits: z.number().int().nonnegative(),
  total: z.number().int().nonnegative(),
});
export const friendRevealedSchema = z.strictObject({
  ...common,
  type: z.literal("friend_revealed"),
  turn,
  presenter: participantIdSchema,
  target: participantIdSchema,
});
export const giftDeliveredSchema = z.strictObject({
  ...common,
  type: z.literal("gift_delivered"),
  turn,
  from: participantIdSchema,
  to: participantIdSchema,
});
export const thanksGivenSchema = z.strictObject({
  ...common,
  type: z.literal("thanks_given"),
  turn,
  by: participantIdSchema,
  to: participantIdSchema,
  text: z.string().min(1),
  meta,
});
export const matchFinishedSchema = z.strictObject({
  ...common,
  type: z.literal("match_finished"),
  scores: z.record(participantIdSchema, z.number().int().nonnegative()),
});
export const matchEventSchema = z.discriminatedUnion("type", [
  matchStartedSchema,
  drawCompletedSchema,
  giftChosenSchema,
  turnStartedSchema,
  hintGivenSchema,
  guessMadeSchema,
  roundScoredSchema,
  friendRevealedSchema,
  giftDeliveredSchema,
  thanksGivenSchema,
  matchFinishedSchema,
]);

export const matchSchema = z
  .strictObject({
    id: matchIdSchema,
    schemaVersion: z.literal(SCHEMA_VERSION),
    seed: z.string(),
    createdAt: z.iso.datetime(),
    participants: z.array(participantSchema).min(MIN_PARTICIPANTS).max(MAX_PARTICIPANTS),
    events: z.array(matchEventSchema).min(1),
  })
  .superRefine((match, ctx) => {
    const ids = new Set<string>();
    match.participants.forEach((participant, index) => {
      if (ids.has(participant.id))
        ctx.addIssue({
          code: "custom",
          path: ["participants", index, "id"],
          message: "Identificador de participante duplicado",
        });
      ids.add(participant.id);
    });
    const seating = match.participants.map((participant) => participant.id);
    const started = match.events.find((event) => event.type === "match_started");
    const invariant = (message: string, ...path: (string | number)[]) => {
      ctx.addIssue({ code: "custom", path: ["events", ...path], message });
    };
    match.events.forEach((event, index) => {
      // Invariantes entre eventos e a lista de participantes.
      switch (event.type) {
        case "match_started":
          if (
            event.participants.length !== seating.length ||
            event.participants.some((id, i) => id !== seating[i])
          )
            invariant(
              "Participantes do início diferem dos participantes da partida",
              index,
              "participants",
            );
          if (!event.participants.includes(event.firstPresenter))
            invariant(
              "Primeiro apresentador não está entre os participantes",
              index,
              "firstPresenter",
            );
          break;
        case "draw_completed":
          if (
            event.cycle.length !== seating.length ||
            new Set(event.cycle).size !== event.cycle.length ||
            !seating.every((id) => event.cycle.includes(id))
          )
            invariant(
              "O ciclo do sorteio deve ser uma permutação dos participantes",
              index,
              "cycle",
            );
          if (started && event.cycle[0] !== started.firstPresenter)
            invariant(
              "O ciclo do sorteio deve começar no primeiro apresentador",
              index,
              "cycle",
              0,
            );
          break;
        case "round_scored":
          if (event.total !== seating.length - 1)
            invariant(
              "O total da rodada deve ser o número de participantes menos um",
              index,
              "total",
            );
          if (event.hits > event.total)
            invariant("Os acertos da rodada não podem passar do total", index, "hits");
          break;
        case "match_finished": {
          const missing = seating.filter((id) => !Object.hasOwn(event.scores, id));
          if (missing.length > 0)
            invariant(`Pontuação ausente para ${missing.join(", ")}`, index, "scores");
          break;
        }
      }
    });
    match.events.forEach((event, index) => {
      if (event.seq !== index + 1)
        ctx.addIssue({
          code: "custom",
          path: ["events", index, "seq"],
          message: "Sequência de eventos deve ser contígua a partir de 1",
        });
      const check = (id: string, ...path: (string | number)[]) => {
        if (!ids.has(id))
          ctx.addIssue({
            code: "custom",
            path: ["events", index, ...path],
            message: "Participante desconhecido",
          });
      };
      switch (event.type) {
        case "match_started":
          event.participants.forEach((id, i) => {
            check(id, "participants", i);
          });
          check(event.firstPresenter, "firstPresenter");
          break;
        case "draw_completed":
          event.cycle.forEach((id, i) => {
            check(id, "cycle", i);
          });
          break;
        case "gift_chosen":
          check(event.by, "by");
          break;
        case "turn_started":
          check(event.presenter, "presenter");
          break;
        case "guess_made":
          check(event.by, "by");
          check(event.target, "target");
          break;
        case "friend_revealed":
          check(event.presenter, "presenter");
          check(event.target, "target");
          break;
        case "gift_delivered":
          check(event.from, "from");
          check(event.to, "to");
          break;
        case "thanks_given":
          check(event.by, "by");
          check(event.to, "to");
          break;
        case "match_finished":
          Object.keys(event.scores).forEach((id) => {
            check(id, "scores", id);
          });
          break;
      }
    });
  });
export type ParticipantId = z.infer<typeof participantIdSchema>;
export type Participant = z.infer<typeof participantSchema>;
export type Gift = z.infer<typeof giftSchema>;
export type EventMeta = z.infer<typeof eventMetaSchema>;
export type Round = z.infer<typeof roundSchema>;
export type MatchStarted = z.infer<typeof matchStartedSchema>;
export type DrawCompleted = z.infer<typeof drawCompletedSchema>;
export type GiftChosen = z.infer<typeof giftChosenSchema>;
export type TurnStarted = z.infer<typeof turnStartedSchema>;
export type HintGiven = z.infer<typeof hintGivenSchema>;
export type GuessMade = z.infer<typeof guessMadeSchema>;
export type RoundScored = z.infer<typeof roundScoredSchema>;
export type FriendRevealed = z.infer<typeof friendRevealedSchema>;
export type GiftDelivered = z.infer<typeof giftDeliveredSchema>;
export type ThanksGiven = z.infer<typeof thanksGivenSchema>;
export type MatchFinished = z.infer<typeof matchFinishedSchema>;
export type MatchEvent = z.infer<typeof matchEventSchema>;
export type Match = z.infer<typeof matchSchema>;

export function parseMatch(input: unknown): Match {
  const result = matchSchema.safeParse(input);
  if (!result.success) {
    throw new MatchValidationError(
      `Partida inválida: ${result.error.issues.map((issue) => `${issue.path.join(".") || "raiz"}: ${issue.code === "custom" ? issue.message : "valor inválido"}`).join("; ")}`,
    );
  }
  return result.data;
}

// Índice de partidas (`matches/index.json`, SPEC §7): lido pelo `web` para listar partidas.
export const matchIndexEntrySchema = z.strictObject({
  id: matchIdSchema,
  createdAt: z.iso.datetime(),
  participants: z
    .array(
      z.strictObject({
        id: participantIdSchema,
        name: z.string().min(1),
        color: z
          .string()
          .regex(/^#[0-9A-Fa-f]{6}$/)
          .optional(),
      }),
    )
    .min(1),
});
export const matchIndexSchema = z
  .strictObject({
    version: z.literal(SCHEMA_VERSION),
    matches: z.array(matchIndexEntrySchema),
  })
  .superRefine((index, ctx) => {
    const seen = new Set<string>();
    index.matches.forEach((entry, i) => {
      if (seen.has(entry.id))
        ctx.addIssue({
          code: "custom",
          path: ["matches", i, "id"],
          message: "Identificador de partida duplicado",
        });
      seen.add(entry.id);
    });
  });
export type MatchIndexEntry = z.infer<typeof matchIndexEntrySchema>;
export type MatchIndex = z.infer<typeof matchIndexSchema>;

export function parseMatchIndex(input: unknown): MatchIndex {
  const result = matchIndexSchema.safeParse(input);
  if (!result.success) {
    throw new MatchValidationError(
      `Índice de partidas inválido: ${result.error.issues.map((issue) => `${issue.path.join(".") || "raiz"}: ${issue.code === "custom" ? issue.message : "valor inválido"}`).join("; ")}`,
    );
  }
  return result.data;
}
