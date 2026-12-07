import { describe, expect, it } from "vitest";
import {
  giftView,
  guessView,
  hintView,
  thanksView,
  ViewError,
  type ViewSource,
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

const ids = ["a", "b", "c", "d", "e"];
function source(): ViewSource<{ secret: string; nested: { value: string } }> {
  return {
    participants: ids.map((id) => ({
      id,
      profile: { secret: `profile-${id}`, nested: { value: `nested-${id}` } },
    })),
    cycle: ["a", "c", "e", "b", "d"],
    gifts: Object.fromEntries(ids.map((id) => [id, { name: `gift-${id}`, line: `line-${id}` }])),
    revealedTargets: ["e"],
    turn: {
      presenter: "a",
      hints: ["hint-one", "hint-two"],
      guesses: ids.flatMap((id) => [
        { round: 1 as const, by: id, target: `old-${id}` },
        { round: 2 as const, by: id, target: `current-${id}` },
      ]),
      roundHits: [{ hits: 1, total: 4 }],
    },
  };
}
function keys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(keys);
  if (value !== null && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([key, item]) => [key, keys(item)]),
    );
  return typeof value;
}
const profile = { id: "string", profile: { nested: { value: "string" }, secret: "string" } };
const hits = { hits: "number", total: "number" };

