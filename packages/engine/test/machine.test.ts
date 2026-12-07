import { describe, expect, it } from "vitest";
import {
  type ActionAnswer,
  type ActionRequest,
  createMatchMachine,
  createRng,
  drawCycle,
  type EventMeta,
  giftView,
  guessView,
  hintView,
  MachineStateError,
  type Match,
  type MatchConfig,
  type MatchEvent,
  type MatchMachine,
  type ParticipantId,
  PlayerContractError,
  parseMatch,
  type Round,
  targetOf,
  validCandidates,
} from "../src/index.ts";

// Confere a classe e o trecho da mensagem do erro lançado.
function expectError(
  fn: () => unknown,
  ErrorClass: new (...args: never[]) => Error,
  message: RegExp | string,
): void {
  let caught: unknown;
  try {
    fn();
  } catch (error) {
    caught = error;
  }
  expect(caught).toBeInstanceOf(ErrorClass);
  if (typeof message === "string") expect((caught as Error).message).toContain(message);
  else expect((caught as Error).message).toMatch(message);
}

type Profile = { secret: string };
const BASE = Date.UTC(2026, 11, 24, 21, 0, 0);
const iso = (seconds: number) => new Date(BASE + seconds * 1000).toISOString();

function makeConfig(n: number, seed = "semente", id = "partida-teste"): MatchConfig<Profile> {
  let reads = 0;
  return {
    id,
    seed,
    participants: Array.from({ length: n }, (_, i) => ({
      id: `p${i}`,
      name: `Jogador ${i}`,
      dossier: `dossie-${i}`,
      model: `modelo-${i}`,
      provider: "provedor",
      profile: { secret: `SENTINELA-${i}` },
    })),
    clock: () => {
      const date = new Date(BASE + reads * 1000);
      reads += 1;
      return date;
    },
  };
}

type GuessContext = {
  turn: number;
  round: Round;
  by: ParticipantId;
  seat: number;
  // Posição do palpiteiro no lote (ordem dos assentos, sem o apresentador).
  index: number;
  target: ParticipantId;
  candidates: ParticipantId[];
};
// Diz se o palpiteiro acerta nesta rodada; quem erra chuta o primeiro candidato errado.
type HitPolicy = (ctx: GuessContext) => boolean;
type Overrides = {
  guess?: (req: ActionRequest<Profile>, ctx: GuessContext) => ActionAnswer | undefined;
  meta?: EventMeta;
};

const allHit: HitPolicy = () => true;

function openTurn(machine: MatchMachine<Profile>): { turn: number; target: ParticipantId } {
  const events = machine.events;
  const cycle = events.find((e) => e.type === "draw_completed")?.cycle ?? [];
  const started = events.findLast((e) => e.type === "turn_started");
  if (started?.type !== "turn_started") throw new Error("turno ausente");
  return { turn: started.turn, target: targetOf(cycle, started.presenter) };
}

function answer(
  machine: MatchMachine<Profile>,
  seating: readonly ParticipantId[],
  req: ActionRequest<Profile>,
  hit: HitPolicy,
  overrides: Overrides = {},
): ActionAnswer {
  const meta = overrides.meta ? { meta: overrides.meta } : {};
  const view = req.view;
  switch (view.action) {
    case "chooseGift":
      return {
        requestId: req.requestId,
        value: { name: `presente de ${req.participant}`, line: `para ${view.target.id}` },
        ...meta,
      };
    case "giveHint":
      return {
        requestId: req.requestId,
        value: `O meu amigo oculto, dica ${view.round}`,
        ...meta,
      };
    case "guess": {
      const { turn, target } = openTurn(machine);
      const candidates = view.candidates.map((c) => c.id);
      const ctx: GuessContext = {
        turn,
        round: view.round,
        by: req.participant,
        seat: seating.indexOf(req.participant),
        index: machine.pending().findIndex((r) => r.requestId === req.requestId),
        target,
        candidates,
      };
      const custom = overrides.guess?.(req, ctx);
      if (custom) return custom;
      const wrong = candidates.find((c) => c !== target);
      const choice = hit(ctx) || wrong === undefined ? target : wrong;
      return { requestId: req.requestId, value: { target: choice }, ...meta };
    }
    case "thank":
      return { requestId: req.requestId, value: `Obrigado, ${view.presenter.id}!`, ...meta };
  }
}

function play(
  config: MatchConfig<Profile>,
  hit: HitPolicy,
  overrides: Overrides & { reverse?: boolean } = {},
): MatchMachine<Profile> {
  const machine = createMatchMachine(config);
  const seating = config.participants.map((p) => p.id);
  for (let guard = 0; !machine.finished; guard += 1) {
    if (guard > 1000) throw new Error("partida não terminou");
    const answers = machine.pending().map((req) => answer(machine, seating, req, hit, overrides));
    machine.submit(overrides.reverse ? answers.reverse() : answers);
  }
  return machine;
}

