import type { Match, MatchEvent } from "@iamigo/engine";

// Agregação do `iamigo report`: pura (sem I/O, sem relógio). Cada chamada de modelo é um evento
// com `meta` (SPEC §7); eventos sem `meta` (regra, como `round_scored`, e jogadores sem LLM)
// não são chamadas; falas de emergência têm `meta.fallback = true` e contam (é a taxa de fallback).

export const GROUP_BYS = ["match", "model", "seat", "day", "week", "month"] as const;
export type GroupBy = (typeof GROUP_BYS)[number];

/** Uma linha do relatório (um grupo, ou o total). Chaves estáveis: são o formato do `--json`. */
export type ReportRow = {
  /** Valor do agrupamento: id da partida, modelo, id do participante, `AAAA-MM-DD`, `AAAA-Www` ou `AAAA-MM`; `TOTAL` na linha final. */
  key: string;
  /** match/período: partidas do grupo; model/seat: partidas distintas com ao menos uma chamada; TOTAL: todas as partidas lidas. */
  matches: number;
  /** Eventos com `meta`. */
  calls: number;
  /** Soma de `meta.attempts` (já inclui as tentativas que falharam, SPEC §11). */
  attempts: number;
  /** Tokens somados só das chamadas com `usage`. */
  inputTokens: number;
  outputTokens: number;
  /** Soma de `usage.costUsd` das chamadas que o informam (as demais não valem zero: ver abaixo). */
  costUsd: number;
  /** Chamadas sem `usage.costUsd`. */
  callsWithoutCost: number;
  /** Chamadas sem `usage` (sem tokens). */
  callsWithoutUsage: number;
  /** Latência média e p95 (posto mais próximo) em ms; `null` sem chamadas. */
  avgLatencyMs: number | null;
  p95LatencyMs: number | null;
  /** Chamadas com `meta.fallback` verdadeiro. */
  fallbacks: number;
  /** `fallbacks / calls`, de 0 a 1; `null` sem chamadas. */
  fallbackRate: number | null;
};

export type Report = {
  by: GroupBy;
  rows: ReportRow[];
  total: ReportRow;
};

/** Assento de uma chamada cujo participante não se resolve (ex.: dica sem `turn_started`). */
export const UNKNOWN_SEAT = "?";

/** Uma chamada de modelo, com o assento (participante) que a produziu. */
export type Call = {
  matchId: string;
  seat: string;
  model: string;
  attempts: number;
  fallback: boolean;
  latencyMs: number;
  inputTokens: number | undefined;
  outputTokens: number | undefined;
  costUsd: number | undefined;
};

/**
 * Assento de cada evento com `meta`: `gift_chosen.by`, `guess_made.by`, `thanks_given.by` e, para
 * `hint_given`, o apresentador do turno (`turn_started.presenter` do mesmo `turn`).
 */
export function matchCalls(match: Match): Call[] {
  const presenters = new Map<number, string>();
  const calls: Call[] = [];
  for (const event of match.events) {
    if (event.type === "turn_started") presenters.set(event.turn, event.presenter);
    if (!("meta" in event) || event.meta === undefined) continue;
    // Nunca descarta uma chamada: sem assento resolvível, entra como "?".
    const seat = eventSeat(event, presenters) ?? UNKNOWN_SEAT;
    const { meta } = event;
    calls.push({
      matchId: match.id,
      seat,
      model: meta.model,
      attempts: meta.attempts,
      fallback: meta.fallback,
      latencyMs: meta.latencyMs,
      inputTokens: meta.usage?.inputTokens,
      outputTokens: meta.usage?.outputTokens,
      costUsd: meta.usage?.costUsd,
    });
  }
  return calls;
}

function eventSeat(event: MatchEvent, presenters: ReadonlyMap<number, string>): string | undefined {
  switch (event.type) {
    case "gift_chosen":
    case "guess_made":
    case "thanks_given":
      return event.by;
    case "hint_given":
      return presenters.get(event.turn);
    default:
      return undefined;
  }
}

