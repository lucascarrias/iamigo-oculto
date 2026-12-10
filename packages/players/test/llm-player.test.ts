import {
  createRng,
  giftView,
  guessView,
  hintView,
  type MatchConfig,
  type MatchEvent,
  parseMatch,
  runMatch,
  thanksView,
} from "@iamigo/engine";
import {
  type GenerateRequest,
  type GenerateResult,
  type LlmProvider,
  ProviderError,
  type Usage,
} from "@iamigo/providers";
import { describe, expect, it } from "vitest";
import {
  correctionMessage,
  createLlmPlayer,
  DEFAULT_TIMEOUT_MS,
  EMERGENCY_GIFTS,
  EMERGENCY_HINTS,
  EMERGENCY_QUIPS,
  EMERGENCY_THANKS,
  giftPrompt,
  hintPrompt,
  type LlmPlayerOptions,
  type PlayerProfile,
  validateHint,
} from "../src/index.ts";
import { profiles, snapshotSource } from "./fixtures.ts";

const giftV = giftView(snapshotSource(0, 0), "claude");
const hintV = hintView(snapshotSource(0, 0), "gemini"); // alvo: kimi
const guessV = guessView(snapshotSource(1, 0), "mistral");
const thanksV = thanksView(snapshotSource(1, 1), "kimi");

const GOOD_HINT = "O meu amigo oculto adora uma trilha sonora espacial.";
const PROVIDER_LATENCY = 100;

type Step = GenerateResult | ProviderError | Error;

const result = (
  text: string,
  usage: Usage = { inputTokens: 10, outputTokens: 5 },
): GenerateResult => ({
  text,
  usage,
  latencyMs: PROVIDER_LATENCY,
});

// Relógio falso: cada chamada ao provedor avança 100 ms; cada espera avança o tempo pedido.
function harness(steps: Step[], overrides: Partial<LlmPlayerOptions> = {}) {
  let clock = 1_000;
  const requests: GenerateRequest[] = [];
  const delays: number[] = [];
  const queue = [...steps];
  const provider: LlmProvider = {
    id: "falso",
    async generate(req) {
      requests.push(structuredClone(req));
      clock += PROVIDER_LATENCY;
      const step = queue.shift();
      if (step === undefined) throw new Error("roteiro do provedor esgotado");
      if (step instanceof Error) throw step;
      return step;
    },
  };
  const player = createLlmPlayer({
    id: "gemini",
    provider,
    model: "modelo-x",
    fallbackSeed: "semente",
    sleep: async (ms) => {
      delays.push(ms);
      clock += ms;
    },
    now: () => clock,
    ...overrides,
  });
  return { player, requests, delays, remaining: () => queue.length };
}

const jitterOf = (seed: string, count: number): number[] => {
  const rng = createRng(`${seed}:backoff`);
  return Array.from({ length: count }, () => rng.int(250));
};

describe("createLlmPlayer: sucesso", () => {
  it("primeira tentativa: attempts 1, sem fallback, usage repassado e pedido completo", async () => {
    const { player, requests, delays } = harness([
      result(JSON.stringify({ hint: GOOD_HINT }), {
        inputTokens: 120,
        outputTokens: 30,
        costUsd: 0.002,
      }),
    ]);
    const answer = await player.giveHint(hintV);
    expect(answer).toEqual({
      value: GOOD_HINT,
      meta: {
        model: "modelo-x",
        provider: "falso",
        attempts: 1,
        fallback: false,
        usage: { inputTokens: 120, outputTokens: 30, costUsd: 0.002 },
        latencyMs: PROVIDER_LATENCY,
      },
    });
    const prompt = hintPrompt(hintV);
    expect(requests).toEqual([
      {
        model: "modelo-x",
        system: prompt.system,
        messages: [{ role: "user", content: prompt.user }],
        schema: prompt.schema,
        timeoutMs: DEFAULT_TIMEOUT_MS,
      },
    ]);
    expect(delays).toEqual([]);
  });

  it("usa o `json` do provedor quando ele vem pronto", async () => {
    const { player } = harness([
      {
        text: "",
        json: { name: "Um vinil", line: "Toca alto." },
        usage: { inputTokens: 1, outputTokens: 1 },
        latencyMs: 1,
      },
    ]);
    const answer = await player.chooseGift(giftV);
    expect(answer.value).toEqual({ name: "Um vinil", line: "Toca alto." });
  });

  it("o timeout padrão é de 180 s", () => {
    expect(DEFAULT_TIMEOUT_MS).toBe(180_000);
  });

  it("repassa timeoutMs configurado", async () => {
    const { player, requests } = harness([result('{"thanks": "Valeu!"}')], { timeoutMs: 5_000 });
    await player.thank(thanksV);
    expect(requests[0]?.timeoutMs).toBe(5_000);
  });
});

