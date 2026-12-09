import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { type Match, type MatchEvent, parseMatch } from "@iamigo/engine";
import { describe, expect, it } from "vitest";
import { report } from "../src/commands/report.ts";
import { main } from "../src/main.ts";
import { aggregate, isoWeek, percentile, type Report } from "../src/report/aggregate.ts";
import { formatPercent, formatReport, formatSeconds } from "../src/report/format.ts";
import { harness } from "./helpers.ts";

const fixturesDir = fileURLToPath(new URL("../../../fixtures/matches", import.meta.url));
const fixture = (name: string): Match =>
  parseMatch(JSON.parse(readFileSync(join(fixturesDir, name), "utf8")));

type Meta = {
  model?: string;
  attempts?: number;
  fallback?: boolean;
  latencyMs?: number;
  usage?: { inputTokens: number; outputTokens: number; costUsd?: number } | null;
};

function metaOf(m: Meta): MatchEvent extends { meta?: infer T } ? T : never {
  const base = {
    model: m.model ?? "m1",
    provider: "p",
    attempts: m.attempts ?? 1,
    fallback: m.fallback ?? false,
    latencyMs: m.latencyMs ?? 1000,
  };
  return (
    m.usage === null
      ? base
      : { ...base, usage: m.usage ?? { inputTokens: 10, outputTokens: 5, costUsd: 0.5 } }
  ) as never;
}

/** Partida sintética de 3 participantes (a, b, c) com os modelos dados para cada chamada. */
function synthetic(id: string, createdAt: string, calls: Meta[]): Match {
  const at = "2026-01-01T00:00:00.000Z";
  const [g1 = {}, g2 = {}, g3 = {}, hint = {}, guess = {}, thanks = {}] = calls;
  return parseMatch({
    id,
    schemaVersion: 1,
    seed: "s",
    createdAt,
    participants: ["a", "b", "c"].map((p) => ({
      id: p,
      name: p,
      dossier: p,
      model: `modelo-${p}`,
      provider: "p",
    })),
    events: [
      { seq: 1, at, type: "match_started", participants: ["a", "b", "c"], firstPresenter: "a" },
      { seq: 2, at, type: "draw_completed", cycle: ["a", "b", "c"] },
      {
        seq: 3,
        at,
        type: "gift_chosen",
        by: "a",
        gift: { name: "x", line: "y" },
        meta: metaOf(g1),
      },
      {
        seq: 4,
        at,
        type: "gift_chosen",
        by: "b",
        gift: { name: "x", line: "y" },
        meta: metaOf(g2),
      },
      {
        seq: 5,
        at,
        type: "gift_chosen",
        by: "c",
        gift: { name: "x", line: "y" },
        meta: metaOf(g3),
      },
      { seq: 6, at, type: "turn_started", turn: 1, presenter: "b" },
      { seq: 7, at, type: "hint_given", turn: 1, round: 1, text: "dica", meta: metaOf(hint) },
      {
        seq: 8,
        at,
        type: "guess_made",
        turn: 1,
        round: 1,
        by: "a",
        target: "c",
        meta: metaOf(guess),
      },
      { seq: 9, at, type: "round_scored", turn: 1, round: 1, hits: 1, total: 2 },
      {
        seq: 10,
        at,
        type: "thanks_given",
        turn: 1,
        by: "c",
        to: "b",
        text: "obrigado",
        meta: metaOf(thanks),
      },
    ],
  });
}

function row(r: Report, key: string) {
  const found = r.rows.find((x) => x.key === key);
  if (found === undefined) throw new Error(`linha ${key} ausente`);
  return found;
}

describe("percentile", () => {
  it("casos de borda do posto mais próximo", () => {
    expect(percentile([], 95)).toBeNull();
    expect(percentile([7], 95)).toBe(7);
    expect(percentile([10, 20], 95)).toBe(20);
    expect(percentile([5, 5, 5], 95)).toBe(5);
    expect(percentile([3, 1, 2], 50)).toBe(2);
    const twenty = Array.from({ length: 20 }, (_, i) => i + 1);
    expect(percentile(twenty, 95)).toBe(19);
    expect(percentile([...twenty, 21], 95)).toBe(20);
  });
});

