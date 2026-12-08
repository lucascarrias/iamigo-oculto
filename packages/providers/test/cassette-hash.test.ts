/// <reference types="node" />
// Falha do hash (Web Crypto) durante a gravação: o erro do hash sobe, nada é gravado e não há
// rejeição não tratada enquanto o provedor ainda está respondendo.
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createMemoryCassetteStore,
  type GenerateRequest,
  type GenerateResult,
  type LlmProvider,
  ProviderError,
  withCassette,
} from "../src/index.ts";

type Deferred<T> = {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason: unknown) => void;
};

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const request: GenerateRequest = {
  model: "modelo-a",
  system: "Você é um jogador de amigo oculto.",
  messages: [{ role: "user", content: "Dê uma dica." }],
  timeoutMs: 30_000,
};

const ok: GenerateResult = { text: "ok", usage: { inputTokens: 1, outputTokens: 1 }, latencyMs: 1 };

/** Espera uma volta do laço de eventos: o Node só acusa rejeição não tratada depois disso. */
const nextMacrotask = () => new Promise<void>((resolve) => setImmediate(resolve));

const settlements: [string, (result: Deferred<GenerateResult>) => void][] = [
  ["provedor responde", (result) => result.resolve(ok)],
  [
    "provedor lança ProviderError",
    (result) => result.reject(new ProviderError({ kind: "timeout" })),
  ],
  ["provedor lança outro erro", (result) => result.reject(new TypeError("bug"))],
];

describe("hash falha durante a gravação", () => {
  const unhandled: unknown[] = [];
  const onUnhandled = (reason: unknown) => {
    unhandled.push(reason);
  };

  afterEach(() => {
    process.off("unhandledRejection", onUnhandled);
    vi.restoreAllMocks();
    unhandled.length = 0;
  });

  for (const [name, settle] of settlements) {
    it(`${name}: sobe o erro do hash, sem rejeição não tratada e sem gravar`, async () => {
      process.on("unhandledRejection", onUnhandled);
      const hashError = new Error("hash falhou");
      const digest = deferred<ArrayBuffer>();
      vi.spyOn(crypto.subtle, "digest").mockReturnValue(digest.promise);

      const providerResult = deferred<GenerateResult>();
      let calls = 0;
      const provider: LlmProvider = {
        id: "fake",
        generate() {
          calls += 1;
          return providerResult.promise;
        },
      };
      const store = createMemoryCassetteStore();
      const recorder = withCassette(provider, { mode: "record", store });

      const pending = recorder.generate(request);
      const outcome = pending.then(
        () => ({ ok: true as const }),
        (error: unknown) => ({ ok: false as const, error }),
      );
      expect(calls).toBe(1);

      // O digest falha enquanto o provedor ainda não respondeu.
      digest.reject(hashError);
      await nextMacrotask();
      await nextMacrotask();
      expect(unhandled).toEqual([]);

      settle(providerResult);
      const result = await outcome;
      expect(result).toEqual({ ok: false, error: hashError });
      await nextMacrotask();
      expect(unhandled).toEqual([]);
      expect(store.content).toBeUndefined();
      expect(store.writes).toBe(0);
    });
  }
});