describe("createLlmPlayer: novas tentativas", () => {
  it("validação recusada e depois sucesso: correção, usage somado, attempts 2", async () => {
    const bad = JSON.stringify({ hint: "Meu amigo oculto é um mistério." });
    const { player, requests, delays } = harness([
      result(bad, { inputTokens: 100, outputTokens: 20, costUsd: 0.001 }),
      result(JSON.stringify({ hint: GOOD_HINT }), { inputTokens: 150, outputTokens: 25 }),
    ]);
    const answer = await player.giveHint(hintV);
    const [jitter] = jitterOf("semente:gemini:giveHint:0", 1);
    expect(delays).toEqual([500 + (jitter as number)]);
    expect(answer).toEqual({
      value: GOOD_HINT,
      meta: {
        model: "modelo-x",
        provider: "falso",
        attempts: 2,
        fallback: false,
        usage: { inputTokens: 250, outputTokens: 45, costUsd: 0.001 },
        latencyMs: 2 * PROVIDER_LATENCY + 500 + (jitter as number),
      },
    });
    const prompt = hintPrompt(hintV);
    const failure = validateHint(bad, hintV);
    if (failure.ok) throw new Error("a dica ruim deveria falhar");
    expect(requests[1]?.messages).toEqual([
      { role: "user", content: prompt.user },
      { role: "assistant", content: bad },
      { role: "user", content: correctionMessage(failure.error) },
    ]);
    expect(requests[1]?.messages[2]?.content).toBe(
      'Sua resposta anterior foi recusada: a dica deve começar exatamente com "O meu amigo oculto", sem nada antes. Responda de novo só com o JSON pedido.',
    );
  });

  it("a correção usa só a última resposta recusada", async () => {
    const { player, requests } = harness([
      result("nada de json"),
      result('{"hint": ""}'),
      result(JSON.stringify({ hint: GOOD_HINT })),
    ]);
    await player.giveHint(hintV);
    expect(requests[2]?.messages).toHaveLength(3);
    expect(requests[2]?.messages[1]?.content).toBe('{"hint": ""}');
    expect(requests[2]?.messages[2]?.content).toContain("a dica está vazia");
  });

  it("erro repetível e depois sucesso: backoff exato com jitter e piso do Retry-After", async () => {
    const { player, requests, delays } = harness([
      new ProviderError({ kind: "rate_limit", status: 429, retryAfterMs: 5_000 }),
      new ProviderError({ kind: "http", status: 503, retryAfterMs: 10 }),
      new ProviderError({ kind: "timeout" }),
      result('{"thanks": "Valeu!"}'),
    ]);
    const answer = await player.thank(thanksV);
    const [j1, j2, j3] = jitterOf("semente:gemini:thank:0", 3) as [number, number, number];
    // 1ª espera: 500 + jitter < 5000 → vale o Retry-After; 2ª: 1000 + jitter > 10.
    expect(delays).toEqual([5_000, 1_000 + j2, 2_000 + j3]);
    expect(j1).toBeLessThan(250);
    expect(answer.meta).toEqual({
      model: "modelo-x",
      provider: "falso",
      attempts: 4,
      fallback: false,
      usage: { inputTokens: 10, outputTokens: 5 },
      latencyMs: 4 * PROVIDER_LATENCY + 5_000 + 1_000 + j2 + 2_000 + j3,
    });
    // Erro do provedor não muda o pedido: as quatro chamadas são iguais.
    for (const req of requests) expect(req).toEqual(requests[0]);
  });

  it("jitter é determinístico e muda com a semente", async () => {
    const run = async (seed: string) => {
      const { player, delays } = harness(
        [new ProviderError({ kind: "timeout" }), result('{"thanks": "Valeu!"}')],
        { fallbackSeed: seed },
      );
      await player.thank(thanksV);
      return delays[0];
    };
    expect(await run("a")).toBe(await run("a"));
    const values = new Set(await Promise.all(["a", "b", "c", "d", "e"].map(run)));
    expect(values.size).toBeGreaterThan(1);
    for (const value of values) {
      expect(value).toBeGreaterThanOrEqual(500);
      expect(value).toBeLessThan(750);
    }
  });

  it("4 falhas → fala de emergência, attempts 4, usage das chamadas que falharam", async () => {
    const { player, requests, delays, remaining } = harness([
      result("isto não é json", { inputTokens: 100, outputTokens: 10, costUsd: 0.01 }),
      new ProviderError({
        kind: "parse",
        usage: { inputTokens: 200, outputTokens: 20, costUsd: 0.02 },
      }),
      new ProviderError({ kind: "timeout" }),
      result('{"hint": "Dica sem prefixo."}', { inputTokens: 300, outputTokens: 30 }),
      result(JSON.stringify({ hint: GOOD_HINT })), // nunca chamado
    ]);
    const answer = await player.giveHint(hintV);
    const seed = "semente:gemini:giveHint:0";
    const [j1, j2, j3] = jitterOf(seed, 3) as [number, number, number];
    expect(requests).toHaveLength(4);
    expect(remaining()).toBe(1);
    expect(delays).toEqual([500 + j1, 1_000 + j2, 2_000 + j3]);
    expect(answer).toEqual({
      value: createRng(seed).pick(EMERGENCY_HINTS),
      meta: {
        model: "modelo-x",
        provider: "falso",
        attempts: 4,
        fallback: true,
        usage: { inputTokens: 600, outputTokens: 60, costUsd: 0.03 },
        latencyMs: 4 * PROVIDER_LATENCY + 3_500 + j1 + j2 + j3,
      },
    });
  });

  it("sem tokens reportados, o meta sai sem usage", async () => {
    const { player } = harness(
      Array.from({ length: 4 }, () => new ProviderError({ kind: "timeout" })),
    );
    const answer = await player.thank(thanksV);
    expect(answer.meta?.fallback).toBe(true);
    expect(answer.meta?.attempts).toBe(4);
    expect(answer.meta).not.toHaveProperty("usage");
    expect(EMERGENCY_THANKS).toContain(answer.value);
  });

  it("maxRetries limita as tentativas e aceita só 0 a 3", async () => {
    const { player, requests, delays } = harness(
      [new ProviderError({ kind: "timeout" }), result('{"thanks": "Valeu!"}')],
      { maxRetries: 0 },
    );
    const answer = await player.thank(thanksV);
    expect(requests).toHaveLength(1);
    expect(delays).toEqual([]);
    expect(answer.meta).toMatchObject({ attempts: 1, fallback: true });
    for (const maxRetries of [-1, 4, 1.5])
      expect(() => harness([], { maxRetries })).toThrow(RangeError);
    expect(() => harness([], { timeoutMs: 0 })).toThrow(RangeError);
  });
});

