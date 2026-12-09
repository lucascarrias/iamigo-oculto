import { formatInteger, formatUsd } from "../progress.ts";
import type { Report, ReportRow } from "./aggregate.ts";

// Tabela de texto em português para o `iamigo report` (alinhada em colunas, sem cores).

const HEADERS = [
  "Grupo",
  "Partidas",
  "Chamadas",
  "Tentativas",
  "Tokens ent.",
  "Tokens saída",
  "Custo",
  "Lat. média",
  "Lat. p95",
  "Fallback",
] as const;

const GROUP_TITLES = {
  match: "Partida",
  model: "Modelo",
  seat: "Participante",
  day: "Dia",
  week: "Semana",
  month: "Mês",
} as const;

/** Milissegundos como segundos com uma casa e vírgula: `1234` → `1,2 s`. */
export function formatSeconds(ms: number | null): string {
  if (ms === null) return "-";
  return `${(ms / 1000).toFixed(1).replace(".", ",")} s`;
}

/** Fração (0 a 1) como porcentagem com uma casa e vírgula: `0.125` → `12,5%`. */
export function formatPercent(fraction: number | null): string {
  if (fraction === null) return "-";
  return `${(fraction * 100).toFixed(1).replace(".", ",")}%`;
}

function costCell(row: ReportRow): string {
  const base = formatUsd(row.costUsd);
  return row.callsWithoutCost > 0 ? `${base} (${row.callsWithoutCost} sem custo)` : base;
}

function cells(row: ReportRow): string[] {
  return [
    row.key,
    formatInteger(row.matches),
    formatInteger(row.calls),
    formatInteger(row.attempts),
    formatInteger(row.inputTokens),
    formatInteger(row.outputTokens),
    costCell(row),
    formatSeconds(row.avgLatencyMs),
    formatSeconds(row.p95LatencyMs),
    formatPercent(row.fallbackRate),
  ];
}

/** Tabela alinhada: primeira coluna à esquerda, números à direita, TOTAL após uma linha de separação. */
export function formatReport(report: Report): string {
  const header: string[] = [GROUP_TITLES[report.by], ...HEADERS.slice(1)];
  const body = report.rows.map(cells);
  const total = cells(report.total);
  const widths = header.map((title, column) =>
    Math.max(title.length, ...[...body, total].map((line) => (line[column] ?? "").length)),
  );
  const render = (line: readonly string[]): string =>
    line
      .map((cell, column) =>
        column === 0 ? cell.padEnd(widths[column] ?? 0) : cell.padStart(widths[column] ?? 0),
      )
      .join("  ")
      .trimEnd();
  const rule = widths.map((width) => "-".repeat(width)).join("  ");
  const lines = [render(header), rule, ...body.map(render), rule, render(total)];
  if (report.total.callsWithoutUsage > 0) {
    lines.push(
      "",
      `${report.total.callsWithoutUsage} chamada(s) sem consumo informado: ficam fora dos tokens.`,
    );
  }
  return lines.join("\n");
}
