import { describe, expect, it } from "vitest";
import {
  createRng,
  drawCycle,
  type GuessValue,
  type Match,
  type MatchConfig,
  type MatchEvent,
  type ParticipantId,
  type Player,
  PlayerSetupError,
  parseMatch,
  runMatch,
  scoresFromEvents,
  targetOf,
  validCandidates,
} from "../src/index.ts";
import { createScriptedPlayer, type PlayerScript } from "../src/testing/index.ts";

type Profile = { secret: string };
const BASE = Date.UTC(2026, 11, 24, 21, 0, 0);

function makeConfig(n: number, seed = "semente-jogadores"): MatchConfig<Profile> {
  let reads = 0;
  return {
    id: "partida-jogadores",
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

const seatingOf = (config: MatchConfig<Profile>): ParticipantId[] =>
  config.participants.map((p) => p.id);

// O primeiro uso do RNG da partida é o sorteio, então o teste reproduz o ciclo pela semente.
const cycleOf = (config: MatchConfig<Profile>): ParticipantId[] =>
  drawCycle(seatingOf(config), createRng(config.seed)).cycle;

// `rounds`: em que dica o turno termina. `fullHit: false` faz a 3ª dica terminar sem 100%.
type TurnPlan = { rounds: 1 | 2 | 3; fullHit?: boolean };
type GuessContext = {
  turn: number;
  round: number;
  by: ParticipantId;
  presenter: ParticipantId;
  target: ParticipantId;
};
type GuessHook = (ctx: GuessContext) => GuessValue | undefined;

const hintText = (turn: number, round: number) =>
  `O meu amigo oculto, turno ${turn}, dica ${round}`;
const quipText = (by: ParticipantId, turn: number, round: number) =>
  `${by} no turno ${turn}, rodada ${round}`;

// Monta um roteiro fixo por jogador a partir do plano de cada turno. Nas dicas que não encerram
// o turno, o primeiro palpiteiro (na ordem dos assentos) chuta um candidato errado.
function buildScripts(
  config: MatchConfig<Profile>,
  plans: readonly TurnPlan[],
  hook?: GuessHook,
): Record<ParticipantId, PlayerScript> {
  const seating = seatingOf(config);
  const cycle = cycleOf(config);
  const scripts: Record<ParticipantId, Required<PlayerScript>> = {};
  for (const id of seating)
    scripts[id] = {
      gifts: [{ name: `presente de ${id}`, line: `para ${targetOf(cycle, id)}` }],
      hints: [],
      guesses: [],
      thanks: [],
    };
  const script = (id: ParticipantId) => scripts[id] as Required<PlayerScript>;

  const revealed: ParticipantId[] = [];
  cycle.forEach((presenter, index) => {
    const turn = index + 1;
    const target = targetOf(cycle, presenter);
    const plan = plans[index] ?? { rounds: 1 };
    const wrong = validCandidates(seating, presenter, revealed).find((c) => c !== target);
    const guessers = seating.filter((id) => id !== presenter);
    const misser = guessers[0];
    if (plan.rounds > 1 && wrong === undefined)
      throw new Error(`turno ${turn} só tem um candidato`);
    for (let round = 1; round <= plan.rounds; round += 1) {
      script(presenter).hints.push(hintText(turn, round));
      const miss = round < plan.rounds || plan.fullHit === false;
      for (const by of guessers) {
        const custom = hook?.({ turn, round, by, presenter, target });
        const choice = by === misser && miss && wrong !== undefined ? wrong : target;
        script(by).guesses.push(custom ?? { target: choice, quip: quipText(by, turn, round) });
      }
    }
    revealed.push(target);
    script(target).thanks.push(`Obrigado, ${presenter}!`);
  });
  return scripts;
}

function scriptedPlayers(
  config: MatchConfig<Profile>,
  scripts: Record<ParticipantId, PlayerScript>,
): Player<Profile>[] {
  return seatingOf(config).map((id) => createScriptedPlayer<Profile>(id, scripts[id] ?? {}));
}

function play(n: number, plans: readonly TurnPlan[], hook?: GuessHook): Promise<Match> {
  const config = makeConfig(n);
  return runMatch({
    ...config,
    players: scriptedPlayers(config, buildScripts(config, plans, hook)),
  });
}

function ofType<T extends MatchEvent["type"]>(
  events: readonly MatchEvent[],
  type: T,
): Extract<MatchEvent, { type: T }>[] {
  return events.filter((e): e is Extract<MatchEvent, { type: T }> => e.type === type);
}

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

// Conta as chamadas feitas a um jogador, sem mudar as respostas.
function counted(player: Player<Profile>, counter: { calls: number }): Player<Profile> {
  return {
    id: player.id,
    chooseGift: (view) => {
      counter.calls += 1;
      return player.chooseGift(view);
    },
    giveHint: (view) => {
      counter.calls += 1;
      return player.giveHint(view);
    },
    guess: (view) => {
      counter.calls += 1;
      return player.guess(view);
    },
    thank: (view) => {
      counter.calls += 1;
      return player.thank(view);
    },
  };
}

// Segura as respostas de um lote até todas as chamadas começarem e então as solta na ordem
// inversa. Se o lote não chega completo (chamadas em sequência), um timer solta o que houver
// e registra quantas chamadas tinham começado.
function createGate() {
  let held: (() => void)[] = [];
  let generation = 0;
  const batches: { size: number; started: number }[] = [];
  const release = (size: number, reverse: boolean) => {
    batches.push({ size, started: held.length });
    const queue = reverse ? held.reverse() : held;
    held = [];
    generation += 1;
    for (const resolve of queue) resolve();
  };
  return {
    batches,
    hold<T>(size: number, answer: Promise<T>): Promise<T> {
      return new Promise<T>((resolve) => {
        if (held.length === 0) {
          const mine = generation;
          setTimeout(() => {
            if (generation === mine && held.length > 0) release(size, false);
          }, 0);
        }
        held.push(() => resolve(answer));
        if (held.length === size) release(size, true);
      });
    },
  };
}

describe("runMatch com ScriptedPlayer", () => {
  it("joga uma partida completa de 8 só com respostas roteirizadas", async () => {
    const plans: TurnPlan[] = [
      { rounds: 1 },
      { rounds: 2 },
      { rounds: 3, fullHit: false },
      { rounds: 1 },
      { rounds: 2 },
      { rounds: 3 },
      { rounds: 1 },
      { rounds: 1 },
    ];
    const match = await play(8, plans);
    expect(match.events.map((e) => e.type)).toEqual(
      expectedTypes(
        8,
        plans.map((p) => p.rounds),
      ),
    );
    expect(parseMatch(match)).toEqual(match);
    expect(match.events.some((e) => "meta" in e)).toBe(false);

    const config = makeConfig(8);
    const cycle = cycleOf(config);
    expect(ofType(match.events, "turn_started").map((e) => e.presenter)).toEqual(cycle);
    expect(ofType(match.events, "hint_given").map((e) => e.text)).toEqual(
      plans.flatMap((plan, i) =>
        Array.from({ length: plan.rounds }, (_, r) => hintText(i + 1, r + 1)),
      ),
    );
    expect(ofType(match.events, "gift_chosen").map((e) => [e.by, e.gift.name])).toEqual(
      seatingOf(config).map((id) => [id, `presente de ${id}`]),
    );
    expect(ofType(match.events, "thanks_given").map((e) => e.text)).toEqual(
      cycle.map((presenter) => `Obrigado, ${presenter}!`),
    );
  });

  it("termina cada turno na 1ª dica quando todos acertam", async () => {
    const match = await play(8, []);
    expect(match.events.map((e) => e.type)).toEqual(expectedTypes(8, Array(8).fill(1)));
    const scored = ofType(match.events, "round_scored");
    expect(scored.every((e) => e.round === 1 && e.hits === 7 && e.total === 7)).toBe(true);
  });

  it("termina o turno na 2ª dica quando todos acertam nela", async () => {
    const match = await play(8, [{ rounds: 2 }]);
    const turn1 = ofType(match.events, "round_scored").filter((e) => e.turn === 1);
    expect(turn1.map((e) => [e.round, e.hits, e.total])).toEqual([
      [1, 6, 7],
      [2, 7, 7],
    ]);
    expect(match.events.map((e) => e.type)).toEqual(expectedTypes(8, [2, 1, 1, 1, 1, 1, 1, 1]));
  });

  it("joga as 3 dicas sem 100% e revela o alvo", async () => {
    const match = await play(8, [{ rounds: 3, fullHit: false }]);
    const turn1 = ofType(match.events, "round_scored").filter((e) => e.turn === 1);
    expect(turn1.map((e) => [e.round, e.hits, e.total])).toEqual([
      [1, 6, 7],
      [2, 6, 7],
      [3, 6, 7],
    ]);
    expect(match.events.map((e) => e.type)).toEqual(expectedTypes(8, [3, 1, 1, 1, 1, 1, 1, 1]));
    const [reveal] = ofType(match.events, "friend_revealed");
    const cycle = cycleOf(makeConfig(8));
    expect(reveal?.target).toBe(cycle[1]);
  });

  it('aceita o palpite em si mesmo ("acho que sou eu") como um palpite normal', async () => {
    const cycle = cycleOf(makeConfig(8));
    const target = cycle[1] as ParticipantId;
    const bystander = cycle[2] as ParticipantId;
    // Turno 1: o alvo e um terceiro chutam a si mesmos na 1ª dica; na 2ª todos acertam.
    const match = await play(8, [{ rounds: 2 }], ({ turn, round, by }) =>
      turn === 1 && round === 1 && (by === target || by === bystander)
        ? { target: by, quip: "acho que sou eu" }
        : undefined,
    );
    const round1 = ofType(match.events, "guess_made").filter((e) => e.turn === 1 && e.round === 1);
    const selfGuesses = round1.filter((e) => e.quip === "acho que sou eu");
    const seating = seatingOf(makeConfig(8));
    expect(selfGuesses.map((e) => [e.by, e.target])).toEqual(
      seating.filter((id) => id === target || id === bystander).map((id) => [id, id]),
    );
    // Palpite válido: não passa pelo fallback.
    expect(selfGuesses.every((e) => e.meta === undefined)).toBe(true);

    const revealIndex = match.events.findIndex((e) => e.type === "friend_revealed");
    const scores = scoresFromEvents(seating, match.events.slice(0, revealIndex + 1));
    expect(scores[target]).toBe(3); // o alvo acertou ao chutar a si mesmo na 1ª dica
    expect(scores[bystander]).toBe(2); // o terceiro errou na 1ª e acertou na 2ª
  });

  it("dá o mesmo resultado em duas execuções", async () => {
    const plans: TurnPlan[] = [{ rounds: 2 }, { rounds: 3, fullHit: false }, { rounds: 3 }];
    const first = await play(8, plans);
    const second = await play(8, plans);
    expect(second).toEqual(first);
    expect(JSON.stringify(second)).toBe(JSON.stringify(first));
  });
});

describe("runMatch: chamadas e erros", () => {
  it("rejeita com o erro do jogador cuja promessa falha", async () => {
    const config = makeConfig(5);
    const players = scriptedPlayers(config, buildScripts(config, []));
    const failure = new Error("falha do provedor");
    const index = 3;
    const original = players[index] as Player<Profile>;
    players[index] = { ...original, guess: () => Promise.reject(failure) };
    await expect(runMatch({ ...config, players })).rejects.toBe(failure);
  });

  it("chama o lote em paralelo e emite os eventos na ordem dos assentos", async () => {
    const n = 6;
    const plans: TurnPlan[] = [{ rounds: 2 }, { rounds: 3, fullHit: false }];
    const config = makeConfig(n);
    const scripts = buildScripts(config, plans);
    const reference = await runMatch({ ...config, players: scriptedPlayers(config, scripts) });

    const gatedConfig = makeConfig(n);
    const gate = createGate();
    const players = scriptedPlayers(gatedConfig, scripts).map(
      (player): Player<Profile> => ({
        ...player,
        chooseGift: (view) => gate.hold(n, player.chooseGift(view)),
        guess: (view) => gate.hold(n - 1, player.guess(view)),
      }),
    );
    const match = await runMatch({ ...gatedConfig, players });

    // Um lote de presentes + um lote de palpites por dica, todos iniciados antes de qualquer
    // resposta chegar.
    const hints = ofType(match.events, "hint_given").length;
    expect(gate.batches).toHaveLength(1 + hints);
    expect(gate.batches.every((b) => b.started === b.size)).toBe(true);

    // Respostas na ordem inversa não mudam nada: mesma partida, eventos nos assentos.
    expect(match).toEqual(reference);
    const seating = seatingOf(gatedConfig);
    expect(ofType(match.events, "gift_chosen").map((e) => [e.by, e.gift.name])).toEqual(
      seating.map((id) => [id, `presente de ${id}`]),
    );
    for (const hint of ofType(match.events, "hint_given")) {
      const batch = ofType(match.events, "guess_made").filter(
        (e) => e.turn === hint.turn && e.round === hint.round,
      );
      const presenter = ofType(match.events, "turn_started").find((e) => e.turn === hint.turn);
      expect(batch.map((e) => e.by)).toEqual(seating.filter((id) => id !== presenter?.presenter));
      expect(batch.every((e) => e.quip === quipText(e.by, hint.turn, hint.round))).toBe(true);
    }
  });

  describe("confere os jogadores antes de qualquer chamada", () => {
    const cases: [string, (players: Player<Profile>[]) => Player<Profile>[], RegExp][] = [
      ["falta um jogador", (players) => players.slice(1), /Participantes sem jogador: p0/],
      [
        "jogador duplicado",
        (players) => [...players, players[2] as Player<Profile>],
        /Jogador duplicado: p2/,
      ],
      [
        "jogador desconhecido",
        (players) => [...players, createScriptedPlayer<Profile>("intruso", {})],
        /Jogador intruso não é participante da partida/,
      ],
    ];
    for (const [name, change, message] of cases)
      it(name, async () => {
        const config = makeConfig(4);
        const counter = { calls: 0 };
        const players = change(
          scriptedPlayers(config, buildScripts(config, [])).map((p) => counted(p, counter)),
        );
        const run = runMatch({ ...config, players });
        await expect(run).rejects.toThrow(PlayerSetupError);
        await expect(run).rejects.toThrow(message);
        expect(counter.calls).toBe(0);
      });
  });
});
