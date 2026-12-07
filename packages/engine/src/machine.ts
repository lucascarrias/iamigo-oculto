import { drawCycle, targetOf } from "./draw.ts";
import { MachineStateError, PlayerContractError } from "./errors.ts";
import { createRng } from "./rng.ts";
import { isValidGuess, scoresFromEvents, validCandidates } from "./rules.ts";
import type {
  EventMeta,
  Gift,
  Match,
  MatchEvent,
  Participant,
  ParticipantId,
  Round,
} from "./schema.ts";
import {
  eventMetaSchema,
  MAX_PARTICIPANTS,
  MIN_PARTICIPANTS,
  matchSchema,
  parseMatch,
  participantSchema,
  SCHEMA_VERSION,
} from "./schema.ts";
import type { PlayerView, ViewSource } from "./views.ts";
import { giftView, guessView, hintView, thanksView } from "./views.ts";

export type MatchConfig<P> = {
  id: string;
  seed: string;
  // A ordem é a dos assentos. O `profile` vai só para as views e nunca é lido nem serializado.
  participants: readonly (Participant & { profile: P })[];
  // Relógio injetado: a primeira leitura vira `createdAt`, as seguintes o `at` de cada evento.
  clock: () => Date;
};

// Formato do `value` de cada ação:
// - chooseGift: `{ name: string; line: string }` (ChooseGiftValue)
// - giveHint: `string`, começando com "O meu amigo oculto" e com até 200 caracteres
// - guess: `{ target: ParticipantId; quip?: string }` (GuessValue)
// - thank: `string`
export type ChooseGiftValue = Gift;
export type GiveHintValue = string;
export type GuessValue = { target: ParticipantId; quip?: string };
export type ThankValue = string;

export type ActionRequest<P> = {
  requestId: string;
  participant: ParticipantId;
  view: PlayerView<P>;
};
// `value` chega como `unknown` porque vem de fora (LLM, script, navegador) e é validado aqui.
export type ActionAnswer = { requestId: string; value: unknown; meta?: EventMeta };

export type MatchMachine<P> = {
  // O lote inteiro (presentes, palpites) ou um único pedido (dica, agradecimento).
  pending(): readonly ActionRequest<P>[];
  // Responde o lote inteiro, em qualquer ordem.
  submit(answers: readonly ActionAnswer[]): void;
  readonly events: readonly MatchEvent[];
  readonly finished: boolean;
  toMatch(): Match;
};

export const HINT_PREFIX = "O meu amigo oculto";
export const HINT_MAX_LENGTH = 200;
const ROUNDS = [1, 2, 3] as const;

type Phase = "chooseGift" | "giveHint" | "guess" | "thank" | "finished";
type TurnState = {
  number: number;
  presenter: ParticipantId;
  target: ParticipantId;
  hints: string[];
  guesses: { round: Round; by: ParticipantId; target: ParticipantId }[];
  roundHits: { hits: number; total: number }[];
};
// Evento ainda sem `seq` e `at`, que a máquina preenche na emissão.
type EventBody = MatchEvent extends infer Event
  ? Event extends MatchEvent
    ? Omit<Event, "seq" | "at">
    : never
  : never;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasOnlyKeys(value: Record<string, unknown>, allowed: readonly string[]): boolean {
  return Object.keys(value).every((key) => allowed.includes(key));
}

