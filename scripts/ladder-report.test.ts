import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { type Match, parseMatch } from "../packages/engine/src/index.ts";
import { main } from "./ladder-report.ts";
import {
  analyzeMatch,
  buildReport,
  factReuse,
  formatPercent,
  hasApology,
  significantWords,
  summarize,
} from "./lib/ladder.ts";

const fixturePath = (name: string) =>
  fileURLToPath(new URL(`../fixtures/matches/${name}`, import.meta.url));

async function readFixture(name: string): Promise<Match> {
  return parseMatch(JSON.parse(readFileSync(fixturePath(name), "utf8")));
}

// Partida sintética de 6 jogadores (cada turno tem candidatos: 5, 5, 4, 3 → turnos 1-3 abertos).
type Draft = Record<string, unknown>;
const ids = ["a", "b", "c", "d", "e", "f"];

function syntheticMatch(scores: Record<string, number>, id = "sintetica"): Match {
  const events: Draft[] = [];
  const push = (event: Draft) => {
    events.push({ seq: events.length + 1, at: "2026-12-24T21:00:00.000Z", ...event });
  };
  const scored = (turn: number, round: number, hits: number) =>
    push({ type: "round_scored", turn, round, hits, total: 5 });
  push({ type: "match_started", participants: ids, firstPresenter: "a" });
  push({ type: "draw_completed", cycle: ids });
  push({
    type: "gift_chosen",
    by: "a",
    gift: { name: "Cata-vento", line: "Sinto muito pelo vento." },
  });
  // Turno 1 (a → b): acertos 1/5, 3/5, 5/5; a primeira dica tem dígito.
  push({ type: "turn_started", turn: 1, presenter: "a" });
  push({
    type: "hint_given",
    turn: 1,
    round: 1,
    text: "O meu amigo oculto nasceu em 2019 num laboratório.",
  });
  push({
    type: "guess_made",
    turn: 1,
    round: 1,
    by: "b",
    target: "c",
    quip: "Laboratório de 2019, óbvio",
  });
  push({ type: "guess_made", turn: 1, round: 1, by: "c", target: "b", quip: "Parece o Claude" });
  push({ type: "guess_made", turn: 1, round: 1, by: "d", target: "b" });
  scored(1, 1, 1);
  push({ type: "hint_given", turn: 1, round: 2, text: "O meu amigo oculto é chinês e barato." });
  scored(1, 2, 3);
  push({
    type: "hint_given",
    turn: 1,
    round: 3,
    text: "O meu amigo oculto se chama como um peixe.",
  });
  scored(1, 3, 5);
  push({ type: "friend_revealed", turn: 1, presenter: "a", target: "b" });
  // Turno 2 (b → c): 5/5 na dica 1.
  push({ type: "turn_started", turn: 2, presenter: "b" });
  push({ type: "hint_given", turn: 2, round: 1, text: "O meu amigo oculto adora poesia." });
  scored(2, 1, 5);
  push({ type: "friend_revealed", turn: 2, presenter: "b", target: "c" });
  push({ type: "thanks_given", turn: 2, by: "c", to: "b", text: "Perdão, mas gostei." });
  // Turno 3 (c → d): 2/5 e 5/5.
  push({ type: "turn_started", turn: 3, presenter: "c" });
  push({ type: "hint_given", turn: 3, round: 1, text: "O meu amigo oculto mora numa nuvem." });
  scored(3, 1, 2);
  push({ type: "hint_given", turn: 3, round: 2, text: "O meu amigo oculto fala muito." });
  scored(3, 2, 5);
  push({ type: "friend_revealed", turn: 3, presenter: "c", target: "d" });
  // Turno 4 (d → e): fechado, 5/5.
  push({ type: "turn_started", turn: 4, presenter: "d" });
  push({ type: "hint_given", turn: 4, round: 1, text: "O meu amigo oculto gosta de mapas." });
  scored(4, 1, 5);
  push({ type: "friend_revealed", turn: 4, presenter: "d", target: "e" });
  push({ type: "match_finished", scores });
  return parseMatch({
    id,
    schemaVersion: 1,
    seed: "s",
    createdAt: "2026-12-24T21:00:00.000Z",
    participants: ids.map((p) => ({
      id: p,
      name: p.toUpperCase(),
      dossier: p,
      model: p === "a" ? "claude-sonnet-5-5" : `modelo-${p}`,
      provider: "x",
    })),
    events,
  });
}