function types(events: readonly MatchEvent[]): string[] {
  return events.map((e) => e.type);
}

function ofType<T extends MatchEvent["type"]>(
  events: readonly MatchEvent[],
  type: T,
): Extract<MatchEvent, { type: T }>[] {
  return events.filter((e): e is Extract<MatchEvent, { type: T }> => e.type === type);
}

// Sequência esperada de tipos, dado em que rodada cada turno termina.
function expectedTypes(n: number, endRounds: readonly number[]): string[] {
  const result = ["match_started", "draw_completed", ...Array(n).fill("gift_chosen")];
  for (const end of endRounds) {
    result.push("turn_started");
    for (let r = 0; r < end; r += 1)
      result.push("hint_given", ...Array(n - 1).fill("guess_made"), "round_scored");
    result.push("friend_revealed", "gift_delivered", "thanks_given");
  }
  result.push("match_finished");
  return result;
}

describe("máquina de estados da partida", () => {
  it("joga uma partida de 3 com a sequência exata de eventos", () => {
    // Turno 1: termina na 2ª dica. Turno 2: 3 rodadas sem 100%. Turno 3: candidato único.
    const hit: HitPolicy = ({ turn, round, index }) => {
      if (turn === 1) return round === 2;
      if (turn === 2) return round === 3 && index === 0;
      return true;
    };
    const machine = play(makeConfig(3), hit);
    expect(types(machine.events)).toEqual([
      "match_started",
      "draw_completed",
      "gift_chosen",
      "gift_chosen",
      "gift_chosen",
      "turn_started",
      "hint_given",
      "guess_made",
      "guess_made",
      "round_scored",
      "hint_given",
      "guess_made",
      "guess_made",
      "round_scored",
      "friend_revealed",
      "gift_delivered",
      "thanks_given",
      "turn_started",
      "hint_given",
      "guess_made",
      "guess_made",
      "round_scored",
      "hint_given",
      "guess_made",
      "guess_made",
      "round_scored",
      "hint_given",
      "guess_made",
      "guess_made",
      "round_scored",
      "friend_revealed",
      "gift_delivered",
      "thanks_given",
      "turn_started",
      "hint_given",
      "guess_made",
      "guess_made",
      "round_scored",
      "friend_revealed",
      "gift_delivered",
      "thanks_given",
      "match_finished",
    ]);
    const scored = ofType(machine.events, "round_scored");
    expect(scored.map((e) => [e.turn, e.round, e.hits, e.total])).toEqual([
      [1, 1, 0, 2],
      [1, 2, 2, 2],
      [2, 1, 0, 2],
      [2, 2, 0, 2],
      [2, 3, 1, 2],
      [3, 1, 2, 2],
    ]);
    expect(machine.finished).toBe(true);
    expect(machine.pending()).toEqual([]);
    expect(parseMatch(machine.toMatch())).toEqual(machine.toMatch());
  });

  it("joga uma partida de 8 com fim na 1ª, na 2ª e na 3ª dica", () => {
    const hit: HitPolicy = ({ turn, round, seat }) => {
      if (turn === 2) return round === 2; // fim antecipado na 2ª dica
      if (turn === 3) return round === 3 && seat % 2 === 0; // 3 rodadas sem 100%
      // Turno 4: todos acertam em algum momento, mas nunca na mesma rodada.
      if (turn === 4) return round === 1 ? seat % 2 === 0 : round === 2 ? seat % 2 === 1 : true;
      return true; // fim na 1ª dica
    };
    const machine = play(makeConfig(8), hit);
    const events = machine.events;
    expect(types(events)).toEqual(expectedTypes(8, [1, 2, 3, 3, 1, 1, 1, 1]));
    const turn4 = ofType(events, "round_scored").filter((e) => e.turn === 4);
    expect(turn4.map((e) => e.hits < e.total)).toEqual([true, true, false]);
    expect(ofType(events, "round_scored").every((e) => e.total === 7)).toBe(true);
    expect(parseMatch(machine.toMatch()).events).toHaveLength(events.length);
  });

  it("tem n turnos, o alvo apresenta o turno seguinte e o ciclo fecha", () => {
    for (const n of [3, 5, 8, 12]) {
      const events = play(makeConfig(n, `ciclo-${n}`), allHit).events;
      const [started] = ofType(events, "match_started");
      const [draw] = ofType(events, "draw_completed");
      const turns = ofType(events, "turn_started");
      const reveals = ofType(events, "friend_revealed");
      expect(turns.map((t) => t.turn)).toEqual(Array.from({ length: n }, (_, i) => i + 1));
      expect(turns[0]?.presenter).toBe(started?.firstPresenter);
      expect(turns.map((t) => t.presenter)).toEqual(draw?.cycle);
      reveals.forEach((reveal, i) => {
        const next = turns[i + 1];
        expect(reveal.presenter).toBe(turns[i]?.presenter);
        if (next) expect(next.presenter).toBe(reveal.target);
      });
      expect(reveals.at(-1)?.target).toBe(started?.firstPresenter);
      expect(new Set(reveals.map((r) => r.target)).size).toBe(n);
      const delivered = ofType(events, "gift_delivered");
      const thanks = ofType(events, "thanks_given");
      expect(delivered.map((d) => [d.from, d.to])).toEqual(
        reveals.map((r) => [r.presenter, r.target]),
      );
      expect(thanks.map((t) => [t.by, t.to])).toEqual(reveals.map((r) => [r.target, r.presenter]));
    }
  });

  it("dá um único candidato no último turno, que ainda é jogado", () => {
    const machine = createMatchMachine(makeConfig(4, "ultimo"));
    const seating = ["p0", "p1", "p2", "p3"];
    let lastCandidates: string[][] = [];
    while (!machine.finished) {
      const pending = machine.pending();
      const guessViews = pending.flatMap((req) => (req.view.action === "guess" ? [req.view] : []));
      if (guessViews.length > 0)
        lastCandidates = guessViews.map((v) => v.candidates.map((c) => c.id));
      machine.submit(pending.map((req) => answer(machine, seating, req, allHit)));
    }
    const first = ofType(machine.events, "match_started")[0]?.firstPresenter;
    expect(lastCandidates).toHaveLength(3);
    for (const candidates of lastCandidates) expect(candidates).toEqual([first]);
    expect(ofType(machine.events, "turn_started")).toHaveLength(4);
  });

  it("numera seq de forma contígua e usa o relógio injetado", () => {
    const match = play(makeConfig(3), allHit).toMatch();
    expect(match.createdAt).toBe(iso(0));
    match.events.forEach((event, i) => {
      expect(event.seq).toBe(i + 1);
      expect(event.at).toBe(iso(i + 1));
    });
  });

  it("gera logs iguais para a mesma configuração e as mesmas respostas", () => {
    const run = () => {
      const fallback: Overrides["guess"] = (req, ctx) =>
        ctx.turn === 2 && ctx.seat === 1
          ? { requestId: req.requestId, value: { target: "zz" } }
          : undefined;
      return play(makeConfig(6, "repetir"), ({ round }) => round === 2, { guess: fallback });
    };
    expect(run().toMatch()).toEqual(run().toMatch());
    expect(play(makeConfig(6, "outra"), allHit).events).not.toEqual(
      play(makeConfig(6, "repetir"), allHit).events,
    );
  });

  it("emite presentes e palpites na ordem dos assentos mesmo com respostas invertidas", () => {
    const config = makeConfig(6, "invertido");
    const seating = config.participants.map((p) => p.id);
    const forward = play(makeConfig(6, "invertido"), ({ round }) => round === 2);
    const reversed = play(config, ({ round }) => round === 2, { reverse: true });
    expect(reversed.events).toEqual(forward.events);
    expect(ofType(reversed.events, "gift_chosen").map((e) => e.by)).toEqual(seating);
    for (const turn of ofType(reversed.events, "turn_started"))
      for (const round of [1, 2] as const) {
        const by = ofType(reversed.events, "guess_made")
          .filter((e) => e.turn === turn.turn && e.round === round)
          .map((e) => e.by);
        if (by.length > 0) expect(by).toEqual(seating.filter((id) => id !== turn.presenter));
      }
  });

  it("copia meta para os quatro eventos de LLM e omite quando não há meta", () => {
    const meta: EventMeta = {
      model: "modelo-x",
      provider: "provedor-x",
      attempts: 2,
      fallback: false,
      usage: { inputTokens: 10, outputTokens: 5, costUsd: 0.01 },
      latencyMs: 123,
    };
    const withMeta = play(makeConfig(3), allHit, { meta }).events;
    const llmTypes = ["gift_chosen", "hint_given", "guess_made", "thanks_given"];
    for (const event of withMeta) {
      if (llmTypes.includes(event.type)) expect(event).toHaveProperty("meta", meta);
      else expect(event).not.toHaveProperty("meta");
    }
    for (const event of play(makeConfig(3), allHit).events) expect("meta" in event).toBe(false);
  });

  it("troca palpite inválido por candidato sorteado com a semente e marca fallback", () => {
    const config = makeConfig(5, "fallback");
    const seating = config.participants.map((p) => p.id);
    const rng = createRng("fallback");
    const draw = drawCycle(seating, rng);
    const candidates = validCandidates(seating, draw.firstPresenter, []);
    // Nenhum outro consumo do RNG acontece antes do primeiro palpite inválido.
    const expected = [rng.pick(candidates), rng.pick(candidates)];
    const meta: EventMeta = {
      model: "modelo-y",
      provider: "provedor-y",
      attempts: 4,
      fallback: false,
      latencyMs: 7,
    };
    const guesser = seating.filter((id) => id !== draw.firstPresenter);
    const [g0, g1] = guesser;
    const machine = play(config, allHit, {
      guess: (req, ctx) => {
        if (ctx.turn !== 1 || ctx.round !== 1) return undefined;
        if (ctx.by === g0)
          return { requestId: req.requestId, value: { target: draw.firstPresenter, quip: "eu!" } };
        if (ctx.by === g1) return { requestId: req.requestId, value: { target: "fantasma" }, meta };
        return undefined;
      },
    });
    const first = ofType(machine.events, "guess_made").filter((e) => e.turn === 1 && e.round === 1);
    const e0 = first.find((e) => e.by === g0);
    const e1 = first.find((e) => e.by === g1);
    expect(e0?.target).toBe(expected[0]);
    expect(e0?.quip).toBe("eu!");
    const participant = config.participants.find((p) => p.id === g0);
    expect(e0?.meta).toEqual({
      model: participant?.model,
      provider: participant?.provider,
      attempts: 1,
      fallback: true,
      latencyMs: 0,
    });
    expect(e1?.target).toBe(expected[1]);
    expect(e1?.meta).toEqual({ ...meta, fallback: true });
    for (const e of first.filter((e) => e.by !== g0 && e.by !== g1))
      expect(e).not.toHaveProperty("meta");
    expect(parseMatch(machine.toMatch()).events).toHaveLength(machine.events.length);
  });

  it("monta as views com as funções de PlayerView e nunca serializa perfis", () => {
    const config = makeConfig(4, "views");
    const machine = createMatchMachine(config);
    const seating = config.participants.map((p) => p.id);
    const cycle = ofType(machine.events, "draw_completed")[0]?.cycle ?? [];
    const profiles = config.participants.map((p) => ({ id: p.id, profile: p.profile }));
    const src = {
      participants: profiles,
      cycle,
      gifts: {},
      revealedTargets: [],
      turn: null,
    };
    expect(machine.pending().map((r) => r.view)).toEqual(seating.map((id) => giftView(src, id)));
    expect(machine.pending().map((r) => r.participant)).toEqual(seating);
    machine.submit(machine.pending().map((req) => answer(machine, seating, req, allHit)));
    const presenter = cycle[0] ?? "";
    const gifts = Object.fromEntries(
      ofType(machine.events, "gift_chosen").map((e) => [e.by, e.gift]),
    );
    const turn = { presenter, hints: [], guesses: [], roundHits: [] };
    expect(machine.pending().map((r) => r.view)).toEqual([
      hintView({ ...src, gifts, turn }, presenter),
    ]);
    machine.submit(machine.pending().map((req) => answer(machine, seating, req, allHit)));
    const hinted = { ...turn, hints: ["O meu amigo oculto, dica 1"] };
    expect(machine.pending().map((r) => r.view)).toEqual(
      seating
        .filter((id) => id !== presenter)
        .map((id) => guessView({ ...src, gifts, turn: hinted }, id)),
    );
    const ids = machine.pending().map((r) => r.requestId);
    expect(new Set(ids).size).toBe(ids.length);
    while (!machine.finished)
      machine.submit(machine.pending().map((req) => answer(machine, seating, req, allHit)));
    expect(JSON.stringify(machine.toMatch())).not.toContain("SENTINELA");
    expect(JSON.stringify(machine.events)).not.toContain("SENTINELA");
  });

  it("não deixa quem chama alterar o estado pelos pedidos de pending()", () => {
    // Estraga tudo o que é alcançável a partir de um valor: campos, arrays e perfis.
    const vandalize = (value: unknown): void => {
      if (Array.isArray(value)) {
        value.forEach(vandalize);
        value.push("intruso");
        return;
      }
      if (value === null || typeof value !== "object") return;
      const record = value as Record<string, unknown>;
      for (const [key, item] of Object.entries(record)) {
        if (item !== null && typeof item === "object") vandalize(item);
        else if (typeof item === "string") record[key] = "c";
        else if (typeof item === "number") record[key] = 99;
      }
    };
    const hit: HitPolicy = ({ round, index }) => round === 2 || index === 0;
    const run = (mutate: boolean) => {
      const config = makeConfig(5, "mutacao");
      const seating = config.participants.map((p) => p.id);
      const machine = createMatchMachine(config);
      while (!machine.finished) {
        const answers = machine.pending().map((req) => answer(machine, seating, req, hit));
        if (mutate) {
          const handed = machine.pending();
          vandalize(handed);
        }
        machine.submit(answers);
      }
      return { events: machine.events, profiles: config.participants.map((p) => p.profile) };
    };
    const clean = run(false);
    const mutated = run(true);
    expect(mutated.events).toEqual(clean.events);
    expect(mutated.profiles).toEqual(clean.profiles);
  });

  it("calcula a pontuação final com todos os participantes", () => {
    const machine = play(makeConfig(4, "placar"), ({ round, seat }) => round === 1 && seat === 0);
    const [finished] = ofType(machine.events, "match_finished");
    expect(Object.keys(finished?.scores ?? {}).sort()).toEqual(["p0", "p1", "p2", "p3"]);
    expect(Object.values(finished?.scores ?? {}).some((v) => v === 0)).toBe(true);
  });
});

