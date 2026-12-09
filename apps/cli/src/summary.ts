import type { Match, ParticipantId } from "@iamigo/engine";
import { formatInteger, formatUsd } from "./progress.ts";

// Resumo impresso no fim do `generate` (SPEC §11): placar, custo, tokens, chamadas e tempo.

export type MatchStats = {
  /** Eventos com `meta`: respostas de modelo (inclusive as de emergência). */
  answers: number;
  /** Chamadas feitas ao provedor, somando as novas tentativas. */
  attempts: number;
  fallbacks: number;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  /** Respostas sem `usage.costUsd`: o custo total não as inclui. */
  withoutCost: number;
};

export function matchStats(match: Match): MatchStats {
  const stats: MatchStats = {
    answers: 0,
    attempts: 0,
    fallbacks: 0,
    inputTokens: 0,
    outputTokens: 0,
    costUsd: 0,
    withoutCost: 0,
  };
  for (const event of match.events) {
    if (!("meta" in event) || event.meta === undefined) continue;
    const { meta } = event;
    stats.answers += 1;
    stats.attempts += meta.attempts;
    if (meta.fallback) stats.fallbacks += 1;
    stats.inputTokens += meta.usage?.inputTokens ?? 0;
    stats.outputTokens += meta.usage?.outputTokens ?? 0;
    if (meta.usage?.costUsd === undefined) stats.withoutCost += 1;
    else stats.costUsd += meta.usage.costUsd;
  }
  return stats;
}

export type RankingEntry = { position: number; id: ParticipantId; name: string; score: number };

/** Placar final (evento `match_finished`), do maior para o menor; empates dividem a posição. */
export function ranking(match: Match): RankingEntry[] {
  const finished = match.events.find((event) => event.type === "match_finished");
  const scores = finished?.type === "match_finished" ? finished.scores : {};
  const sorted = match.participants
    .map((participant, seat) => ({
      seat,
      id: participant.id,
      name: participant.name,
      score: scores[participant.id] ?? 0,
    }))
    .sort((a, b) => b.score - a.score || a.seat - b.seat);
  return sorted.map((entry) => ({
    position: sorted.findIndex((other) => other.score === entry.score) + 1,
    id: entry.id,
    name: entry.name,
    score: entry.score,
  }));
}

/** Duração legível: `45 s`, `13 min 02 s`, `1 h 05 min`. */
export function formatDuration(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  const two = (value: number) => String(value).padStart(2, "0");
  if (hours > 0) return `${hours} h ${two(minutes)} min`;
  if (minutes > 0) return `${minutes} min ${two(seconds)} s`;
  return `${seconds} s`;
}

export type SummaryInput = { match: Match; file: string; wallMs: number };

export function formatSummary({ match, file, wallMs }: SummaryInput): string {
  const stats = matchStats(match);
  const cost =
    stats.withoutCost === 0
      ? formatUsd(stats.costUsd)
      : `${formatUsd(stats.costUsd)} (${stats.withoutCost} de ${stats.answers} respostas sem custo informado, fora da soma)`;
  return [
    `Partida gravada em ${file}`,
    `  id ${match.id} · semente "${match.seed}" · ${match.participants.length} participantes`,
    "Placar:",
    ...ranking(match).map(
      (entry) => `  ${entry.position}. ${entry.name} (${entry.id}): ${entry.score} pts`,
    ),
    `Custo total: ${cost}`,
    `Tokens: ${formatInteger(stats.inputTokens)} de entrada, ${formatInteger(stats.outputTokens)} de saída`,
    `Chamadas ao modelo: ${stats.answers} respostas, ${stats.attempts} tentativas · Falas de emergência: ${stats.fallbacks}`,
    `Tempo: ${formatDuration(wallMs)}`,
  ].join("\n");
}