describe("PlayerView", () => {
  it("expõe exatamente os campos permitidos, inclusive nos objetos internos", () => {
    const src = source();
    expect(keys(giftView(src, "a"))).toEqual({
      action: "string",
      participants: ids.map(() => "string"),
      self: profile,
      target: profile,
    });
    expect(keys(hintView(src, "a"))).toEqual({
      action: "string",
      previousHints: ["string", "string"],
      previousRoundHits: hits,
      round: "number",
      self: profile,
      target: profile,
    });
    expect(keys(guessView(src, "b"))).toEqual({
      action: "string",
      candidates: [profile, profile, profile],
      hints: ["string", "string"],
      ownPreviousGuesses: [{ round: "number", target: "string" }],
      ownTarget: profile,
      presenter: profile,
      previousRoundHits: hits,
      round: "number",
      self: profile,
    });
    expect(keys(thanksView(src, "c"))).toEqual({
      action: "string",
      gift: { line: "string", name: "string" },
      presenter: profile,
      self: profile,
    });
  });
  it("isola segredos em todas as ações e para cada participante", () => {
    for (const self of ids) {
      const src = source();
      const next = src.cycle[(src.cycle.indexOf(self) + 1) % src.cycle.length];
      const nextNext = src.cycle[(src.cycle.indexOf(self) + 2) % src.cycle.length];
      if (!next || !nextNext) throw new Error("ciclo incompleto");
      const giftData = giftView(src, self);
      expect(giftData.participants).toEqual(ids);
      expect(giftData.participants).not.toEqual(src.cycle);
      expect(giftData.target.id).toBe(next);
      const gift = JSON.stringify(giftData);
      expect(gift).toContain(`profile-${self}`);
      expect(gift).toContain(`profile-${next}`);
      for (const id of ids) {
        expect(gift).not.toContain(`gift-${id}`);
        if (id !== self && id !== next) expect(gift).not.toContain(`profile-${id}`);
      }
      const turn = src.turn;
      if (!turn) throw new Error("turno ausente");
      turn.presenter = self;
      const hintData = hintView(src, self);
      expect(hintData.target.id).toBe(next);
      const hint = JSON.stringify(hintData);
      expect(hint).toContain("hint-one");
      for (const id of ids) {
        expect(hint).not.toContain(`gift-${id}`);
        expect(hint).not.toContain(`old-${id}`);
        if (id !== self && id !== next) expect(hint).not.toContain(`profile-${id}`);
      }
      turn.presenter =
        src.cycle[(src.cycle.indexOf(self) + src.cycle.length - 1) % src.cycle.length] ?? "";
      const thanks = JSON.stringify(thanksView(src, self));
      expect(thanks).toContain(`gift-${turn.presenter}`);
      for (const id of ids) {
        if (id !== turn.presenter) expect(thanks).not.toContain(`gift-${id}`);
        if (id !== self && id !== turn.presenter) expect(thanks).not.toContain(`profile-${id}`);
      }
      src.revealedTargets = [nextNext];
      const view = guessView(src, self);
      expect(view.ownTarget.id).toBe(next);
      expect(JSON.stringify(view)).not.toContain(`profile-${nextNext}`);
      const candidates = validCandidates(ids, turn.presenter, src.revealedTargets);
      expect(view.candidates.map((p) => p.id)).toEqual(candidates);
      const guess = JSON.stringify(view);
      expect(guess).toContain(`profile-${self}`);
      expect(guess).toContain(`profile-${next}`);
      expect(guess).toContain(`profile-${turn.presenter}`);
      expect(guess).toContain("hint-two");
      expect(guess).toContain(`old-${self}`);
      for (const id of ids) {
        expect(guess).not.toContain(`gift-${id}`);
        expect(guess).not.toContain(`current-${id}`);
        if (id !== self) expect(guess).not.toContain(`old-${id}`);
        if (!candidates.includes(id) && id !== self && id !== next && id !== turn.presenter)
          expect(guess).not.toContain(`profile-${id}`);
      }
      for (const serialized of [gift, hint, guess, thanks])
        expect(serialized).not.toContain('"cycle"');
    }
  });
  it("calcula rodadas e copia o último resultado anunciado", () => {
    const src = source();
    const turn = src.turn;
    if (!turn) throw new Error("turno ausente");
    for (const n of [0, 1, 2]) {
      turn.hints = ["um", "dois"].slice(0, n);
      turn.roundHits = n
        ? [
            { hits: 0, total: 4 },
            { hits: 2, total: 4 },
          ]
        : [];
      expect(hintView(src, "a").round).toBe(n + 1);
      expect(hintView(src, "a").previousRoundHits).toEqual(n ? { hits: 2, total: 4 } : null);
    }
    for (const n of [1, 2, 3]) {
      turn.hints = ["um", "dois", "três"].slice(0, n);
      turn.roundHits = n === 1 ? [] : [{ hits: 2, total: 4 }];
      expect(guessView(src, "b").round).toBe(n);
      expect(guessView(src, "b").previousRoundHits).toEqual(n === 1 ? null : { hits: 2, total: 4 });
    }
    expectError(() => hintView(src, "a"), ViewError, /rodada inválida/);
    turn.hints = ["1", "2", "3", "4"];
    expectError(() => guessView(src, "b"), ViewError, /rodada inválida/);
    turn.hints = [];
    expectError(() => guessView(src, "b"), ViewError, /rodada inválida/);
  });
  it("gera dados independentes da fonte e clonáveis", () => {
    const src = source();
    const views = [
      giftView(src, "a"),
      hintView(src, "a"),
      guessView(src, "b"),
      thanksView(src, "c"),
    ];
    const saved = structuredClone(views);
    expect(structuredClone(views)).toEqual(views);
    const first = src.participants[0];
    const gift = src.gifts.a;
    if (!first || !gift) throw new Error("dados ausentes");
    first.profile.nested.value = "alterado";
    gift.name = "alterado";
    const turn = src.turn;
    if (!turn) throw new Error("turno ausente");
    (turn.hints as string[])[0] = "alterado";
    const result = turn.roundHits[0];
    const guess = turn.guesses.find((entry) => entry.by === "b" && entry.round === 1);
    if (!result || !guess) throw new Error("dados ausentes");
    result.hits = 99;
    guess.target = "alterado";
    expect(views).toEqual(saved);
  });
  it("rejeita participante desconhecido, turno ausente, papéis incorretos e presente ausente", () => {
    const src = source();
    for (const fn of [giftView, hintView, guessView, thanksView])
      expectError(
        () => fn(src, "desconhecido"),
        ViewError,
        /participante desconhecido desconhecido/,
      );
    expectError(() => hintView(src, "b"), ViewError, /participante b: não é o apresentador/);
    expectError(() => guessView(src, "a"), ViewError, /participante a: é o apresentador/);
    expectError(() => thanksView(src, "b"), ViewError, /não é o alvo do apresentador/);
    const missing = { ...src, gifts: {} };
    expectError(() => thanksView(missing, "c"), ViewError, /presente indisponível/);
    const closed = { ...src, turn: null };
    for (const fn of [hintView, guessView, thanksView])
      expectError(() => fn(closed, "a"), ViewError, /não há turno aberto/);
  });
});