describe("contrato do jogador", () => {
  function atPhase(action: "chooseGift" | "giveHint" | "guess" | "thank") {
    const config = makeConfig(3, "contrato");
    const seating = config.participants.map((p) => p.id);
    const machine = createMatchMachine(config);
    while (machine.pending()[0]?.view.action !== action)
      machine.submit(machine.pending().map((req) => answer(machine, seating, req, allHit)));
    const valid = machine.pending().map((req) => answer(machine, seating, req, allHit));
    return { machine, valid };
  }

  const cases: [string, "chooseGift" | "giveHint" | "guess" | "thank", unknown, RegExp][] = [
    ["presente como texto", "chooseGift", "um livro", /chooseGift: participante p\d: o presente/],
    ["presente sem frase", "chooseGift", { name: "livro" }, /frase do presente está vazia/],
    ["presente com chave extra", "chooseGift", { name: "a", line: "b", x: 1 }, /o presente deve/],
    ["nome do presente vazio", "chooseGift", { name: "  ", line: "b" }, /nome do presente/],
    ["frase do presente vazia", "chooseGift", { name: "a", line: "" }, /frase do presente/],
    ["dica como número", "giveHint", 42, /a dica deve ser um texto/],
    ["dica vazia", "giveHint", "   ", /a dica está vazia/],
    ["dica sem prefixo", "giveHint", "Meu amigo oculto é legal", /deve começar com/],
    ["dica longa", "giveHint", `O meu amigo oculto ${"x".repeat(182)}`, /passa de 200 caracteres/],
    ["palpite como texto", "guess", "p1", /o palpite deve ser/],
    ["palpite com alvo numérico", "guess", { target: 1 }, /alvo do palpite/],
    ["palpite com comentário vazio", "guess", { target: "p1", quip: " " }, /comentário/],
    ["palpite com comentário nulo", "guess", { target: "p1", quip: null }, /comentário/],
    ["palpite com chave extra", "guess", { target: "p1", extra: 1 }, /o palpite deve ser/],
    ["agradecimento como objeto", "thank", { text: "oi" }, /agradecimento deve ser um texto/],
    ["agradecimento vazio", "thank", "", /agradecimento está vazio/],
  ];

  it.each(cases)("rejeita %s sem emitir eventos", (_name, action, value, message) => {
    const { machine, valid } = atPhase(action);
    const before = machine.events;
    const broken = valid.map((a, i) => (i === valid.length - 1 ? { ...a, value } : a));
    expectError(() => machine.submit(broken), PlayerContractError, message);
    expect(machine.events).toEqual(before);
    machine.submit(valid);
    expect(machine.events.length).toBeGreaterThan(before.length);
  });

  it("aceita dica com exatamente 200 caracteres", () => {
    const { machine, valid } = atPhase("giveHint");
    const text = `O meu amigo oculto ${"x".repeat(181)}`;
    expect([...text]).toHaveLength(200);
    machine.submit(valid.map((a) => ({ ...a, value: text })));
    expect(ofType(machine.events, "hint_given")[0]?.text).toBe(text);
  });

  it("rejeita meta inválido e chave extra na resposta", () => {
    const { machine, valid } = atPhase("chooseGift");
    const badMeta = valid.map((a, i) =>
      i === 0
        ? {
            ...a,
            meta: { model: "m", provider: "p", attempts: 5, fallback: false, latencyMs: 0 },
          }
        : a,
    );
    expectError(() => machine.submit(badMeta), PlayerContractError, /meta inválido/);
    const extra = valid.map((a, i) => (i === 0 ? { ...a, extra: true } : a));
    expectError(() => machine.submit(extra), PlayerContractError, /a resposta deve ser/);
  });
});