describe("isoWeek", () => {
  it("usa o ano ISO nas viradas de ano", () => {
    expect(isoWeek(new Date("2026-12-31T12:00:00Z"))).toBe("2026-W53");
    expect(isoWeek(new Date("2027-01-03T23:59:59Z"))).toBe("2026-W53");
    expect(isoWeek(new Date("2027-01-04T00:00:00Z"))).toBe("2027-W01");
    expect(isoWeek(new Date("2024-12-30T00:00:00Z"))).toBe("2025-W01");
    expect(isoWeek(new Date("2021-01-01T00:00:00Z"))).toBe("2020-W53");
  });
});

describe("aggregate sobre as fixtures", () => {
  const classica = fixture("llm-classica-8.json");

  it("llm-classica-8: totais conferidos à mão", () => {
    const r = aggregate([classica], "match");
    expect(r.rows).toHaveLength(1);
    expect(r.total.matches).toBe(1);
    expect(r.total.calls).toBe(80);
    expect(r.total.fallbacks).toBe(0);
    expect(r.total.fallbackRate).toBe(0);
    expect(r.total.costUsd).toBeCloseTo(0.5394642899999996, 10);
    expect(r.total.callsWithoutCost).toBe(0);
    expect(r.total.callsWithoutUsage).toBe(0);
    expect(r.total.attempts).toBe(85);
    expect(r.total.inputTokens).toBe(154918);
    expect(r.total.outputTokens).toBe(45614);
    expect(r.total.avgLatencyMs).toBeCloseTo(10023.606, 3);
    expect(r.total.p95LatencyMs).toBeCloseTo(21348.091, 3);
    expect(r.rows[0]).toEqual({ ...r.total, key: "llm-classica-8" });
  });

  it("llm-classica-8: custo por modelo", () => {
    const r = aggregate([classica], "model");
    const expected: Record<string, number> = {
      "kimi-k3": 0.117177,
      "gpt-5.5": 0.115645,
      "glm-5.3": 0.02095934,
      "claude-sonnet-5-5": 0.060508,
      "deepseek-v4-pro": 0.03790706,
      "mistral-large-4": 0.04571989,
      "qwen3.8-max": 0.067556,
      "gemini-3.5-flash": 0.073992,
    };
    expect(r.rows.map((x) => x.key).sort()).toEqual(Object.keys(expected).sort());
    for (const [model, cost] of Object.entries(expected)) {
      expect(row(r, model).costUsd).toBeCloseTo(cost, 9);
    }
    expect(r.rows.reduce((sum, x) => sum + x.calls, 0)).toBe(80);
    expect(r.rows.reduce((sum, x) => sum + x.costUsd, 0)).toBeCloseTo(r.total.costUsd, 9);
  });

  it("llm-classica-8: por participante, coerente com o mapa participante→modelo", () => {
    const seats = aggregate([classica], "seat");
    const models = aggregate([classica], "model");
    const modelOf = new Map(classica.participants.map((p) => [p.id, p.model]));
    expect(seats.rows).toHaveLength(8);
    for (const seat of seats.rows) {
      const model = row(models, modelOf.get(seat.key) ?? "?");
      expect(seat.calls).toBe(model.calls);
      expect(seat.costUsd).toBeCloseTo(model.costUsd, 9);
      expect(seat.inputTokens).toBe(model.inputTokens);
    }
    expect(seats.rows.reduce((sum, x) => sum + x.costUsd, 0)).toBeCloseTo(seats.total.costUsd, 9);
    expect(seats.total.costUsd).toBeCloseTo(0.5394642899999996, 10);
  });

  it("as três fixtures somam sem perder chamadas", () => {
    const all = ["llm-classica-8.json", "llm-test-3.json", "prototipo.json"].map(fixture);
    const r = aggregate(all, "match");
    expect(r.rows).toHaveLength(3);
    expect(r.total.matches).toBe(3);
    expect(r.rows.reduce((sum, x) => sum + x.calls, 0)).toBe(r.total.calls);
    expect(aggregate(all, "model").total.calls).toBe(r.total.calls);
    expect(aggregate(all, "seat").total.calls).toBe(r.total.calls);
    expect(aggregate(all, "month").total.calls).toBe(r.total.calls);
  });
});