function isFilled(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function validateConfig<P>(config: MatchConfig<P>): Participant[] {
  if (!isRecord(config)) throw new MachineStateError("Configuração da partida inválida");
  if (!matchSchema.shape.id.safeParse(config.id).success)
    throw new MachineStateError(
      "O id da partida deve usar letras minúsculas, números e hífens, começando por letra ou número",
    );
  if (typeof config.seed !== "string")
    throw new MachineStateError("A semente da partida deve ser uma string");
  if (typeof config.clock !== "function")
    throw new MachineStateError("A partida precisa de um relógio injetado");
  if (
    !Array.isArray(config.participants) ||
    config.participants.length < MIN_PARTICIPANTS ||
    config.participants.length > MAX_PARTICIPANTS
  )
    throw new MachineStateError(
      `A partida deve ter entre ${MIN_PARTICIPANTS} e ${MAX_PARTICIPANTS} participantes`,
    );

  const seen = new Set<ParticipantId>();
  return config.participants.map((entry, index) => {
    // Copia só os campos de `Participant`: o perfil nunca vai para a partida.
    const candidate = {
      id: entry.id,
      name: entry.name,
      dossier: entry.dossier,
      model: entry.model,
      provider: entry.provider,
      ...(entry.color === undefined ? {} : { color: entry.color }),
      ...(entry.avatar === undefined ? {} : { avatar: entry.avatar }),
    };
    const parsed = participantSchema.safeParse(candidate);
    if (!parsed.success) throw new MachineStateError(`Participante inválido na posição ${index}`);
    if (seen.has(parsed.data.id))
      throw new MachineStateError(`Participante duplicado: ${parsed.data.id}`);
    seen.add(parsed.data.id);
    return parsed.data;
  });
}

export function createMatchMachine<P>(config: MatchConfig<P>): MatchMachine<P> {
  const participants = validateConfig(config);
  const seating = participants.map((participant) => participant.id);
  const byId = new Map(participants.map((participant) => [participant.id, participant]));
  // Capturados na criação: mudar o `config` depois não altera a partida.
  const { id: matchId, seed } = config;
  // Cópia dos perfis feita já na criação: se não for clonável, falha antes de qualquer evento.
  const profiled = participants.map((participant, index) => {
    try {
      return {
        id: participant.id,
        profile: structuredClone(config.participants[index]?.profile) as P,
      };
    } catch {
      throw new MachineStateError(`O perfil do participante ${participant.id} não é clonável`);
    }
  });
  const clock = config.clock;
  const readClock = (): string => clock().toISOString();

  const createdAt = readClock();
  let rng = createRng(seed);
  const draw = drawCycle(seating, rng);
  // Tamanho de cada lista passada a `rng.pick`, em ordem. Com a semente, o sorteio e esta lista
  // dá para reconstruir o estado do RNG quando um `submit` falha no meio (ver `checkpoint`).
  const picks: number[] = [];
  const pick = <T>(items: readonly T[]): T => {
    const item = rng.pick(items);
    picks.push(items.length);
    return item;
  };

  const events: MatchEvent[] = [];
  const gifts: Record<ParticipantId, Gift> = {};
  const revealedTargets: ParticipantId[] = [];
  let turn: TurnState | null = null;
  let phase: Phase = "chooseGift";
  let requests: ActionRequest<P>[] = [];
  let requestCounter = 0;

  const source = (): ViewSource<P> => ({
    participants: profiled,
    cycle: draw.cycle,
    gifts,
    revealedTargets,
    turn,
  });

  const emit = (body: EventBody): void => {
    events.push({ ...body, seq: events.length + 1, at: readClock() } as MatchEvent);
  };

  const request = (participant: ParticipantId, view: PlayerView<P>): ActionRequest<P> => {
    requestCounter += 1;
    return { requestId: `r${requestCounter}`, participant, view };
  };

  const currentTurn = (): TurnState => {
    if (!turn) throw new MachineStateError("Não há turno aberto");
    return turn;
  };

  const currentRound = (): Round => {
    const round = ROUNDS[currentTurn().hints.length - 1];
    if (round === undefined) throw new MachineStateError("Rodada inválida");
    return round;
  };

  const askHint = (): void => {
    const { presenter } = currentTurn();
    phase = "giveHint";
    requests = [request(presenter, hintView(source(), presenter))];
  };

  const startTurn = (number: number, presenter: ParticipantId): void => {
    turn = {
      number,
      presenter,
      target: targetOf(draw.cycle, presenter),
      hints: [],
      guesses: [],
      roundHits: [],
    };
    emit({ type: "turn_started", turn: number, presenter });
    askHint();
  };

  // Valores já validados, guardados até o lote inteiro passar na validação.
  type Accepted = { request: ActionRequest<P>; value: unknown; meta: EventMeta | undefined };

  const contract = (req: ActionRequest<P>, message: string): PlayerContractError =>
    new PlayerContractError(`${req.view.action}: participante ${req.participant}: ${message}`);

  const validateValue = (req: ActionRequest<P>, value: unknown): unknown => {
    switch (req.view.action) {
      case "chooseGift": {
        if (!isRecord(value) || !hasOnlyKeys(value, ["name", "line"]))
          throw contract(req, "o presente deve ser { name, line }");
        if (!isFilled(value.name)) throw contract(req, "o nome do presente está vazio");
        if (!isFilled(value.line)) throw contract(req, "a frase do presente está vazia");
        return { name: value.name, line: value.line } satisfies ChooseGiftValue;
      }
      case "giveHint": {
        if (typeof value !== "string") throw contract(req, "a dica deve ser um texto");
        if (!isFilled(value)) throw contract(req, "a dica está vazia");
        if (!value.startsWith(HINT_PREFIX))
          throw contract(req, `a dica deve começar com "${HINT_PREFIX}"`);
        if ([...value].length > HINT_MAX_LENGTH)
          throw contract(req, `a dica passa de ${HINT_MAX_LENGTH} caracteres`);
        return value;
      }
      case "guess": {
        if (!isRecord(value) || !hasOnlyKeys(value, ["target", "quip"]))
          throw contract(req, "o palpite deve ser { target, quip? }");
        if (typeof value.target !== "string")
          throw contract(req, "o alvo do palpite deve ser um texto");
        if (value.quip !== undefined && !isFilled(value.quip))
          throw contract(req, "o comentário do palpite está vazio");
        return {
          target: value.target,
          ...(value.quip === undefined ? {} : { quip: value.quip }),
        } satisfies GuessValue;
      }
      case "thank": {
        if (typeof value !== "string") throw contract(req, "o agradecimento deve ser um texto");
        if (!isFilled(value)) throw contract(req, "o agradecimento está vazio");
        return value;
      }
    }
  };

  const validateBatch = (answers: readonly ActionAnswer[]): Accepted[] => {
    if (!Array.isArray(answers)) throw new MachineStateError("As respostas devem ser uma lista");
    const byRequest = new Map<string, ActionAnswer>();
    for (const answer of answers) {
      const requestId: unknown = isRecord(answer) ? answer.requestId : undefined;
      if (typeof requestId !== "string" || !requests.some((req) => req.requestId === requestId))
        throw new MachineStateError(`Resposta para um pedido desconhecido: ${String(requestId)}`);
      if (byRequest.has(requestId))
        throw new MachineStateError(`Resposta duplicada para o pedido ${requestId}`);
      byRequest.set(requestId, answer);
    }
    const missing = requests.filter((req) => !byRequest.has(req.requestId));
    if (missing.length > 0)
      throw new MachineStateError(
        `Lote incompleto: faltam respostas para ${missing.map((req) => req.requestId).join(", ")}`,
      );

    // A ordem dos pedidos é a dos assentos; a ordem das respostas não importa.
    return requests.map((req) => {
      const answer = byRequest.get(req.requestId) as ActionAnswer;
      if (!hasOnlyKeys(answer, ["requestId", "value", "meta"]))
        throw contract(req, "a resposta deve ser { requestId, value, meta? }");
      let meta: EventMeta | undefined;
      if (answer.meta !== undefined) {
        const parsed = eventMetaSchema.safeParse(answer.meta);
        if (!parsed.success) throw contract(req, "meta inválido");
        meta = parsed.data;
      }
      return { request: req, value: validateValue(req, answer.value), meta };
    });
  };

  const withMeta = (meta: EventMeta | undefined) => (meta === undefined ? {} : { meta });

  const applyGifts = (accepted: Accepted[]): void => {
    for (const { request: req, value, meta } of accepted) {
      const gift = value as ChooseGiftValue;
      gifts[req.participant] = gift;
      emit({ type: "gift_chosen", by: req.participant, gift: { ...gift }, ...withMeta(meta) });
    }
    startTurn(1, draw.firstPresenter);
  };

  const applyHint = (accepted: Accepted[]): void => {
    const state = currentTurn();
    const [answer] = accepted;
    if (!answer) throw new MachineStateError("Dica ausente");
    state.hints.push(answer.value as GiveHintValue);
    const round = currentRound();
    emit({
      type: "hint_given",
      turn: state.number,
      round,
      text: answer.value as GiveHintValue,
      ...withMeta(answer.meta),
    });
    phase = "guess";
    const src = source();
    requests = seating
      .filter((id) => id !== state.presenter)
      .map((id) => request(id, guessView(src, id)));
  };

  const fallbackMeta = (by: ParticipantId, meta: EventMeta | undefined): EventMeta => {
    if (meta) return { ...meta, fallback: true };
    const participant = byId.get(by);
    if (!participant) throw new MachineStateError(`Participante desconhecido: ${by}`);
    return {
      model: participant.model,
      provider: participant.provider,
      attempts: 1,
      fallback: true,
      latencyMs: 0,
    };
  };

  const applyGuesses = (accepted: Accepted[]): void => {
    const state = currentTurn();
    const round = currentRound();
    const candidates = validCandidates(seating, state.presenter, revealedTargets);
    let hits = 0;
    // `accepted` está na ordem dos assentos, então o RNG é consumido sempre na mesma ordem.
    for (const { request: req, value, meta } of accepted) {
      const guess = value as GuessValue;
      const valid = isValidGuess(candidates, guess.target);
      const target = valid ? guess.target : pick(candidates);
      const eventMeta = valid ? meta : fallbackMeta(req.participant, meta);
      state.guesses.push({ round, by: req.participant, target });
      if (target === state.target) hits += 1;
      emit({
        type: "guess_made",
        turn: state.number,
        round,
        by: req.participant,
        target,
        ...(guess.quip === undefined ? {} : { quip: guess.quip }),
        ...withMeta(eventMeta),
      });
    }
    const total = accepted.length;
    state.roundHits.push({ hits, total });
    emit({ type: "round_scored", turn: state.number, round, hits, total });

    if (hits < total && round < 3) {
      askHint();
      return;
    }
    emit({
      type: "friend_revealed",
      turn: state.number,
      presenter: state.presenter,
      target: state.target,
    });
    revealedTargets.push(state.target);
    emit({ type: "gift_delivered", turn: state.number, from: state.presenter, to: state.target });
    phase = "thank";
    requests = [request(state.target, thanksView(source(), state.target))];
  };

  const applyThanks = (accepted: Accepted[]): void => {
    const state = currentTurn();
    const [answer] = accepted;
    if (!answer) throw new MachineStateError("Agradecimento ausente");
    emit({
      type: "thanks_given",
      turn: state.number,
      by: state.target,
      to: state.presenter,
      text: answer.value as ThankValue,
      ...withMeta(answer.meta),
    });
    if (state.number < seating.length) {
      // O alvo revelado passa a ser o apresentador do próximo turno.
      startTurn(state.number + 1, state.target);
      return;
    }
    turn = null;
    requests = [];
    phase = "finished";
    emit({ type: "match_finished", scores: scoresFromEvents(seating, events) });
  };

  // Guarda o estado mutável antes de aplicar um lote e devolve a função que o restaura. Assim um
  // erro no meio do `submit` (por exemplo, o relógio falhando em `emit`) não deixa a partida pela
  // metade: as funções apply* só acrescentam a listas ou trocam referências, então basta guardar
  // tamanhos e referências.
  const checkpoint = (): (() => void) => {
    const saved = {
      events: events.length,
      gifts: { ...gifts },
      revealedTargets: revealedTargets.length,
      turn,
      hints: turn?.hints.length ?? 0,
      guesses: turn?.guesses.length ?? 0,
      roundHits: turn?.roundHits.length ?? 0,
      phase,
      requests,
      requestCounter,
      picks: picks.length,
    };
    return () => {
      events.length = saved.events;
      for (const id of Object.keys(gifts)) delete gifts[id];
      Object.assign(gifts, saved.gifts);
      revealedTargets.length = saved.revealedTargets;
      turn = saved.turn;
      if (turn) {
        turn.hints.length = saved.hints;
        turn.guesses.length = saved.guesses;
        turn.roundHits.length = saved.roundHits;
      }
      phase = saved.phase;
      requests = saved.requests;
      requestCounter = saved.requestCounter;
      if (picks.length !== saved.picks) {
        // O RNG não volta atrás: refaz o mesmo consumo desde a semente (`pick` usa `int`).
        picks.length = saved.picks;
        rng = createRng(seed);
        drawCycle(seating, rng);
        for (const size of picks) rng.int(size);
      }
    };
  };

  emit({ type: "match_started", participants: [...seating], firstPresenter: draw.firstPresenter });
  emit({ type: "draw_completed", cycle: [...draw.cycle] });
  {
    const src = source();
    requests = seating.map((id) => request(id, giftView(src, id)));
  }

  return {
    // Cópia profunda: quem chama nunca recebe os pedidos internos usados na validação.
    pending: () => structuredClone(requests),
    submit(answers) {
      if (phase === "finished") throw new MachineStateError("A partida já terminou");
      // Valida o lote inteiro antes de emitir qualquer evento.
      const accepted = validateBatch(answers);
      const apply = {
        chooseGift: applyGifts,
        giveHint: applyHint,
        guess: applyGuesses,
        thank: applyThanks,
      }[phase];
      // Tudo ou nada: se algo falhar ao aplicar o lote, a partida volta a como estava.
      const rollback = checkpoint();
      try {
        apply(accepted);
      } catch (error) {
        rollback();
        throw error;
      }
    },
    get events() {
      return structuredClone(events);
    },
    get finished() {
      return phase === "finished";
    },
    toMatch() {
      if (events[0]?.type !== "match_started")
        throw new MachineStateError("A partida ainda não começou");
      return parseMatch({
        id: matchId,
        schemaVersion: SCHEMA_VERSION,
        seed,
        createdAt,
        participants,
        events,
      });
    },
  };
}