describe("createLlmPlayer: erros que não são repetidos", () => {
  it("auth sobe (erro de configuração), mesmo depois de uma falha repetível", async () => {
    const auth = new ProviderError({ kind: "auth", status: 401 });
    const { player, requests, delays } = harness([
      new ProviderError({ kind: "timeout" }),
      auth,
      result('{"thanks": "Valeu!"}'),
    ]);
    await expect(player.thank(thanksV)).rejects.toBe(auth);
    expect(requests).toHaveLength(2);
    expect(delays).toHaveLength(1);
  });

  it("auth sobe mesmo marcado como repetível", async () => {
    const auth = new ProviderError({ kind: "auth", retryable: true });
    const { player } = harness([auth, result('{"thanks": "Valeu!"}')]);
    await expect(player.thank(thanksV)).rejects.toBe(auth);
  });

  it("http 4xx → fala de emergência sem novas tentativas", async () => {
    const { player, requests, delays } = harness([
      new ProviderError({ kind: "http", status: 400, usage: { inputTokens: 7, outputTokens: 0 } }),
      result('{"thanks": "Valeu!"}'),
    ]);
    const answer = await player.thank(thanksV);
    expect(requests).toHaveLength(1);
    expect(delays).toEqual([]);
    expect(answer).toEqual({
      value: createRng("semente:gemini:thank:0").pick(EMERGENCY_THANKS),
      meta: {
        model: "modelo-x",
        provider: "falso",
        attempts: 1,
        fallback: true,
        usage: { inputTokens: 7, outputTokens: 0 },
        latencyMs: PROVIDER_LATENCY,
      },
    });
  });

  it("erro que não é ProviderError sobe sem novas tentativas", async () => {
    const bug = new TypeError("bug no adaptador");
    const { player, requests } = harness([bug, result('{"thanks": "Valeu!"}')]);
    await expect(player.thank(thanksV)).rejects.toBe(bug);
    expect(requests).toHaveLength(1);
  });
});