describe("aggregate sobre partidas sintéticas", () => {
  const m1 = synthetic("m1", "2026-12-31T23:30:00.000Z", [
    {},
    {},
    {},
    {
      model: "m2",
      latencyMs: 3000,
      attempts: 2,
      usage: { inputTokens: 100, outputTokens: 50, costUsd: 1 },
    },
    {},
    {},
  ]);
  const m2 = synthetic("m2", "2027-01-03T10:00:00.000Z", [{}, {}, {}, {}, {}, {}]);
  const m3 = synthetic("m3", "2027-01-04T00:00:00.000Z", [{}, {}, {}, {}, {}, {}]);

  it("atribui cada evento ao participante certo (dica → apresentador do turno)", () => {
    const r = aggregate([m1], "seat");
    // a: gift + guess; b: gift + hint; c: gift + thanks
    expect(r.rows.map((x) => [x.key, x.calls])).toEqual([
      ["a", 2],
      ["b", 2],
      ["c", 2],
    ]);
    expect(row(r, "b").costUsd).toBeCloseTo(1.5, 10);
  });

  it("agrupa por dia, semana ISO (virada de ano) e mês em UTC", () => {
    const all = [m1, m2, m3];
    expect(aggregate(all, "day").rows.map((x) => x.key)).toEqual([
      "2026-12-31",
      "2027-01-03",
      "2027-01-04",
    ]);
    const weeks = aggregate(all, "week");
    expect(weeks.rows.map((x) => [x.key, x.matches])).toEqual([
      ["2026-W53", 2],
      ["2027-W01", 1],
    ]);
    expect(row(weeks, "2026-W53").calls).toBe(12);
    const months = aggregate(all, "month");
    expect(months.rows.map((x) => [x.key, x.matches])).toEqual([
      ["2026-12", 1],
      ["2027-01", 2],
    ]);
    expect(months.total.matches).toBe(3);
  });

  it("por partida, em ordem de criação; por modelo, conta partidas distintas", () => {
    expect(aggregate([m3, m1, m2], "match").rows.map((x) => x.key)).toEqual(["m1", "m2", "m3"]);
    const models = aggregate([m1, m2], "model");
    expect(row(models, "m1").matches).toBe(2);
    expect(row(models, "m2").matches).toBe(1);
    expect(row(models, "m2").calls).toBe(1);
    expect(row(models, "m2").attempts).toBe(2);
    expect(row(models, "m2").p95LatencyMs).toBe(3000);
  });

  it("custo ausente é contado, não zerado; sem usage não entra nos tokens", () => {
    const partial = synthetic("p1", "2026-05-01T00:00:00.000Z", [
      { usage: { inputTokens: 10, outputTokens: 5 } },
      { usage: null },
      {},
      {},
      {},
      {},
    ]);
    const r = aggregate([partial], "match");
    expect(r.total.calls).toBe(6);
    expect(r.total.callsWithoutCost).toBe(2);
    expect(r.total.callsWithoutUsage).toBe(1);
    expect(r.total.inputTokens).toBe(50);
    expect(r.total.costUsd).toBeCloseTo(2, 10);
    const text = formatReport(r);
    expect(text).toContain("US$ 2,00 (2 sem custo)");
    expect(text).toContain("1 chamada(s) sem consumo informado");
  });

  it("taxa de fallback e latências", () => {
    const fb = synthetic("f1", "2026-05-01T00:00:00.000Z", [
      { fallback: true, latencyMs: 100 },
      { latencyMs: 200 },
      { latencyMs: 300 },
      { fallback: true, latencyMs: 400 },
      { latencyMs: 500 },
      { latencyMs: 600 },
    ]);
    const { total } = aggregate([fb], "match");
    expect(total.fallbacks).toBe(2);
    expect(total.fallbackRate).toBeCloseTo(1 / 3, 10);
    expect(total.avgLatencyMs).toBe(350);
    expect(total.p95LatencyMs).toBe(600);
  });

  it('evento com meta sem assento resolvível entra como "?" (nada some)', () => {
    const base = synthetic("o1", "2026-05-01T00:00:00.000Z", [{}, {}, {}, {}, {}, {}]);
    const orphan = parseMatch({
      ...base,
      events: [
        base.events[0],
        {
          seq: 2,
          at: "2026-01-01T00:00:00.000Z",
          type: "hint_given",
          turn: 1,
          round: 1,
          text: "dica",
          meta: metaOf({ usage: { inputTokens: 1, outputTokens: 1, costUsd: 5 } }),
        },
      ],
    });
    const seats = aggregate([orphan], "seat");
    expect(seats.total.calls).toBe(1);
    expect(seats.total.costUsd).toBe(5);
    expect(row(seats, "?").calls).toBe(1);
    expect(aggregate([orphan], "model").total.costUsd).toBe(5);
  });

  it("sem partidas: total zerado e nulos", () => {
    const r = aggregate([], "model");
    expect(r.rows).toEqual([]);
    expect(r.total).toMatchObject({ matches: 0, calls: 0, avgLatencyMs: null, fallbackRate: null });
  });
});