describe("erros de estado", () => {
  it("rejeita pedido desconhecido, lote parcial, duplicado e envio após o fim", () => {
    const config = makeConfig(3, "estado");
    const seating = config.participants.map((p) => p.id);
    const machine = createMatchMachine(config);
    const valid = machine.pending().map((req) => answer(machine, seating, req, allHit));
    const [a0, a1] = valid;
    if (!a0 || !a1) throw new Error("lote vazio");
    expectError(
      () => machine.submit([...valid.slice(1), { ...a0, requestId: "r999" }]),
      MachineStateError,
      /pedido desconhecido: r999/,
    );
    expectError(() => machine.submit(valid.slice(1)), MachineStateError, /Lote incompleto/);
    expectError(() => machine.submit([...valid, a1]), MachineStateError, /Resposta duplicada/);
    expectError(() => machine.submit([]), MachineStateError, /Lote incompleto/);
    expect(machine.events).toHaveLength(2);
    machine.submit(valid);
    // Um id de um lote já respondido não vale mais.
    expectError(() => machine.submit(valid), MachineStateError, /pedido desconhecido/);
    while (!machine.finished)
      machine.submit(machine.pending().map((req) => answer(machine, seating, req, allHit)));
    expectError(() => machine.submit([]), MachineStateError, /A partida já terminou/);
    expectError(() => machine.submit(valid), MachineStateError, /A partida já terminou/);
  });

  it("valida a configuração na criação", () => {
    expectError(() => createMatchMachine(makeConfig(2)), MachineStateError, /entre 3 e 12/);
    expectError(
      () => createMatchMachine(makeConfig(13)),
      MachineStateError,
      /entre 3 e 12 participantes/,
    );
    expectError(
      () => createMatchMachine(makeConfig(3, "s", "Partida X")),
      MachineStateError,
      /id da partida/,
    );
    const dup = makeConfig(3);
    expectError(
      () =>
        createMatchMachine({
          ...dup,
          participants: [...dup.participants.slice(0, 2), { ...dup.participants[0], id: "p0" }].map(
            (p) => ({ ...(p as (typeof dup.participants)[number]) }),
          ),
        }),
      MachineStateError,
      /Participante duplicado: p0/,
    );
    const empty = makeConfig(3);
    expectError(
      () =>
        createMatchMachine({
          ...empty,
          participants: empty.participants.map((p, i) => (i === 1 ? { ...p, name: "" } : p)),
        }),
      MachineStateError,
      /Participante inválido na posição 1/,
    );
    expect(createMatchMachine(makeConfig(12)).pending()).toHaveLength(12);
  });

  it("toMatch usa o id e a semente capturados na criação", () => {
    const config = makeConfig(3, "semente-original", "partida-original");
    const seating = config.participants.map((p) => p.id);
    const machine = createMatchMachine(config);
    config.id = "Id Inválido!";
    config.seed = "outra-semente";
    while (!machine.finished)
      machine.submit(machine.pending().map((req) => answer(machine, seating, req, allHit)));
    const match = machine.toMatch();
    expect(match.id).toBe("partida-original");
    expect(match.seed).toBe("semente-original");
    expect(parseMatch(match)).toEqual(match);
  });

  it("não lê os participantes do config depois da criação", () => {
    const play = (mutate: boolean) => {
      const config = makeConfig(3, "semente-perfis");
      const seating = config.participants.map((p) => p.id);
      const machine = createMatchMachine(config);
      if (mutate) {
        config.participants.forEach((p) => {
          p.id = "x";
          p.profile.secret = "alterado";
        });
        (config.participants as unknown[]).length = 0;
      }
      while (!machine.finished)
        machine.submit(machine.pending().map((req) => answer(machine, seating, req, allHit)));
      return machine;
    };
    const mutated = play(true);
    const plain = play(false);
    expect(mutated.events).toEqual(plain.events);
    const match = mutated.toMatch();
    expect(parseMatch(match)).toEqual(match);
    expect(match).toEqual(plain.toMatch());
  });

  it("falha na criação se o perfil não for clonável", () => {
    const config = makeConfig(3);
    const bad = {
      ...config,
      participants: config.participants.map((p, i) =>
        i === 1 ? { ...p, profile: { secret: () => 1 } as unknown as Profile } : p,
      ),
    };
    expectError(() => createMatchMachine(bad), MachineStateError, /perfil do participante p1/);
  });

  it("permite toMatch durante a partida", () => {
    const machine = createMatchMachine(makeConfig(3));
    const match = machine.toMatch();
    expect(match.events.map((e) => e.type)).toEqual(["match_started", "draw_completed"]);
    expect(match).not.toHaveProperty("participants.0.profile");
    expect(machine.finished).toBe(false);
  });
});

