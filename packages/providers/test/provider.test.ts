import { describe, expect, expectTypeOf, it } from "vitest";
import {
  addUsage,
  type GenerateRequest,
  type GenerateResult,
  isRetryable,
  type LlmProvider,
  type Message,
  ProviderError,
  ProviderErrorKind,
  type Usage,
} from "../src/index.ts";

describe("tipos", () => {
  it("formato da interface", () => {
    expectTypeOf<LlmProvider>().toHaveProperty("id").toEqualTypeOf<string>();
    expectTypeOf<LlmProvider["generate"]>().toEqualTypeOf<
      (req: GenerateRequest) => Promise<GenerateResult>
    >();
    expectTypeOf<GenerateRequest["model"]>().toEqualTypeOf<string>();
    expectTypeOf<GenerateRequest["messages"]>().toEqualTypeOf<Message[]>();
    expectTypeOf<GenerateResult["text"]>().toEqualTypeOf<string>();
    expectTypeOf<Message["role"]>().toEqualTypeOf<"user" | "assistant">();
    expectTypeOf<GenerateRequest["schema"]>().toEqualTypeOf<Record<string, unknown> | undefined>();
    expectTypeOf<GenerateRequest["timeoutMs"]>().toEqualTypeOf<number>();
    expectTypeOf<GenerateResult["latencyMs"]>().toEqualTypeOf<number>();
    expectTypeOf<GenerateResult["json"]>().toEqualTypeOf<unknown>();
  });

  it("Usage tem a forma de EventMeta.usage", () => {
    type EventMetaUsage = { inputTokens: number; outputTokens: number; costUsd?: number };
    expectTypeOf<Usage>().toEqualTypeOf<EventMetaUsage>();
  });

  it("ProviderErrorKind", () => {
    expectTypeOf<ProviderErrorKind>().toEqualTypeOf<
      "timeout" | "rate_limit" | "auth" | "http" | "parse"
    >();
    expect(Object.values(ProviderErrorKind).sort()).toEqual([
      "auth",
      "http",
      "parse",
      "rate_limit",
      "timeout",
    ]);
  });
});

describe("ProviderError", () => {
  it("padrões de retryable por tipo", () => {
    expect(new ProviderError({ kind: "timeout" }).retryable).toBe(true);
    expect(new ProviderError({ kind: "rate_limit" }).retryable).toBe(true);
    expect(new ProviderError({ kind: "auth" }).retryable).toBe(false);
    expect(new ProviderError({ kind: "parse" }).retryable).toBe(true);
    expect(new ProviderError({ kind: "http" }).retryable).toBe(false);
    expect(new ProviderError({ kind: "http", status: 400 }).retryable).toBe(false);
    expect(new ProviderError({ kind: "http", status: 500 }).retryable).toBe(true);
    expect(new ProviderError({ kind: "http", status: 503 }).retryable).toBe(true);
  });

  it("retryable explícito prevalece", () => {
    expect(new ProviderError({ kind: "http", status: 400, retryable: true }).retryable).toBe(true);
    expect(new ProviderError({ kind: "timeout", retryable: false }).retryable).toBe(false);
    expect(new ProviderError({ kind: "auth", retryable: true }).retryable).toBe(true);
  });

  it("campos, nome e instanceof", () => {
    const cause = new Error("causa");
    const error = new ProviderError({
      kind: "rate_limit",
      status: 429,
      retryAfterMs: 2000,
      message: "devagar",
      cause,
    });
    expect(error).toBeInstanceOf(ProviderError);
    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe("ProviderError");
    expect(error.kind).toBe("rate_limit");
    expect(error.status).toBe(429);
    expect(error.retryAfterMs).toBe(2000);
    expect(error.message).toBe("devagar");
    expect(error.cause).toBe(cause);
  });

  it("guarda o usage da chamada que falhou", () => {
    const usage = { inputTokens: 5, outputTokens: 7, costUsd: 0.01 };
    expect(new ProviderError({ kind: "parse", usage }).usage).toEqual(usage);
    expect(new ProviderError({ kind: "parse" }).usage).toBeUndefined();
  });

  it("mensagem padrão em português", () => {
    expect(new ProviderError({ kind: "timeout" }).message).toMatch(/a tempo/);
    expect(new ProviderError({ kind: "auth" }).message).toMatch(/credencial/);
  });
});

describe("isRetryable", () => {
  it("só ProviderError repetível conta", () => {
    expect(isRetryable(new ProviderError({ kind: "timeout" }))).toBe(true);
    expect(isRetryable(new ProviderError({ kind: "auth" }))).toBe(false);
    expect(isRetryable(new Error("x"))).toBe(false);
    expect(isRetryable("timeout")).toBe(false);
    expect(isRetryable(null)).toBe(false);
    expect(isRetryable(undefined)).toBe(false);
    expect(isRetryable({ retryable: true })).toBe(false);
    expect(isRetryable(Object.assign(new Error("x"), { retryable: true }))).toBe(false);
  });
});

describe("addUsage", () => {
  it("soma custo quando ambos têm", () => {
    expect(
      addUsage(
        { inputTokens: 1, outputTokens: 2, costUsd: 0.5 },
        { inputTokens: 10, outputTokens: 20, costUsd: 0.25 },
      ),
    ).toEqual({ inputTokens: 11, outputTokens: 22, costUsd: 0.75 });
  });

  it("custo de um lado só", () => {
    expect(
      addUsage(
        { inputTokens: 1, outputTokens: 1, costUsd: 0.5 },
        { inputTokens: 1, outputTokens: 1 },
      ),
    ).toEqual({ inputTokens: 2, outputTokens: 2, costUsd: 0.5 });
    expect(
      addUsage(
        { inputTokens: 1, outputTokens: 1 },
        { inputTokens: 1, outputTokens: 1, costUsd: 0.5 },
      ),
    ).toEqual({ inputTokens: 2, outputTokens: 2, costUsd: 0.5 });
  });

  it("sem custo em nenhum: costUsd ausente", () => {
    const result = addUsage(
      { inputTokens: 1, outputTokens: 2 },
      { inputTokens: 3, outputTokens: 4 },
    );
    expect(result).toEqual({ inputTokens: 4, outputTokens: 6 });
    expect("costUsd" in result).toBe(false);
  });

  it("zeros e custo zero", () => {
    expect(
      addUsage(
        { inputTokens: 0, outputTokens: 0, costUsd: 0 },
        { inputTokens: 0, outputTokens: 0 },
      ),
    ).toEqual({ inputTokens: 0, outputTokens: 0, costUsd: 0 });
  });

  it("não altera os argumentos", () => {
    const a: Usage = { inputTokens: 1, outputTokens: 1, costUsd: 1 };
    addUsage(a, a);
    expect(a).toEqual({ inputTokens: 1, outputTokens: 1, costUsd: 1 });
  });
});