describe("createLlmPlayer: emergência determinística", () => {
  const failing = () =>
    Array.from({ length: 4 }, () => new ProviderError({ kind: "timeout" }) as Step);

  it("palpite de emergência é um candidato sorteado com a semente, com comentário", async () => {
    const guessWith = async (seed: string) => {
      const { player } = harness(failing(), { fallbackSeed: seed, id: "mistral" });
      return player.guess(guessV);
    };
    const answer = await guessWith("semente");
    const rng = createRng("semente:mistral:guess:0");
    const target = rng.pick(guessV.candidates).id;
    expect(answer.value).toEqual({ target, quip: rng.pick(EMERGENCY_QUIPS) });
    expect(guessV.candidates.map((c) => c.id)).toContain(answer.value.target);
    expect(answer.meta?.fallback).toBe(true);
    // Mesma semente, mesmo palpite; sementes diferentes espalham o palpite.
    expect(await guessWith("semente")).toEqual(answer);
    const targets = new Set<string>();
    for (let i = 0; i < 20; i++) targets.add((await guessWith(`s${i}`)).value.target);
    expect(targets.size).toBeGreaterThan(1);
  });

  it("presente de emergência é um par do banco", async () => {
    const { player } = harness(failing(), { id: "claude" });
    const answer = await player.chooseGift(giftV);
    expect(answer.value).toEqual(createRng("semente:claude:chooseGift:0").pick(EMERGENCY_GIFTS));
  });

  it("o índice da chamada avança a cada pedido da mesma ação", async () => {
    // Precondição: as escolhas dos índices 0 e 1 são diferentes nesta semente.
    const first = createRng("semente:gemini:giveHint:0").pick(EMERGENCY_HINTS);
    const second = createRng("semente:gemini:giveHint:1").pick(EMERGENCY_HINTS);
    expect(first).not.toBe(second);

    const { player } = harness([...failing(), ...failing(), ...failing()]);
    expect((await player.giveHint(hintV)).value).toBe(first);
    expect((await player.giveHint(hintV)).value).toBe(second);
    // Outra ação tem contador próprio.
    expect((await player.thank(thanksV)).value).toBe(
      createRng("semente:gemini:thank:0").pick(EMERGENCY_THANKS),
    );
  });

  it("mesma semente e mesmas falhas ⇒ mesmas respostas", async () => {
    const run = async () => {
      const { player } = harness([...failing(), ...failing()]);
      return [await player.giveHint(hintV), await player.thank(thanksV)];
    };
    expect(await run()).toEqual(await run());
  });
});

describe("createLlmPlayer: o prompt da ação vai para o provedor", () => {
  it("presente usa o prompt do presente", async () => {
    const { player, requests } = harness([result('{"name": "Um vinil", "line": "Toca alto."}')], {
      id: "claude",
    });
    await player.chooseGift(giftV);
    const prompt = giftPrompt(giftV);
    expect(requests[0]?.system).toBe(prompt.system);
    expect(requests[0]?.messages).toEqual([{ role: "user", content: prompt.user }]);
  });
});

// ---------------------------------------------------------------------------------------------
// Integração com a engine: partida de 3 participantes, sem rede.

type Id = "claude" | "gemini" | "kimi";
const IDS: Id[] = ["claude", "gemini", "kimi"];

function matchConfig(): MatchConfig<PlayerProfile> {
  let reads = 0;
  return {
    id: "partida-llm",
    seed: "semente-llm",
    participants: IDS.map((id) => ({
      id,
      name: profiles[id].name,
      dossier: id,
      model: `modelo-${id}`,
      provider: "falso",
      profile: profiles[id],
    })),
    clock: () => new Date(Date.UTC(2026, 11, 24, 21, 0, reads++)),
  };
}