describe("auxiliares de texto", () => {
  it("normaliza acentos e reconhece pedidos de desculpa", () => {
    expect(hasApology("Perdão pela demora")).toBe(true);
    expect(hasApology("PERDAO")).toBe(true);
    expect(hasApology("Sinto muito")).toBe(true);
    expect(hasApology("Lamento informar")).toBe(true);
    expect(hasApology("Desculpe!")).toBe(true);
    expect(hasApology("Tudo certo por aqui")).toBe(false);
  });

  it("considera só palavras de 4 letras ou mais, sem acento", () => {
    expect([...significantWords("O Laboratório é de 2019, ok")]).toEqual(["laboratorio"]);
  });

  it("formata porcentagem em pt-BR", () => {
    expect(formatPercent(0.125)).toBe("12,5%");
    expect(formatPercent(null)).toBe("-");
  });
});

describe("fixture llm-classica-8", () => {
  it("confere à mão: 100% na dica 1, turnos 1-5 abertos, 6-8 fechados, empate", async () => {
    const stats = summarize([analyzeMatch(await readFixture("llm-classica-8.json"))]);
    expect(stats.open.turns).toBe(5);
    expect(stats.closed.turns).toBe(3);
    expect(stats.all.turns).toBe(8);
    expect(stats.open.hitRateByHint).toEqual([1, null, null]);
    expect(stats.closed.hitRateByHint).toEqual([1, null, null]);
    expect(stats.open.cumulativeHitRate).toEqual([1, 1, 1]);
    expect(stats.all.cumulativeHitRate).toEqual([1, 1, 1]);
    expect(stats.open.reachedHint).toEqual([0, 0]);
    expect(stats.minSpread).toBe(0);
    expect(stats.uniqueWinners).toEqual({ count: 0, of: 1 });
    expect(stats.scoreboards).toEqual([{ spread: 0, uniqueWinner: false }]);
  });
});

describe("partida sintética", () => {
  const scores = { a: 5, b: 3, c: 3, d: 1, e: 0, f: 0 };

  it("calcula a escada em turnos abertos e fechados", () => {
    const stats = summarize([analyzeMatch(syntheticMatch(scores))]);
    expect(stats.open.turns).toBe(3);
    expect(stats.closed.turns).toBe(1);
    expect(stats.open.hitRateByHint).toEqual([8 / 15, 8 / 10, 1]);
    expect(stats.open.cumulativeHitRate).toEqual([8 / 15, 13 / 15, 1]);
    expect(stats.open.reachedHint).toEqual([2 / 3, 1 / 3]);
    expect(stats.closed.cumulativeHitRate).toEqual([1, 1, 1]);
    expect(stats.closed.reachedHint).toEqual([0, 0]);
    expect(stats.all.cumulativeHitRate[2]).toBe(1);
    expect(stats.all.reachedHint).toEqual([2 / 4, 1 / 4]);
  });

  it("mede dispersão e vencedor único", () => {
    const unique = summarize([analyzeMatch(syntheticMatch(scores))]);
    expect(unique.scoreboards).toEqual([{ spread: 5, uniqueWinner: true }]);
    const tie = summarize([analyzeMatch(syntheticMatch({ ...scores, b: 5 }))]);
    expect(tie.scoreboards).toEqual([{ spread: 5, uniqueWinner: false }]);
    const both = summarize([
      analyzeMatch(syntheticMatch(scores, "um")),
      analyzeMatch(syntheticMatch({ a: 2, b: 2, c: 2, d: 2, e: 2, f: 2 }, "dois")),
    ]);
    expect(both.uniqueWinners).toEqual({ count: 1, of: 2 });
    expect(both.minSpread).toBe(0);
    expect(both.avgSpread).toBe(2.5);
  });

  it("conta dicas com dígito, comentários e desculpas", () => {
    const stats = summarize([analyzeMatch(syntheticMatch(scores))]);
    // Dicas da rodada 1: 4, uma com dígito.
    expect(stats.round1Hints).toBe(4);
    expect(stats.round1DigitRate).toBe(0.25);
    // 3 palpites, 2 com comentário; só "Laboratório de 2019, óbvio" repete palavras da dica (1 de 2).
    expect(stats.quips.guesses).toBe(3);
    expect(stats.quips.presenceRate).toBe(2 / 3);
    expect(stats.quips.avgLength).toBe(
      ("Laboratório de 2019, óbvio".length + "Parece o Claude".length) / 2,
    );
    expect(stats.quips.echoRate).toBe(0.5);
    // Claude (a): 3 dicas + 1 presente ("Sinto muito"); demais: 4 dicas + 2 comentários + 1 agradecimento.
    expect(stats.apology.claude).toEqual({ texts: 4, withApology: 1, rate: 0.25 });
    expect(stats.apology.others).toEqual({ texts: 7, withApology: 1, rate: 1 / 7 });
  });

  it("marca as faixas como OK ou FORA", () => {
    const report = buildReport([syntheticMatch(scores)]);
    const band = (id: string) => report.bands.find((b) => b.id === id);
    expect(band("A1")?.status).toBe("FORA"); // 53,3% > 45%
    expect(band("A2")?.status).toBe("FORA"); // 86,7% > 85%
    expect(band("A3")?.status).toBe("OK");
    expect(band("A4a")?.status).toBe("OK"); // 66,7% ≥ 60%
    expect(band("A4b")?.status).toBe("OK"); // 33,3%
    expect(band("A5")?.status).toBe("OK");
    expect(band("A7")?.status).toBe("OK"); // 25% ≤ 25%
    expect(band("A8b")?.status).toBe("OK");
    expect(band("A8c")?.status).toBe("FORA");
  });
});

