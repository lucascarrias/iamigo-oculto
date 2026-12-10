import type { Match, MatchEvent } from "../../packages/engine/src/index.ts";

// Agregação do `ladder-report` (M4-04b): pura (sem I/O, sem relógio, sem sorteio). Mede a escada
// de dicas (obscura → média → quase entregando) contra as faixas de aceite do plano M4-04 §5.
// Custo e fallback ficam no `iamigo report`.

/** Candidatos visíveis a partir dos quais um turno é "aberto" (plano M4-04 §5, A1-A4). */
export const OPEN_TURN_MIN_CANDIDATES = 4;
/** Fração mínima das palavras do comentário que também aparecem na dica para contar como eco (A8). */
export const QUIP_OVERLAP_THRESHOLD = 0.3;
/** Sobreposição de palavras a partir da qual duas dicas da rodada 1 sobre o mesmo dossiê contam como reuso. */
export const REUSE_OVERLAP_THRESHOLD = 0.5;

const APOLOGY_PATTERN = /desculp|perdao|sinto muito|lamento/;

/** Minúsculas e sem acentos: `Perdão` → `perdao`. */
export function normalizeText(text: string): string {
  return text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

/**
 * Palavras significativas (definição congelada): sobre o texto minúsculo e sem acentos, palavras
 * com 4 letras ou mais ou números (`/\p{L}{4,}|\p{N}+/gu`); "119 línguas" conta `119` e `linguas`.
 */
export function significantWords(text: string): Set<string> {
  const words = normalizeText(text).match(/\p{L}{4,}|\p{N}+/gu) ?? [];
  return new Set(words);
}

export function hasApology(text: string): boolean {
  return APOLOGY_PATTERN.test(normalizeText(text));
}

/** Fração das palavras de `a` que também estão em `b` (0 quando `a` não tem palavras). */
function shareOf(a: Set<string>, b: Set<string>): number {
  if (a.size === 0) return 0;
  let shared = 0;
  for (const word of a) if (b.has(word)) shared++;
  return shared / a.size;
}

/** Sobreposição entre dois textos: palavras em comum sobre o menor dos dois conjuntos. */
function overlap(a: Set<string>, b: Set<string>): number {
  const smaller = Math.min(a.size, b.size);
  if (smaller === 0) return 0;
  let shared = 0;
  for (const word of a) if (b.has(word)) shared++;
  return shared / smaller;
}

// ---------------------------------------------------------------------------------------------
// Contagens brutas por partida (somáveis), de onde saem as taxas.

type Counter = { hits: number; total: number };
type RoundIndex = 0 | 1 | 2;
const ROUND_INDEXES: readonly RoundIndex[] = [0, 1, 2];

/** Acumuladores de um grupo de turnos (abertos, fechados ou todos). */
type TurnTally = {
  turns: number;
  /** Acertos e total por rodada, só dos turnos que chegaram nela. */
  rounds: [Counter, Counter, Counter];
  /** Acumulado até a dica k: palpiteiros cuja primeira rodada de acerto é ≤ k, sobre os palpiteiros do turno. */
  cumulative: [Counter, Counter, Counter];
  /** Turnos que chegaram à dica 2 e à dica 3. */
  reached: [number, number];
};

export const TEXT_KINDS = ["hint", "quip", "thanks", "gift"] as const;
export type TextKind = (typeof TEXT_KINDS)[number];
type TextTally = { texts: number; apologies: number };
/** Textos e desculpas por tipo de texto (dica, comentário, agradecimento, presente). */
type KindTally = Record<TextKind, TextTally>;

function emptyKindTally(): KindTally {
  const tally = (): TextTally => ({ texts: 0, apologies: 0 });
  return { hint: tally(), quip: tally(), thanks: tally(), gift: tally() };
}

/** Dica da rodada 1 com o dossiê do alvo daquele turno (`null` se o alvo não foi revelado). */
export type RoundOneHint = { dossier: string | null; text: string };

export type MatchAnalysis = {
  id: string;
  participants: number;
  open: TurnTally;
  closed: TurnTally;
  /** Placar final (`match_finished`); `null` se a partida não terminou. */
  scores: Record<string, number> | null;
  round1Hints: RoundOneHint[];
  round1HintsWithDigit: number;
  guesses: number;
  quips: number;
  quipChars: number;
  quipsEchoingHint: number;
  claude: KindTally;
  others: KindTally;
};

function emptyTally(): TurnTally {
  const counter = (): Counter => ({ hits: 0, total: 0 });
  return {
    turns: 0,
    rounds: [counter(), counter(), counter()],
    cumulative: [counter(), counter(), counter()],
    reached: [0, 0],
  };
}

type TurnData = {
  turn: number;
  presenter: string;
  candidates: number;
  /** Placar de cada rodada (índice 0-2); `undefined` se o turno não chegou lá. */
  scored: (Counter | undefined)[];
  hints: (string | undefined)[];
  /** Palpites do turno, para achar a primeira rodada de acerto de cada palpiteiro. */
  guesses: { by: string; round: number; target: string }[];
  /** Alvo revelado no fim do turno; `undefined` enquanto não se sabe (partida incompleta). */
  target: string | undefined;
  /** Índice em `round1Hints` da dica da rodada 1, para preencher o dossiê no fim. */
  round1Index: number | undefined;
};

/** Um participante é "Claude" quando o dossiê é `claude` (reserva: o id do modelo contém `claude`). */
export function isClaude(participant: { dossier: string; model: string }): boolean {
  return participant.dossier === "claude" || participant.model.toLowerCase().includes("claude");
}

export function analyzeMatch(match: Match): MatchAnalysis {
  const claudeIds = new Set(match.participants.filter(isClaude).map((p) => p.id));
  const dossierOf = new Map(match.participants.map((p) => [p.id, p.dossier]));
  const claude = emptyKindTally();
  const others = emptyKindTally();
  const countText = (kind: TextKind, author: string, text: string) => {
    const tally = (claudeIds.has(author) ? claude : others)[kind];
    tally.texts++;
    if (hasApology(text)) tally.apologies++;
  };

  const turns = new Map<number, TurnData>();
  const revealed = new Set<string>();
  let scores: Record<string, number> | null = null;
  const round1Hints: RoundOneHint[] = [];
  let round1HintsWithDigit = 0;
  let guesses = 0;
  let quips = 0;
  let quipChars = 0;
  let quipsEchoingHint = 0;
  // Reveladas ao fim de cada turno, para saber o que já estava fora antes do seguinte.
  const turnOrder: TurnData[] = [];

  for (const event of match.events as MatchEvent[]) {
    switch (event.type) {
      case "turn_started": {
        // Candidatos = participantes − apresentador − alvos já revelados (o apresentador é o alvo
        // revelado no turno anterior, então sai uma vez só).
        const out = new Set(revealed);
        out.add(event.presenter);
        const data: TurnData = {
          turn: event.turn,
          presenter: event.presenter,
          candidates: match.participants.filter((p) => !out.has(p.id)).length,
          scored: [undefined, undefined, undefined],
          hints: [undefined, undefined, undefined],
          guesses: [],
          target: undefined,
          round1Index: undefined,
        };
        turns.set(event.turn, data);
        turnOrder.push(data);
        break;
      }
      case "hint_given": {
        const data = turns.get(event.turn);
        if (!data) break;
        data.hints[event.round - 1] = event.text;
        countText("hint", data.presenter, event.text);
        if (event.round === 1) {
          data.round1Index = round1Hints.length;
          round1Hints.push({ dossier: null, text: event.text });
          if (/\d/.test(event.text)) round1HintsWithDigit++;
        }
        break;
      }
      case "guess_made": {
        guesses++;
        turns.get(event.turn)?.guesses.push({
          by: event.by,
          round: event.round,
          target: event.target,
        });
        if (event.quip === undefined) break;
        quips++;
        quipChars += event.quip.length;
        countText("quip", event.by, event.quip);
        // Eco: compara com a dica da rodada a que o palpite responde.
        const hint = turns.get(event.turn)?.hints[event.round - 1];
        if (
          hint !== undefined &&
          shareOf(significantWords(event.quip), significantWords(hint)) >= QUIP_OVERLAP_THRESHOLD
        )
          quipsEchoingHint++;
        break;
      }
      case "round_scored": {
        const data = turns.get(event.turn);
        if (data) data.scored[event.round - 1] = { hits: event.hits, total: event.total };
        break;
      }
      case "friend_revealed": {
        revealed.add(event.target);
        const data = turns.get(event.turn);
        if (data) {
          data.target = event.target;
          const hint = data.round1Index === undefined ? undefined : round1Hints[data.round1Index];
          if (hint) hint.dossier = dossierOf.get(event.target) ?? null;
        }
        break;
      }
      case "thanks_given":
        countText("thanks", event.by, event.text);
        break;
      case "gift_chosen":
        countText("gift", event.by, `${event.gift.name} ${event.gift.line}`);
        break;
      case "match_finished":
        scores = event.scores;
        break;
      default:
        break;
    }
  }

  const open = emptyTally();
  const closed = emptyTally();
  for (const data of turnOrder) {
    const tally = data.candidates >= OPEN_TURN_MIN_CANDIDATES ? open : closed;
    if (data.scored[0] === undefined) continue; // turno sem rodada pontuada (partida incompleta)
    tally.turns++;
    for (const r of ROUND_INDEXES) {
      const scored = data.scored[r];
      if (!scored) continue;
      tally.rounds[r].hits += scored.hits;
      tally.rounds[r].total += scored.total;
      if (r > 0) tally.reached[(r - 1) as 0 | 1]++;
    }
    // Acumulado de verdade: cada palpiteiro conta como acerto a partir da primeira rodada em que
    // acertou (mesmo que erre depois). Só dá para resolver com o alvo revelado.
    if (data.target === undefined) continue;
    const firstHit = new Map<string, number>();
    for (const guess of data.guesses) {
      if (!firstHit.has(guess.by)) firstHit.set(guess.by, Number.POSITIVE_INFINITY);
      if (guess.target === data.target && guess.round < (firstHit.get(guess.by) ?? 0))
        firstHit.set(guess.by, guess.round);
    }
    for (const r of ROUND_INDEXES) {
      tally.cumulative[r].total += firstHit.size;
      for (const round of firstHit.values()) if (round <= r + 1) tally.cumulative[r].hits++;
    }
  }

  return {
    id: match.id,
    participants: match.participants.length,
    open,
    closed,
    scores,
    round1Hints,
    round1HintsWithDigit,
    guesses,
    quips,
    quipChars,
    quipsEchoingHint,
    claude,
    others,
  };
}

// ---------------------------------------------------------------------------------------------
// Estatísticas (taxas) de um conjunto de partidas. Chaves estáveis: são o formato do `--json`.

export type TurnGroupStats = {
  turns: number;
  /** Taxa de acerto (acertos/total) por dica 1, 2 e 3, só dos turnos que chegaram nela; `null` se nenhum. */
  hitRateByHint: [number | null, number | null, number | null];
  /** Taxa acumulada até a dica k: palpiteiros que já tinham acertado até ali (mesmo que errem depois). */
  cumulativeHitRate: [number | null, number | null, number | null];
  /** Fração dos turnos do grupo que chegaram à dica 2 e à dica 3. */
  reachedHint: [number | null, number | null];
};

export type Spread = {
  /** Maior − menor pontuação; `null` se a partida não terminou. */
  spread: number | null;
  /** O primeiro colocado é único (sem empate no topo). */
  uniqueWinner: boolean | null;
};

export type LadderStats = {
  matches: number;
  open: TurnGroupStats;
  closed: TurnGroupStats;
  all: TurnGroupStats;
  /** Um item por partida lida com placar final. */
  scoreboards: Spread[];
  minSpread: number | null;
  avgSpread: number | null;
  /** Partidas com vencedor único / partidas com placar. */
  uniqueWinners: { count: number; of: number };
  round1Hints: number;
  round1HintsWithDigit: number;
  round1DigitRate: number | null;
  quips: {
    guesses: number;
    present: number;
    presenceRate: number | null;
    avgLength: number | null;
    echoRate: number | null;
  };
  apology: { claude: ApologyStats; others: ApologyStats };
};

export type ApologyCell = { texts: number; withApology: number; rate: number | null };
/** Desculpas de um grupo de autores (Claude ou os demais), no total e por tipo de texto. */
export type ApologyStats = ApologyCell & { byKind: Record<TextKind, ApologyCell> };

function ratio(part: number, whole: number): number | null {
  return whole === 0 ? null : part / whole;
}

function mergeTallies(tallies: TurnTally[]): TurnTally {
  const out = emptyTally();
  for (const t of tallies) {
    out.turns += t.turns;
    for (const r of ROUND_INDEXES) {
      out.rounds[r].hits += t.rounds[r].hits;
      out.rounds[r].total += t.rounds[r].total;
      out.cumulative[r].hits += t.cumulative[r].hits;
      out.cumulative[r].total += t.cumulative[r].total;
    }
    out.reached[0] += t.reached[0];
    out.reached[1] += t.reached[1];
  }
  return out;
}

function groupStats(t: TurnTally): TurnGroupStats {
  const rate = (c: Counter) => ratio(c.hits, c.total);
  return {
    turns: t.turns,
    hitRateByHint: [rate(t.rounds[0]), rate(t.rounds[1]), rate(t.rounds[2])],
    cumulativeHitRate: [rate(t.cumulative[0]), rate(t.cumulative[1]), rate(t.cumulative[2])],
    reachedHint: [ratio(t.reached[0], t.turns), ratio(t.reached[1], t.turns)],
  };
}

function spreadOf(scores: Record<string, number> | null): Spread {
  if (scores === null) return { spread: null, uniqueWinner: null };
  const values = Object.values(scores);
  if (values.length === 0) return { spread: null, uniqueWinner: null };
  const max = Math.max(...values);
  return {
    spread: max - Math.min(...values),
    uniqueWinner: values.filter((v) => v === max).length === 1,
  };
}

export function summarize(analyses: MatchAnalysis[]): LadderStats {
  const open = mergeTallies(analyses.map((a) => a.open));
  const closed = mergeTallies(analyses.map((a) => a.closed));
  const scoreboards = analyses.filter((a) => a.scores !== null).map((a) => spreadOf(a.scores));
  const spreads = scoreboards.map((s) => s.spread ?? 0);
  const sum = (pick: (a: MatchAnalysis) => number) => analyses.reduce((acc, a) => acc + pick(a), 0);
  const quips = sum((a) => a.quips);
  const apologyStats = (pick: (a: MatchAnalysis) => KindTally): ApologyStats => {
    const cell = (texts: number, withApology: number): ApologyCell => ({
      texts,
      withApology,
      rate: ratio(withApology, texts),
    });
    const kindCell = (kind: TextKind) =>
      cell(
        sum((a) => pick(a)[kind].texts),
        sum((a) => pick(a)[kind].apologies),
      );
    const byKind = {
      hint: kindCell("hint"),
      quip: kindCell("quip"),
      thanks: kindCell("thanks"),
      gift: kindCell("gift"),
    };
    const total = TEXT_KINDS.reduce(
      (acc, kind) => ({
        texts: acc.texts + byKind[kind].texts,
        withApology: acc.withApology + byKind[kind].withApology,
      }),
      { texts: 0, withApology: 0 },
    );
    return { ...cell(total.texts, total.withApology), byKind };
  };
  const hints = sum((a) => a.round1Hints.length);
  const digits = sum((a) => a.round1HintsWithDigit);
  return {
    matches: analyses.length,
    open: groupStats(open),
    closed: groupStats(closed),
    all: groupStats(mergeTallies([open, closed])),
    scoreboards,
    minSpread: spreads.length === 0 ? null : Math.min(...spreads),
    avgSpread: spreads.length === 0 ? null : spreads.reduce((a, b) => a + b, 0) / spreads.length,
    uniqueWinners: {
      count: scoreboards.filter((s) => s.uniqueWinner).length,
      of: scoreboards.length,
    },
    round1Hints: hints,
    round1HintsWithDigit: digits,
    round1DigitRate: ratio(digits, hints),
    quips: {
      guesses: sum((a) => a.guesses),
      present: quips,
      presenceRate: ratio(
        quips,
        sum((a) => a.guesses),
      ),
      avgLength: ratio(
        sum((a) => a.quipChars),
        quips,
      ),
      echoRate: ratio(
        sum((a) => a.quipsEchoingHint),
        quips,
      ),
    },
    apology: {
      claude: apologyStats((a) => a.claude),
      others: apologyStats((a) => a.others),
    },
  };
}

export type ReuseCell = { total: number; distinct: number; reused: number };
/** Reuso de fatos nas dicas da rodada 1, agrupadas pelo dossiê do alvo (informativo). */
export type ReuseStats = ReuseCell & { byDossier: (ReuseCell & { dossier: string })[] };

/** Dica da rodada 1 de turno sem alvo revelado. */
const UNKNOWN_DOSSIER = "(desconhecido)";

/**
 * Quantas dicas da rodada 1 são realmente distintas. Só compara dicas sobre o mesmo dossiê (o mesmo
 * alvo): idênticas ou com ≥50% das palavras significativas em comum contam como reuso.
 */
export function factReuse(hints: RoundOneHint[]): ReuseStats {
  const groups = new Map<string, Set<string>[]>();
  const cells = new Map<string, ReuseCell>();
  for (const hint of hints) {
    const dossier = hint.dossier ?? UNKNOWN_DOSSIER;
    const kept = groups.get(dossier) ?? [];
    const cell = cells.get(dossier) ?? { total: 0, distinct: 0, reused: 0 };
    const words = significantWords(hint.text);
    cell.total++;
    if (kept.some((other) => overlap(words, other) >= REUSE_OVERLAP_THRESHOLD)) cell.reused++;
    else {
      kept.push(words);
      cell.distinct++;
    }
    groups.set(dossier, kept);
    cells.set(dossier, cell);
  }
  const byDossier = [...cells.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([dossier, cell]) => ({ dossier, ...cell }));
  return {
    total: hints.length,
    distinct: byDossier.reduce((acc, c) => acc + c.distinct, 0),
    reused: byDossier.reduce((acc, c) => acc + c.reused, 0),
    byDossier,
  };
}

// ---------------------------------------------------------------------------------------------
// Faixas de aceite (plano M4-04 §5) e relatório completo.

export type BandStatus = "OK" | "FORA" | "n/d";

export type BandCheck = {
  id: string;
  label: string;
  /** Valor medido, já legível (ex.: `12,5%`). */
  value: string;
  /** Faixa esperada, legível (ex.: `10-45%`). */
  band: string;
  status: BandStatus;
};

export type MatchLine = { id: string; stats: LadderStats };

export type LadderReport = {
  perMatch: MatchLine[];
  pooled: LadderStats;
  reuse: ReuseStats;
  bands: BandCheck[];
  warnings: string[];
};

export function formatPercent(fraction: number | null): string {
  return fraction === null ? "-" : `${(fraction * 100).toFixed(1).replace(".", ",")}%`;
}

function formatNumber(value: number | null): string {
  return value === null ? "-" : String(Math.round(value * 10) / 10).replace(".", ",");
}

function rangeCheck(
  id: string,
  label: string,
  value: number | null,
  min: number | null,
  max: number | null,
  show: (v: number | null) => string,
  band: string,
): BandCheck {
  const status: BandStatus =
    value === null
      ? "n/d"
      : (min === null || value >= min) && (max === null || value <= max)
        ? "OK"
        : "FORA";
  return { id, label, value: show(value), band, status };
}

export function checkBands(pooled: LadderStats): BandCheck[] {
  const pct = formatPercent;
  const allUnique =
    pooled.uniqueWinners.of > 0 && pooled.uniqueWinners.count === pooled.uniqueWinners.of;
  const spreadOk = pooled.minSpread !== null && pooled.minSpread >= 4;
  const a5: BandCheck = {
    id: "A5",
    label: "Vencedor único e dispersão (máx − mín)",
    value: `${pooled.uniqueWinners.count}/${pooled.uniqueWinners.of} únicos; dispersão mín. ${formatNumber(pooled.minSpread)}`,
    band: "vencedor único em todas; dispersão ≥ 4",
    status: pooled.uniqueWinners.of === 0 ? "n/d" : allUnique && spreadOk ? "OK" : "FORA",
  };
  return [
    rangeCheck(
      "A1",
      "Acerto na dica 1, turnos abertos",
      pooled.open.hitRateByHint[0],
      0.1,
      0.45,
      pct,
      "10-45%",
    ),
    rangeCheck(
      "A2",
      "Acerto acumulado até a dica 2, turnos abertos",
      pooled.open.cumulativeHitRate[1],
      0.45,
      0.85,
      pct,
      "45-85%",
    ),
    rangeCheck(
      "A3",
      "Acerto acumulado até a dica 3, todos os turnos",
      pooled.all.cumulativeHitRate[2],
      0.85,
      null,
      pct,
      "≥ 85%",
    ),
    rangeCheck(
      "A4a",
      "Turnos abertos que chegam à dica 2",
      pooled.open.reachedHint[0],
      0.6,
      null,
      pct,
      "≥ 60%",
    ),
    rangeCheck(
      "A4b",
      "Turnos abertos que chegam à dica 3",
      pooled.open.reachedHint[1],
      0.2,
      0.6,
      pct,
      "20-60%",
    ),
    a5,
    rangeCheck(
      "A7",
      "Dicas da rodada 1 com dígito",
      pooled.round1DigitRate,
      null,
      0.25,
      pct,
      "≤ 25%",
    ),
    rangeCheck("A8a", "Comentários: presença", pooled.quips.presenceRate, 0.5, 0.9, pct, "50-90%"),
    rangeCheck(
      "A8b",
      "Comentários: tamanho médio (caracteres)",
      pooled.quips.avgLength,
      null,
      80,
      formatNumber,
      "≤ 80",
    ),
    rangeCheck(
      "A8c",
      "Comentários ecoando a dica (≥30% das palavras ≥4 letras ou números do comentário aparecem na dica)",
      pooled.quips.echoRate,
      null,
      0.15,
      pct,
      "≤ 15%",
    ),
    rangeCheck(
      "A9a",
      "Desculpas nos textos do Claude",
      pooled.apology.claude.rate,
      null,
      0.35,
      pct,
      "≤ 35%",
    ),
    rangeCheck(
      "A9b",
      "Desculpas nos textos dos demais",
      pooled.apology.others.rate,
      null,
      0.03,
      pct,
      "≤ 3%",
    ),
  ];
}

/** Monta o relatório: por partida e agregado (taxas sobre as contagens somadas, não média de taxas). */
export function buildReport(matches: Match[], warnings: string[] = []): LadderReport {
  const analyses = matches.map(analyzeMatch);
  const pooled = summarize(analyses);
  return {
    perMatch: analyses.map((a) => ({ id: a.id, stats: summarize([a]) })),
    pooled,
    reuse: factReuse(analyses.flatMap((a) => a.round1Hints)),
    bands: checkBands(pooled),
    warnings,
  };
}

// ---------------------------------------------------------------------------------------------
// Texto em pt-BR.

function pad(text: string, width: number): string {
  return text + " ".repeat(Math.max(0, width - [...text].length));
}

function table(rows: string[][]): string[] {
  const widths =
    rows[0]?.map((_, col) => Math.max(...rows.map((r) => [...(r[col] ?? "")].length))) ?? [];
  return rows.map((row) =>
    row
      .map((cell, col) => pad(cell, widths[col] ?? 0))
      .join("  ")
      .trimEnd(),
  );
}

function groupRows(title: string, g: TurnGroupStats): string[] {
  const pct = formatPercent;
  return [
    title,
    `  turnos: ${g.turns}`,
    `  acerto na dica 1 / 2 / 3: ${g.hitRateByHint.map(pct).join(" / ")}`,
    `  acumulado até a dica 1 / 2 / 3: ${g.cumulativeHitRate.map(pct).join(" / ")}`,
    `  turnos que chegam à dica 2 / 3: ${g.reachedHint.map(pct).join(" / ")}`,
  ];
}

const KIND_TITLES: Record<TextKind, string> = {
  hint: "dicas",
  quip: "comentários",
  thanks: "agradecimentos",
  gift: "presentes",
};

function apologyLine(a: ApologyStats): string {
  const cell = (c: ApologyCell) => `${c.withApology}/${c.texts}`;
  const kinds = TEXT_KINDS.map((k) => `${KIND_TITLES[k]} ${cell(a.byKind[k])}`).join(", ");
  return `${cell(a)} (${formatPercent(a.rate)}) [${kinds}]`;
}

function matchRows(line: MatchLine): string[] {
  const s = line.stats;
  const sb = s.scoreboards[0];
  return [
    `Partida ${line.id}`,
    ...groupRows(" Turnos abertos (≥ 4 candidatos)", s.open),
    ...groupRows(" Turnos fechados", s.closed),
    ` Placar: dispersão ${formatNumber(sb?.spread ?? null)}, ${
      sb?.uniqueWinner === null || sb === undefined
        ? "sem placar"
        : sb.uniqueWinner
          ? "vencedor único"
          : "empate no topo"
    }`,
  ];
}

export function formatReport(report: LadderReport): string {
  const out: string[] = [];
  if (report.perMatch.length === 0) {
    out.push("Nenhuma partida lida.");
  } else {
    out.push("== Por partida ==");
    for (const line of report.perMatch) out.push("", ...matchRows(line));
    const p = report.pooled;
    out.push("", `== Agregado (${p.matches} partidas) ==`, "");
    out.push(...groupRows("Turnos abertos (≥ 4 candidatos)", p.open));
    out.push(...groupRows("Turnos fechados", p.closed));
    out.push(...groupRows("Todos os turnos", p.all));
    out.push(
      "",
      `Placar: dispersão mín. ${formatNumber(p.minSpread)}, média ${formatNumber(p.avgSpread)}; vencedor único em ${p.uniqueWinners.count}/${p.uniqueWinners.of}`,
      `Dicas da rodada 1 com dígito: ${p.round1HintsWithDigit}/${p.round1Hints} (${formatPercent(p.round1DigitRate)})`,
      `Comentários: ${p.quips.present}/${p.quips.guesses} palpites (${formatPercent(p.quips.presenceRate)}), média ${formatNumber(p.quips.avgLength)} caracteres, ${formatPercent(p.quips.echoRate)} ecoam a dica`,
      `Desculpas: Claude ${apologyLine(p.apology.claude)}`,
      `Desculpas: demais ${apologyLine(p.apology.others)}`,
      '  Nota: piadas de outros modelos sobre o Claude pedir desculpas contam em "demais".',
      `Reuso de fatos (informativo; mesmo dossiê, ≥50% das palavras): ${report.reuse.distinct} dicas distintas de ${report.reuse.total} na rodada 1 (${report.reuse.reused} reaproveitadas)`,
      ...report.reuse.byDossier.map(
        (d) => `  ${d.dossier}: ${d.distinct} distintas de ${d.total} (${d.reused} reaproveitadas)`,
      ),
    );
    out.push("", "== Faixas de aceite (plano M4-04 §5) ==");
    out.push(
      ...table([
        ["", "Métrica", "Medido", "Faixa", "Situação"],
        ...report.bands.map((b) => ["", `${b.id} ${b.label}`, b.value, b.band, b.status]),
      ]).map((line) => line.trimStart()),
    );
  }
  return `${out.join("\n")}\n`;
}
