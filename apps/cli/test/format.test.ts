import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { type Match, type MatchEvent, parseMatch } from "@iamigo/engine";
import { describe, expect, it } from "vitest";
import { createProgress, eventCost, formatInteger, formatUsd } from "../src/progress.ts";
import { formatDuration, formatSummary, matchStats, ranking } from "../src/summary.ts";

const fixture = (name: string): Match =>
  parseMatch(
    JSON.parse(
      readFileSync(
        fileURLToPath(new URL(`../../../fixtures/matches/${name}`, import.meta.url)),
        "utf8",
      ),
    ),
  );

describe("formatação", () => {
  it("formata dólares no padrão brasileiro", () => {
    expect(formatUsd(0.5394)).toBe("US$ 0,54");
    expect(formatUsd(0)).toBe("US$ 0,00");
    expect(formatUsd(0.004)).toBe("US$ 0,0040");
    expect(formatUsd(0.0013)).toBe("US$ 0,0013");
    expect(formatUsd(0.01)).toBe("US$ 0,01");
    expect(formatUsd(1234.5)).toBe("US$ 1.234,50");
  });

  it("formata inteiros com separador de milhar", () => {
    expect(formatInteger(155123)).toBe("155.123");
    expect(formatInteger(999)).toBe("999");
    expect(formatInteger(1000000)).toBe("1.000.000");
  });

  it("formata durações", () => {
    expect(formatDuration(45_400)).toBe("45 s");
    expect(formatDuration(13 * 60_000 + 2_000)).toBe("13 min 02 s");
    expect(formatDuration(3_900_000)).toBe("1 h 05 min");
  });
});

describe("progresso", () => {
  const match = fixture("llm-classica-8.json");
  const total = match.events.reduce((sum, event) => sum + eventCost(event), 0);

  it("uma linha por marco, com o custo acumulado", () => {
    const lines = createProgress().push(match.events);
    const rounds = match.events.filter((e) => e.type === "round_scored").length;
    expect(lines).toHaveLength(1 + rounds + 8 + 1);
    expect(lines[0]).toMatch(/^presentes escolhidos \(8\/8\) · US\$ \d+,\d+$/);
    expect(lines[1]).toMatch(/^turno 1\/8 · dica 1 · \d\/7 acertos · US\$ /);
    expect(lines.filter((line) => / concluído · /.test(line))).toHaveLength(8);
    expect(lines.at(-1)).toBe(`partida concluída · ${formatUsd(total)}`);
    expect(formatUsd(total)).toBe("US$ 0,54");
  });

  it("dá as mesmas linhas com os eventos em lotes", () => {
    const progress = createProgress();
    const lines: string[] = [];
    const events: MatchEvent[] = [...match.events];
    while (events.length > 0) lines.push(...progress.push(events.splice(0, 7)));
    expect(lines).toEqual(createProgress().push(match.events));
    expect(progress.costUsd).toBeCloseTo(total, 10);
  });
});

describe("resumo", () => {
  const match = fixture("llm-classica-8.json");

  it("soma uso e custo dos eventos", () => {
    const stats = matchStats(match);
    expect(stats.answers).toBe(80);
    expect(stats.fallbacks).toBe(0);
    expect(stats.withoutCost).toBe(0);
    expect(stats.costUsd).toBeCloseTo(
      match.events.reduce((sum, event) => sum + eventCost(event), 0),
      10,
    );
  });

  it("ordena o placar e divide posições empatadas", () => {
    const finished = match.events.find((e) => e.type === "match_finished");
    if (finished?.type !== "match_finished") throw new Error("fixture sem match_finished");
    const tied: Match = {
      ...match,
      events: match.events.map((event) =>
        event.type === "match_finished"
          ? { ...event, scores: { ...event.scores, kimi: 5, gpt: 5, glm: 9 } }
          : event,
      ),
    };
    const entries = ranking(tied);
    expect(entries[0]).toMatchObject({ position: 1 });
    const kimi = entries.find((e) => e.id === "kimi");
    const gpt = entries.find((e) => e.id === "gpt");
    expect(kimi?.position).toBe(gpt?.position);
    const scores = entries.map((e) => e.score);
    expect(scores).toEqual([...scores].sort((a, b) => b - a));
  });

  it("monta o texto do resumo", () => {
    const text = formatSummary({ match, file: "matches/x.json", wallMs: 61_000 });
    expect(text).toContain("Partida gravada em matches/x.json");
    expect(text).toContain("Custo total: US$ 0,54\n");
    expect(text).toContain("Chamadas ao modelo: 80 respostas");
    expect(text).toContain("Tempo: 1 min 01 s");
  });
});
