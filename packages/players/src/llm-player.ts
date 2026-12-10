import {
  type Answer,
  createRng,
  type EventMeta,
  type Gift,
  type GiftView,
  type GuessValue,
  type GuessView,
  type HintView,
  type ParticipantId,
  type Player,
  type Rng,
  type ThanksView,
} from "@iamigo/engine";
import {
  addUsage,
  type LlmProvider,
  type Message,
  ProviderError,
  type Usage,
} from "@iamigo/providers";
import {
  EMERGENCY_GIFTS,
  EMERGENCY_HINTS,
  EMERGENCY_QUIPS,
  EMERGENCY_THANKS,
} from "./emergency.ts";
import type { PlayerProfile } from "./profile.ts";
import type { Prompt } from "./prompts/format.ts";
import { giftPrompt } from "./prompts/gift.ts";
import { guessPrompt } from "./prompts/guess.ts";
import { hintPrompt } from "./prompts/hint.ts";
import { thanksPrompt } from "./prompts/thanks.ts";
import {
  type ModelOutput,
  type Validation,
  type ValidationFailure,
  validateGift,
  validateGuess,
  validateHint,
  validateThanks,
} from "./validate.ts";

// Jogador de LLM (SPEC §6.1 e §8): monta o prompt da ação, chama o provedor, valida a resposta
// e, se der errado, tenta de novo com backoff. Esgotadas as tentativas, entrega uma fala de
// emergência sorteada com a semente, com `meta.fallback = true`.
//
// Fluxo de falhas:
// - resposta recusada pela validação → nova tentativa com a correção (a resposta anterior e a
//   mensagem do validador, nada além);
// - `ProviderError` repetível (timeout, rate_limit, parse, 5xx) → nova tentativa, mesmo pedido;
// - `ProviderError` de `auth` → o erro sobe: é erro de configuração (chave errada), e a partida
//   tem de parar em vez de virar uma sequência de falas de emergência;
// - outro `ProviderError` não repetível (ex.: HTTP 4xx) → fala de emergência, sem novas tentativas;
// - qualquer outro erro (bug, cassete sem a gravação) → sobe sem tratamento.

export type LlmPlayerOptions = {
  id: ParticipantId;
  provider: LlmProvider;
  model: string;
  /** Semente das escolhas de emergência e do jitter; o CLI passa a semente da partida. */
  fallbackSeed: string;
  /** Tempo máximo de cada chamada, repassado ao provedor. Padrão: 180 s. */
  timeoutMs?: number;
  /** Novas tentativas depois da primeira (0 a 3). Padrão: 3, ou seja, até 4 chamadas. */
  maxRetries?: number;
  /** Espera do backoff. Padrão: `setTimeout`. */
  sleep?: (ms: number) => Promise<void>;
  /** Relógio em ms para `latencyMs`. Padrão: `performance.now`. */
  now?: () => number;
};

export const DEFAULT_TIMEOUT_MS = 180_000;
export const DEFAULT_MAX_RETRIES = 3;
/** `EventMeta.attempts` vai até 4 (SPEC §7), então no máximo 3 novas tentativas. */
export const MAX_RETRIES_LIMIT = 3;
/** Espera antes da nova tentativa n (1..3): `500 × 2^(n-1)` ms + jitter em [0, 250). */
export const BACKOFF_BASE_MS = 500;
export const BACKOFF_JITTER_MS = 250;

type Action = "chooseGift" | "giveHint" | "guess" | "thank";

/** Mensagem de correção enviada depois de uma resposta recusada pela validação. */
export function correctionMessage(failure: ValidationFailure): string {
  return `Sua resposta anterior foi recusada: ${failure.message}. Responda de novo só com o JSON pedido.`;
}

/**
 * Espera antes da nova tentativa `retry` (1, 2 ou 3): base exponencial mais jitter tirado do
 * `rng`; o `Retry-After` do provedor, quando houver, vale como piso.
 */
export function backoffDelay(retry: number, rng: Rng, retryAfterMs?: number): number {
  const delay = BACKOFF_BASE_MS * 2 ** (retry - 1) + rng.int(BACKOFF_JITTER_MS);
  return retryAfterMs === undefined ? delay : Math.max(delay, retryAfterMs);
}

/** Chave das escolhas de emergência: `${fallbackSeed}:${id}:${action}:${callIndex}`. */
export function emergencySeed(
  fallbackSeed: string,
  id: ParticipantId,
  action: Action,
  callIndex: number,
): string {
  return `${fallbackSeed}:${id}:${action}:${callIndex}`;
}

/** Presente de emergência: um par `{ name, line }` do banco. */
export function emergencyGift(rng: Rng): Gift {
  const gift = rng.pick(EMERGENCY_GIFTS);
  return { name: gift.name, line: gift.line };
}

/**
 * Dica de emergência. Só entram as falas que passam na validação da dica com a view (sem nome
 * nem apelido do alvo); com os dossiês do repositório, todas passam.
 */