describe("formatação", () => {
  it("segundos e porcentagem em pt-BR", () => {
    expect(formatSeconds(1250)).toBe("1,3 s");
    expect(formatSeconds(null)).toBe("-");
    expect(formatPercent(0.125)).toBe("12,5%");
    expect(formatPercent(0)).toBe("0,0%");
  });

  it("tabela alinhada (snapshot)", () => {
    const m = synthetic("m1", "2026-05-01T00:00:00.000Z", [
      { latencyMs: 1000 },
      { latencyMs: 2000 },
      { latencyMs: 3000 },
      { latencyMs: 4000, fallback: true },
      { latencyMs: 5000 },
      { latencyMs: 6000 },
    ]);
    expect(formatReport(aggregate([m], "match"))).toBe(
      [
        "Partida  Partidas  Chamadas  Tentativas  Tokens ent.  Tokens saída     Custo  Lat. média  Lat. p95  Fallback",
        "-------  --------  --------  ----------  -----------  ------------  --------  ----------  --------  --------",
        "m1              1         6           6           60            30  US$ 3,00       3,5 s     6,0 s     16,7%",
        "-------  --------  --------  ----------  -----------  ------------  --------  ----------  --------  --------",
        "TOTAL           1         6           6           60            30  US$ 3,00       3,5 s     6,0 s     16,7%",
      ].join("\n"),
    );
  });
});

