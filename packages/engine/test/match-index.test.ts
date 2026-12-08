import { describe, expect, it } from "vitest";
import { MatchValidationError, matchIdSchema, parseMatchIndex } from "../src/index.ts";

const entry = (id = "partida-1") => ({
  id,
  createdAt: "2026-11-25T12:00:00.000Z",
  participants: [
    { id: "a", name: "A", color: "#F3CF63" },
    { id: "b", name: "B" },
  ],
});
const index = () => ({ version: 1, matches: [entry("nova"), entry("antiga")] });

describe("parseMatchIndex", () => {
  it("aceita um índice válido, inclusive vazio", () => {
    expect(parseMatchIndex(index()).matches).toHaveLength(2);
    expect(parseMatchIndex({ version: 1, matches: [] }).matches).toEqual([]);
  });

  it('reserva o id "index" no índice e na partida', () => {
    expect(() => parseMatchIndex({ version: 1, matches: [entry("index")] })).toThrow(/reservado/);
    expect(parseMatchIndex({ version: 1, matches: [entry("index-2")] }).matches).toHaveLength(1);
    expect(matchIdSchema.safeParse("index").success).toBe(false);
  });

  it("rejeita versão diferente de 1", () => {
    expect(() => parseMatchIndex({ ...index(), version: 2 })).toThrow(MatchValidationError);
  });

  it("rejeita chaves desconhecidas (raiz, partida e participante)", () => {
    expect(() => parseMatchIndex({ ...index(), extra: 1 })).toThrow(MatchValidationError);
    expect(() => parseMatchIndex({ version: 1, matches: [{ ...entry(), extra: 1 }] })).toThrow(
      MatchValidationError,
    );
    expect(() =>
      parseMatchIndex({
        version: 1,
        matches: [{ ...entry(), participants: [{ id: "a", name: "A", model: "x" }] }],
      }),
    ).toThrow(MatchValidationError);
  });

  it.each(["", "Maiusculo", "-comeca", "../x", "a/b", "a b"])("rejeita id inválido %j", (id) => {
    expect(() => parseMatchIndex({ version: 1, matches: [entry(id)] })).toThrow(
      MatchValidationError,
    );
  });

  it("exige createdAt ISO em UTC", () => {
    for (const createdAt of ["ontem", "2026-11-25", "2026-11-25T12:00:00-03:00"])
      expect(() => parseMatchIndex({ version: 1, matches: [{ ...entry(), createdAt }] })).toThrow(
        MatchValidationError,
      );
  });

  it("exige ao menos um participante", () => {
    expect(() =>
      parseMatchIndex({ version: 1, matches: [{ ...entry(), participants: [] }] }),
    ).toThrow(MatchValidationError);
  });

  it("exige nome e id de participante não vazios", () => {
    for (const p of [
      { id: "", name: "A" },
      { id: "a", name: "" },
    ])
      expect(() =>
        parseMatchIndex({ version: 1, matches: [{ ...entry(), participants: [p] }] }),
      ).toThrow(MatchValidationError);
  });

  it.each(["F3CF63", "#FFF", "#GGGGGG", "#F3CF63FF", ""])("rejeita cor %j", (color) => {
    expect(() =>
      parseMatchIndex({
        version: 1,
        matches: [{ ...entry(), participants: [{ id: "a", name: "A", color }] }],
      }),
    ).toThrow(MatchValidationError);
  });

  it("rejeita ids de partida repetidos", () => {
    expect(() => parseMatchIndex({ version: 1, matches: [entry("x"), entry("x")] })).toThrow(
      /duplicado/,
    );
  });

  it("rejeita entrada que não é objeto", () => {
    for (const input of [null, [], "x", 1])
      expect(() => parseMatchIndex(input)).toThrow(MatchValidationError);
  });
});