describe("submit atômico quando o relógio falha", () => {
  type Fault = "throw" | "invalid";
  const clockError = new Error("relógio quebrado");

  // Relógio que falha uma única vez na k-ésima leitura a partir de `failAt`. As leituras boas
  // feitas antes da falha avançam o relógio (ele não sabe que os eventos foram descartados), então
  // a partida retomada tem `at` deslocados: a comparação com a partida sem falha tira os `at`.
  function faultyConfig(n: number, seed: string) {
    const config = makeConfig(n, seed);
    const control = { reads: 0, countdown: 0, fault: "throw" as Fault };
    config.clock = () => {
      if (control.countdown > 0) {
        control.countdown -= 1;
        if (control.countdown === 0) {
          if (control.fault === "throw") throw clockError;
          return new Date(Number.NaN);
        }
      }
      const date = new Date(BASE + control.reads * 1000);
      control.reads += 1;
      return date;
    };
    const failAt = (k: number, fault: Fault) => {
      control.countdown = k;
      control.fault = fault;
    };
    return { config, control, failAt };
  }

  const N = 4;
  const SEED = "atomico";
  // Turno 1 vai até a 3ª dica; nos outros todos acertam.
  const hit: HitPolicy = ({ turn, round }) => turn !== 1 || round === 3;
  // O primeiro palpiteiro de cada rodada erra o formato do alvo, então o RNG é consumido sempre
  // que há mais de um candidato.
  const overrides: Overrides = {
    guess: (req, ctx) =>
      ctx.index === 0 && ctx.candidates.length > 1
        ? { requestId: req.requestId, value: { target: "fantasma" } }
        : undefined,
  };

  type Step = { name: string; at: (m: MatchMachine<Profile>) => boolean };
  const action = (m: MatchMachine<Profile>) => m.pending()[0]?.view;
  const turnOf = (m: MatchMachine<Profile>) => ofType(m.events, "turn_started").at(-1)?.turn;
  const steps: Step[] = [
    { name: "presentes", at: (m) => action(m)?.action === "chooseGift" },
    { name: "dica", at: (m) => action(m)?.action === "giveHint" },
    {
      name: "palpites com fallback sem fim de turno",
      at: (m) => {
        const view = action(m);
        return view?.action === "guess" && turnOf(m) === 1 && view.round === 1;
      },
    },
    {
      name: "palpites com fallback que revelam e entregam",
      at: (m) => {
        const view = action(m);
        return view?.action === "guess" && turnOf(m) === 1 && view.round === 3;
      },
    },
    { name: "agradecimento", at: (m) => action(m)?.action === "thank" },
    {
      name: "último agradecimento",
      at: (m) => action(m)?.action === "thank" && turnOf(m) === N,
    },
  ];

  function answersFor(machine: MatchMachine<Profile>, config: MatchConfig<Profile>) {
    const seating = config.participants.map((p) => p.id);
    return machine.pending().map((req) => answer(machine, seating, req, hit, overrides));
  }

  // Joga até o passo escolhido, sem submeter o lote dele.
  function reach(step: Step) {
    const faulty = faultyConfig(N, SEED);
    const machine = createMatchMachine(faulty.config);
    for (let guard = 0; !step.at(machine); guard += 1) {
      if (guard > 1000 || machine.finished) throw new Error(`passo ${step.name} não alcançado`);
      machine.submit(answersFor(machine, faulty.config));
    }
    return { ...faulty, machine };
  }

  const withoutAt = (match: Match) => ({
    ...match,
    events: match.events.map(({ at: _at, ...event }) => event),
  });

  const reference = play(faultyConfig(N, SEED).config, hit, overrides).toMatch();

  it("o cenário consome o RNG e chega ao fim", () => {
    const fallbacks = ofType(reference.events, "guess_made").filter((e) => e.meta?.fallback);
    expect(fallbacks.filter((e) => e.turn === 1).map((e) => e.round)).toEqual([1, 2, 3]);
    expect(ofType(reference.events, "match_finished")).toHaveLength(1);
  });

  // Continua a partida retomada lado a lado com uma partida sem falha que chegou ao mesmo passo e
  // recebeu as mesmas respostas: os pedidos (views e requestIds) têm de ser iguais a cada lote.
  function lockstep(
    step: Step,
    answers: readonly ActionAnswer[],
    machine: MatchMachine<Profile>,
    config: MatchConfig<Profile>,
  ): void {
    const control = reach(step);
    control.machine.submit(answers);
    for (let guard = 0; !control.machine.finished; guard += 1) {
      if (guard > 1000) throw new Error("partida de controle não terminou");
      expect(machine.finished).toBe(false);
      expect(machine.pending()).toEqual(control.machine.pending());
      machine.submit(answersFor(machine, config));
      control.machine.submit(answersFor(control.machine, control.config));
    }
    expect(machine.finished).toBe(true);
    expect(machine.pending()).toEqual([]);
    const resumed = machine.toMatch();
    expect(withoutAt(resumed)).toEqual(withoutAt(control.machine.toMatch()));
    expect(withoutAt(resumed)).toEqual(withoutAt(reference));
    // Os `at` continuam crescentes: só pulam as leituras perdidas na tentativa que falhou.
    const times = resumed.events.map((e) => Date.parse(e.at));
    expect(times.every((t, i) => i === 0 || t > (times[i - 1] ?? t))).toBe(true);
  }

  // Submete com a falha armada, confere que a partida ficou exatamente como antes e retoma.
  function failAndResume(
    step: Step,
    arm: (ctx: ReturnType<typeof reach>) => () => void,
    expectError: (caught: unknown) => void,
  ): void {
    const ctx = reach(step);
    const { machine, config } = ctx;
    const answers = answersFor(machine, config);
    const events = machine.events;
    const pending = machine.pending();
    const match = machine.toMatch();

    const disarm = arm(ctx);
    let caught: unknown;
    try {
      machine.submit(answers);
    } catch (error) {
      caught = error;
    } finally {
      disarm();
    }
    expectError(caught);

    expect(machine.events).toEqual(events);
    expect(machine.pending()).toEqual(pending);
    expect(machine.toMatch()).toEqual(match);
    expect(machine.finished).toBe(false);

    machine.submit(answers);
    lockstep(step, answers, machine, config);
  }

  it.each(
    steps.flatMap((step) =>
      (["throw", "invalid"] as const).map((fault) => ({ name: step.name, step, fault })),
    ),
  )("passo $name com falha $fault: volta ao estado anterior e retoma igual", ({ step, fault }) => {
    // Quantas leituras do relógio o passo faz numa partida sem falha.
    const probe = reach(step);
    const before = probe.control.reads;
    probe.machine.submit(answersFor(probe.machine, probe.config));
    const readsInStep = probe.control.reads - before;
    expect(readsInStep).toBeGreaterThan(0);

    for (let k = 1; k <= readsInStep; k += 1)
      failAndResume(
        step,
        ({ failAt }) => {
          failAt(k, fault);
          return () => failAt(0, fault);
        },
        (caught) => {
          if (fault === "throw") expect(caught).toBe(clockError);
          else expect(caught).toBeInstanceOf(RangeError);
        },
      );
  });

  // Falha sem relógio: `structuredClone` (usado pelas views ao copiar perfis) lança na k-ésima
  // chamada dentro do `submit`. Na dica, a falha no 2º palpiteiro vem depois de `request()` já ter
  // contado o pedido do 1º, então também cobre a restauração de `requestCounter`.
  const cloneError = new Error("clone quebrado");
  function spyClone(failOn: number) {
    const original = globalThis.structuredClone;
    const counter = { calls: 0 };
    globalThis.structuredClone = ((value: unknown, options?: StructuredSerializeOptions) => {
      counter.calls += 1;
      if (counter.calls === failOn) throw cloneError;
      return original(value, options);
    }) as typeof structuredClone;
    return { counter, restore: () => (globalThis.structuredClone = original) };
  }

  it.each(steps.map((step) => ({ name: step.name, step })))(
    "passo $name com falha fora do relógio: volta ao estado anterior e retoma igual",
    ({ step }) => {
      const probe = reach(step);
      const answers = answersFor(probe.machine, probe.config);
      const spy = spyClone(0);
      try {
        probe.machine.submit(answers);
      } finally {
        spy.restore();
      }
      const clonesInStep = spy.counter.calls;
      // O último agradecimento não monta views; os outros passos montam.
      if (step.name === "último agradecimento") expect(clonesInStep).toBe(0);
      else expect(clonesInStep).toBeGreaterThan(0);
      if (step.name === "dica") expect(clonesInStep).toBeGreaterThan(N);

      for (let k = 1; k <= clonesInStep; k += 1)
        failAndResume(
          step,
          () => spyClone(k).restore,
          (caught) => expect(caught).toBe(cloneError),
        );
    },
  );
});