describe("iamigo report", () => {
  function setup(files: Record<string, string>) {
    const h = harness({ env: {} });
    const dir = join(h.dir, "matches");
    mkdirSync(dir);
    for (const [name, content] of Object.entries(files)) writeFileSync(join(dir, name), content);
    return h;
  }
  const classicaText = readFileSync(join(fixturesDir, "llm-classica-8.json"), "utf8");

  it("lê a pasta padrão, ignora index.json e avisa dos inválidos", async () => {
    const h = setup({
      "llm-classica-8.json": classicaText,
      "index.json": "{}",
      "quebrada.json": "{ não é json",
      "invalida.json": JSON.stringify({ id: "x" }),
      "notas.txt": "ignorado",
    });
    expect(await main(["report"], h.deps)).toBe(0);
    expect(h.stdout()).toContain("llm-classica-8");
    expect(h.stdout()).toContain("US$ 0,54");
    expect(h.stderr()).toContain("Aviso: invalida.json ignorado");
    expect(h.stderr()).toContain("Aviso: quebrada.json ignorado");
    expect(h.stderr()).not.toContain("index.json");
    expect(h.stderr()).toContain("JSON inválido");
    expect(
      h
        .stderr()
        .split("\n")
        .filter((l) => l.startsWith("Aviso:")),
    ).toHaveLength(2);
  });

  it("--json com arquivo quebrado: stdout continua JSON; aviso no stderr", async () => {
    const h = setup({ "llm-classica-8.json": classicaText, "quebrada.json": "{ nope" });
    expect(await main(["report", "--json"], h.deps)).toBe(0);
    expect((JSON.parse(h.stdout()) as Report).total.calls).toBe(80);
    expect(h.stderr()).toContain("Aviso: quebrada.json ignorado (JSON inválido)");
  });

  it("id repetido em outro arquivo: avisa e não conta duas vezes", async () => {
    const h = setup({ "a.json": classicaText, "b.json": classicaText });
    expect(await main(["report", "--json"], h.deps)).toBe(0);
    expect((JSON.parse(h.stdout()) as Report).total.calls).toBe(80);
    expect(h.stderr()).toContain(
      'Aviso: b.json ignorado (o id "llm-classica-8" já foi lido em a.json)',
    );
  });

  it("--dir relativo e --by", async () => {
    const h = setup({ "llm-classica-8.json": classicaText });
    expect(await main(["report", "--dir", "matches", "--by", "model"], h.deps)).toBe(0);
    expect(h.stdout()).toContain("Modelo");
    expect(h.stdout()).toContain("kimi-k3");
  });

  it("--json imprime a agregação e volta igual", async () => {
    const h = setup({ "llm-classica-8.json": classicaText });
    expect(await main(["report", "--json", "--by", "seat"], h.deps)).toBe(0);
    const parsed = JSON.parse(h.stdout()) as Report;
    expect(parsed).toEqual(aggregate([fixture("llm-classica-8.json")], "seat"));
    expect(parsed.total.costUsd).toBeCloseTo(0.5394642899999996, 10);
  });

  it("id repetido: vale o arquivo <id>.json, mesmo que outro venha antes na ordem", async () => {
    const cheap = JSON.parse(classicaText) as {
      events: { meta?: { usage?: { costUsd?: number } } }[];
    };
    for (const event of cheap.events) if (event.meta?.usage) event.meta.usage.costUsd = 0;
    const h = setup({
      "llm-classica-8 copy.json": JSON.stringify(cheap),
      "llm-classica-8.json": classicaText,
    });
    expect(await main(["report", "--json"], h.deps)).toBe(0);
    const parsed = JSON.parse(h.stdout()) as Report;
    expect(parsed.total.matches).toBe(1);
    expect(parsed.total.costUsd).toBeCloseTo(0.5394642899999996, 10);
    expect(h.stderr()).toContain("Aviso: llm-classica-8 copy.json ignorado");
    expect(h.stderr()).not.toContain("Aviso: llm-classica-8.json");
  });

  it("pasta vazia ou inexistente: mensagem amigável, código 0", async () => {
    const empty = setup({});
    expect(await report([], empty.deps)).toBe(0);
    expect(empty.stdout()).toContain("Nenhuma partida encontrada");
    const missing = harness({ env: {} });
    expect(await report(["--dir", "nada"], missing.deps)).toBe(0);
    expect(missing.stdout()).toContain("não existe; nenhuma partida encontrada.");
  });

  it("--help", async () => {
    const h = harness({ env: {} });
    expect(await main(["report", "--help"], h.deps)).toBe(0);
    for (const flag of ["--dir", "--by", "--json"]) expect(h.stdout()).toContain(flag);
  });

  for (const [argv, message] of [
    [["--by", "ano"], '--by inválido: "ano"'],
    [["--bogus"], "Opção desconhecida: --bogus"],
    [["extra"], "Argumento inesperado"],
    [["--by"], "sem valor"],
  ] as const) {
    it(`uso inválido (${argv.join(" ")}): código 2`, async () => {
      const h = setup({});
      expect(await main(["report", ...argv], h.deps)).toBe(2);
      expect(h.stderr()).toContain(message);
      expect(h.stdout()).toBe("");
    });
  }

  it("--dir apontando para um arquivo: código 2", async () => {
    const h = setup({ "a.json": "{}" });
    expect(await main(["report", "--dir", "matches/a.json"], h.deps)).toBe(2);
    expect(h.stderr()).toContain("--dir aponta para um arquivo, não para uma pasta");
  });
});