export function emergencyHint(rng: Rng, view: HintView<PlayerProfile>): string {
  const safe = EMERGENCY_HINTS.filter(
    (line) => validateHint({ text: "", json: { hint: line } }, view).ok,
  );
  return rng.pick(safe.length > 0 ? safe : EMERGENCY_HINTS);
}

/** Palpite de emergência (SPEC §8): candidato sorteado com a semente e um comentário do banco. */
export function emergencyGuess(rng: Rng, view: GuessView<PlayerProfile>): GuessValue {
  const target = rng.pick(view.candidates).id;
  return { target, quip: rng.pick(EMERGENCY_QUIPS) };
}

export function emergencyThanks(rng: Rng): string {
  return rng.pick(EMERGENCY_THANKS);
}

const defaultSleep = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

const defaultNow = (): number => performance.now();

const ZERO_USAGE: Usage = { inputTokens: 0, outputTokens: 0 };

export function createLlmPlayer(options: LlmPlayerOptions): Player<PlayerProfile> {
  const {
    id,
    provider,
    model,
    fallbackSeed,
    timeoutMs = DEFAULT_TIMEOUT_MS,
    maxRetries = DEFAULT_MAX_RETRIES,
    sleep = defaultSleep,
    now = defaultNow,
  } = options;
  if (!Number.isInteger(maxRetries) || maxRetries < 0 || maxRetries > MAX_RETRIES_LIMIT)
    throw new RangeError(`maxRetries deve ser um inteiro de 0 a ${MAX_RETRIES_LIMIT}`);
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0)
    throw new RangeError("timeoutMs deve ser um número positivo");

  // Quantas vezes cada ação já foi pedida a este jogador: deixa as escolhas de emergência
  // determinísticas por partida.
  const calls: Record<Action, number> = { chooseGift: 0, giveHint: 0, guess: 0, thank: 0 };

  async function play<T>(
    action: Action,
    prompt: Prompt,
    validate: (output: ModelOutput) => Validation<T>,
    emergency: (rng: Rng) => T,
  ): Promise<Answer<T>> {
    const start = now();
    const seed = emergencySeed(fallbackSeed, id, action, calls[action]);
    calls[action] += 1;
    // Jitter num fluxo separado: o sorteio da emergência não depende de quantas esperas houve.
    const jitter = createRng(`${seed}:backoff`);
    const firstTurn: Message = { role: "user", content: prompt.user };
    let messages: Message[] = [firstTurn];
    let usage: Usage | undefined;
    let attempts = 0;
    let retryAfterMs: number | undefined;

    const answer = (value: T, fallback: boolean): Answer<T> => {
      const meta: EventMeta = {
        model,
        provider: provider.id,
        attempts,
        fallback,
        ...(usage === undefined ? {} : { usage }),
        latencyMs: Math.max(0, now() - start),
      };
      return { value, meta };
    };
    const count = (spent: Usage): void => {
      usage = addUsage(usage ?? ZERO_USAGE, spent);
    };

    for (let attempt = 1; attempt <= maxRetries + 1; attempt++) {
      if (attempt > 1) await sleep(backoffDelay(attempt - 1, jitter, retryAfterMs));
      attempts = attempt;
      retryAfterMs = undefined;
      let result: Awaited<ReturnType<LlmProvider["generate"]>>;
      try {
        result = await provider.generate({
          model,
          system: prompt.system,
          messages: [...messages],
          schema: prompt.schema,
          timeoutMs,
        });
      } catch (error) {
        if (!(error instanceof ProviderError)) throw error;
        if (error.usage !== undefined) count(error.usage);
        if (error.kind === "auth") throw error;
        if (!error.retryable) break;
        retryAfterMs = error.retryAfterMs;
        continue;
      }
      count(result.usage);
      const checked = validate(result);
      if (checked.ok) return answer(checked.value, false);
      const raw =
        result.text.length === 0 && result.json !== undefined
          ? JSON.stringify(result.json)
          : result.text;
      messages = [
        firstTurn,
        { role: "assistant", content: raw },
        { role: "user", content: correctionMessage(checked.error) },
      ];
    }
    return answer(emergency(createRng(seed)), true);
  }

  return {
    id,
    chooseGift: (view: GiftView<PlayerProfile>) =>
      play("chooseGift", giftPrompt(view), (output) => validateGift(output, view), emergencyGift),
    giveHint: (view: HintView<PlayerProfile>) =>
      play(
        "giveHint",
        hintPrompt(view),
        (output) => validateHint(output, view),
        (rng) => emergencyHint(rng, view),
      ),
    guess: (view: GuessView<PlayerProfile>) =>
      play(
        "guess",
        guessPrompt(view),
        (output) => validateGuess(output, view),
        (rng) => emergencyGuess(rng, view),
      ),
    thank: (view: ThanksView<PlayerProfile>) =>
      play("thank", thanksPrompt(view), (output) => validateThanks(output, view), emergencyThanks),
  };
}