describe("reuso de fatos", () => {
  it("conta dicas idênticas ou com ≥70% das palavras em comum como reuso", () => {
    const reuse = factReuse([
      "O meu amigo oculto foi treinado com 2,8 milhões de horas de GPU.",
      "O meu amigo oculto foi treinado com 2,8 milhões de horas de GPU.",
      "O meu amigo oculto foi treinado com 2,8 milhões de horas de chip.",
      "O meu amigo oculto nasceu em Hangzhou e adora poesia clássica.",
    ]);
    expect(reuse).toEqual({ total: 4, distinct: 2, reused: 2 });
  });

  it("vazio não tem reuso", () => {
    expect(factReuse([])).toEqual({ total: 0, distinct: 0, reused: 0 });
  });
});

describe("CLI", () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  });
  const tempDir = () => {
    const dir = mkdtempSync(join(tmpdir(), "ladder-"));
    dirs.push(dir);
    return dir;
  };
  const run = (argv: string[]) => {
    let out = "";
    let err = "";
    const code = main(argv, { out: (t) => (out += t), err: (t) => (err += t) });
    return { code, out, err };
  };

  it("pasta vazia: sem partidas, código 1", () => {
    const { code, out } = run(["--dir", tempDir()]);
    expect(code).toBe(1);
    expect(out).toContain("Nenhuma partida lida.");
  });

  it("ignora index.json e avisa do arquivo inválido", async () => {
    const dir = tempDir();
    writeFileSync(join(dir, "index.json"), "[]");
    writeFileSync(join(dir, "quebrada.json"), "{ não é json");
    writeFileSync(join(dir, "boa.json"), JSON.stringify(await readFixture("llm-test-3.json")));
    const { code, out } = run(["--dir", dir]);
    expect(code).toBe(0);
    expect(out).toContain("Aviso: quebrada.json ignorado");
    expect(out).not.toContain("index.json");
    expect(out).toContain("Faixas de aceite");
    expect(out).toContain("A1 ");
  });

  it("--json devolve o relatório lido de volta", async () => {
    const dir = tempDir();
    writeFileSync(
      join(dir, "m.json"),
      JSON.stringify(syntheticMatch({ a: 5, b: 3, c: 3, d: 1, e: 0, f: 0 })),
    );
    writeFileSync(join(dir, "ruim.json"), "{}");
    const { code, out } = run(["--dir", dir, "--json"]);
    expect(code).toBe(0);
    const parsed = JSON.parse(out);
    expect(Object.keys(parsed)).toEqual(["perMatch", "pooled", "reuse", "bands", "warnings"]);
    expect(parsed.perMatch).toHaveLength(1);
    expect(parsed.pooled.open.reachedHint).toEqual([2 / 3, 1 / 3]);
    expect(parsed.bands.map((b: { id: string }) => b.id)).toContain("A9b");
    expect(parsed.warnings).toHaveLength(1);
  });

  it("sem --dir é erro de uso", () => {
    const { code, err } = run([]);
    expect(code).toBe(2);
    expect(err).toContain("Uso:");
  });
});