/** Percentil por posto mais próximo (nearest-rank): o menor valor com ao menos `p`% abaixo ou iguais. */
export function percentile(values: readonly number[], p: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  // Aritmética inteira primeiro: `0.95 * 20` daria 19.000000000000004.
  const rank = Math.max(1, Math.ceil((sorted.length * p) / 100));
  return sorted[rank - 1] ?? null;
}

/** Semana ISO 8601 em UTC (`2026-W53`); o ano da semana pode diferir do ano da data. */
export function isoWeek(date: Date): string {
  const day = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  // A quinta-feira da semana decide o ano ISO.
  day.setUTCDate(day.getUTCDate() + 4 - (day.getUTCDay() || 7));
  const yearStart = Date.UTC(day.getUTCFullYear(), 0, 1);
  const week = Math.ceil(((day.getTime() - yearStart) / 86_400_000 + 1) / 7);
  return `${day.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
}

/** Chave de período (UTC) da data de criação da partida. */
export function periodKey(createdAt: string, by: "day" | "week" | "month"): string {
  const date = new Date(createdAt);
  const iso = date.toISOString();
  if (by === "day") return iso.slice(0, 10);
  if (by === "month") return iso.slice(0, 7);
  return isoWeek(date);
}

function buildRow(key: string, calls: readonly Call[], matches: number): ReportRow {
  let attempts = 0;
  let inputTokens = 0;
  let outputTokens = 0;
  let costUsd = 0;
  let callsWithoutCost = 0;
  let callsWithoutUsage = 0;
  let fallbacks = 0;
  let latencySum = 0;
  for (const call of calls) {
    attempts += call.attempts;
    latencySum += call.latencyMs;
    if (call.fallback) fallbacks += 1;
    if (call.inputTokens === undefined || call.outputTokens === undefined) {
      callsWithoutUsage += 1;
    } else {
      inputTokens += call.inputTokens;
      outputTokens += call.outputTokens;
    }
    if (call.costUsd === undefined) callsWithoutCost += 1;
    else costUsd += call.costUsd;
  }
  const count = calls.length;
  return {
    key,
    matches,
    calls: count,
    attempts,
    inputTokens,
    outputTokens,
    costUsd,
    callsWithoutCost,
    callsWithoutUsage,
    avgLatencyMs: count === 0 ? null : latencySum / count,
    p95LatencyMs: percentile(
      calls.map((call) => call.latencyMs),
      95,
    ),
    fallbacks,
    fallbackRate: count === 0 ? null : fallbacks / count,
  };
}

/** Agrupa as chamadas das partidas por `by`; linhas em ordem de chave (partidas: por data). */
export function aggregate(matches: readonly Match[], by: GroupBy): Report {
  const groups = new Map<string, { calls: Call[]; matchIds: Set<string> }>();
  const add = (key: string, calls: readonly Call[], matchId: string): void => {
    let group = groups.get(key);
    if (group === undefined) {
      group = { calls: [], matchIds: new Set() };
      groups.set(key, group);
    }
    group.calls.push(...calls);
    group.matchIds.add(matchId);
  };

  const ordered = [...matches].sort(
    (a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id),
  );
  const allCalls: Call[] = [];
  for (const match of ordered) {
    const calls = matchCalls(match);
    allCalls.push(...calls);
    switch (by) {
      case "match":
        add(match.id, calls, match.id);
        break;
      case "day":
      case "week":
      case "month":
        add(periodKey(match.createdAt, by), calls, match.id);
        break;
      case "model":
        for (const call of calls) add(call.model, [call], match.id);
        break;
      case "seat":
        for (const call of calls) add(call.seat, [call], match.id);
        break;
    }
  }

  let keys = [...groups.keys()];
  // Partidas ficam na ordem de criação (já ordenadas); o resto, em ordem alfabética/cronológica.
  if (by !== "match") keys = keys.sort();
  const rows = keys.map((key) => {
    const group = groups.get(key);
    return buildRow(key, group?.calls ?? [], group?.matchIds.size ?? 0);
  });
  return { by, rows, total: buildRow("TOTAL", allCalls, matches.length) };
}
