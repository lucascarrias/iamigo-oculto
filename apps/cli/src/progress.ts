import type { MatchEvent } from "@iamigo/engine";

// Progresso da partida: uma linha por marco (presentes, cada dica pontuada, cada turno
// concluído, fim), com o custo acumulado dos eventos vistos até ali.

/**
 * Valor em dólar no formato brasileiro: `US$ 0,54` (duas casas, vírgula decimal). Abaixo de
 * um centavo, quatro casas (`US$ 0,0013`), para o começo da partida não parecer de graça.
 */
export function formatUsd(value: number): string {
  const absolute = Math.abs(value);
  const digits = absolute > 0 && absolute < 0.01 ? 4 : 2;
  const [integer = "0", decimals = ""] = absolute.toFixed(digits).split(".");
  const sign = value < 0 && Number(`${integer}.${decimals}`) > 0 ? "-" : "";
  return `${sign}US$ ${groupThousands(integer)},${decimals}`;
}

/** Inteiro com separador de milhar brasileiro: `155123` → `155.123`. */
export function formatInteger(value: number): string {
  const sign = value < 0 ? "-" : "";
  return `${sign}${groupThousands(String(Math.round(Math.abs(value))))}`;
}

function groupThousands(digits: string): string {
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
}

/** Custo informado no `meta` de um evento, se houver. */
export function eventCost(event: MatchEvent): number {
  return "meta" in event ? (event.meta?.usage?.costUsd ?? 0) : 0;
}

export type Progress = {
  /** Recebe os eventos novos de um lote e devolve as linhas de progresso (sem `\n`). */
  push(events: readonly MatchEvent[]): string[];
  /** Custo somado dos eventos vistos até agora. */
  readonly costUsd: number;
};

export function createProgress(): Progress {
  let costUsd = 0;
  let turns = 0;
  let gifts = 0;
  return {
    push(events) {
      const lines: string[] = [];
      for (const event of events) {
        costUsd += eventCost(event);
        const cost = formatUsd(costUsd);
        switch (event.type) {
          case "match_started":
            turns = event.participants.length;
            break;
          case "gift_chosen":
            gifts += 1;
            if (gifts === turns) lines.push(`presentes escolhidos (${gifts}/${turns}) · ${cost}`);
            break;
          case "round_scored":
            lines.push(
              `turno ${event.turn}/${turns} · dica ${event.round} · ` +
                `${event.hits}/${event.total} acertos · ${cost}`,
            );
            break;
          case "thanks_given":
            lines.push(`turno ${event.turn}/${turns} concluído · ${cost}`);
            break;
          case "match_finished":
            lines.push(`partida concluída · ${cost}`);
            break;
          default:
            break;
        }
      }
      return lines;
    },
    get costUsd() {
      return costUsd;
    },
  };
}