// Responde JSON válido conforme o schema pedido; no palpite, o primeiro candidato do prompt.
function validJson(req: GenerateRequest): string {
  const keys = Object.keys((req.schema?.properties ?? {}) as object);
  const user = req.messages[0]?.content ?? "";
  if (keys.includes("line")) return JSON.stringify({ name: "Um vinil", line: "Toca alto." });
  if (keys.includes("hint")) return JSON.stringify({ hint: "O meu amigo oculto é um mistério." });
  if (keys.includes("thanks")) return JSON.stringify({ thanks: "Valeu demais!" });
  const candidates = user.split("Candidatos (use o id no campo target):\n")[1] ?? "";
  const id = /^- ([^:\s]+):/m.exec(candidates)?.[1];
  return JSON.stringify({ target: id, quip: "Chute certeiro." });
}

// `failFor`: quem só recebe timeouts; `invalidFirst`: quem erra o formato na 1ª tentativa.
function smartProvider(failFor: Id | null, invalidFirst: Id | null): LlmProvider {
  const seen = new Set<string>();
  return {
    id: "falso",
    async generate(req) {
      const owner = IDS.find((id) => req.model === `modelo-${id}`);
      if (owner === failFor) throw new ProviderError({ kind: "timeout" });
      const key = `${req.model}:${req.messages[0]?.content}`;
      if (owner === invalidFirst && req.messages.length === 1 && !seen.has(key)) {
        seen.add(key);
        return result("ops, sem json");
      }
      return result(validJson(req));
    },
  };
}

function playMatch(failFor: Id | null, invalidFirst: Id | null) {
  const config = matchConfig();
  const provider = smartProvider(failFor, invalidFirst);
  let clock = 0;
  const players = IDS.map((id) =>
    createLlmPlayer({
      id,
      provider,
      model: `modelo-${id}`,
      fallbackSeed: config.seed,
      sleep: async () => {},
      now: () => clock++,
    }),
  );
  return runMatch({ ...config, players });
}

type PlayerEvent = Extract<
  MatchEvent,
  { type: "gift_chosen" | "hint_given" | "guess_made" | "thanks_given" }
>;
const PLAYER_EVENTS = new Set(["gift_chosen", "hint_given", "guess_made", "thanks_given"]);
const playerEvents = (events: readonly MatchEvent[]): PlayerEvent[] =>
  events.filter((event): event is PlayerEvent => PLAYER_EVENTS.has(event.type));

describe("createLlmPlayer com runMatch", () => {
  it("partida sem falhas: parseMatch aceita e todo evento de jogador tem meta", async () => {
    const match = await playMatch(null, null);
    const parsed = parseMatch(JSON.parse(JSON.stringify(match)));
    expect(parsed).toEqual(match);
    const events = playerEvents(match.events);
    expect(events.length).toBeGreaterThan(0);
    for (const event of events)
      expect(event.meta).toMatchObject({ provider: "falso", attempts: 1, fallback: false });
  });

  it("partida com falhas: emergência de um jogador e correção de outro", async () => {
    const match = await playMatch("kimi", "gemini");
    expect(parseMatch(JSON.parse(JSON.stringify(match)))).toEqual(match);
    const events = playerEvents(match.events);
    const metas = events.map((event) => event.meta);
    expect(metas.every((meta) => meta !== undefined)).toBe(true);
    expect(metas.some((meta) => meta?.fallback === true && meta.attempts === 4)).toBe(true);
    expect(metas.some((meta) => meta?.fallback === false && meta.attempts === 2)).toBe(true);
    for (const event of events) {
      const meta = event.meta;
      if (meta?.model === "modelo-kimi")
        expect(meta).toMatchObject({ fallback: true, attempts: 4 });
      if (meta?.model === "modelo-gemini")
        expect(meta).toMatchObject({ fallback: false, attempts: 2 });
      if (meta?.model === "modelo-claude")
        expect(meta).toMatchObject({ fallback: false, attempts: 1 });
    }
    // Mesma semente e mesmas falhas ⇒ partida idêntica.
    expect(await playMatch("kimi", "gemini")).toEqual(match);
  });
});
