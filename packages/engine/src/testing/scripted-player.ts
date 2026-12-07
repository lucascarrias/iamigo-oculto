import type { Answer, Player } from "../player.ts";
import type { Gift, ParticipantId } from "../schema.ts";
import type { PlayerView } from "../views.ts";

// Respostas consumidas na ordem das chamadas, separadamente para cada ação.
export type PlayerScript = {
  gifts?: Gift[];
  hints?: string[];
  guesses?: { target: ParticipantId; quip?: string }[];
  thanks?: string[];
};

type Action = PlayerView<unknown>["action"];

// Jogador de teste: respostas fixas (roteiro) ou calculadas a partir da view (função).
// Nunca devolve `meta`.
export function createScriptedPlayer<P>(
  id: ParticipantId,
  script: PlayerScript | ((view: PlayerView<P>) => unknown),
): Player<P> {
  if (typeof script === "function") {
    // O valor volta sem validação: quem valida é a máquina.
    const answer = async <T>(view: PlayerView<P>): Promise<Answer<T>> => ({
      value: script(view) as T,
    });
    return {
      id,
      chooseGift: (view) => answer(view),
      giveHint: (view) => answer(view),
      guess: (view) => answer(view),
      thank: (view) => answer(view),
    };
  }

  // Cópias: consumir o roteiro nunca altera o objeto recebido.
  const queues = {
    gifts: structuredClone(script.gifts ?? []),
    hints: structuredClone(script.hints ?? []),
    guesses: structuredClone(script.guesses ?? []),
    thanks: structuredClone(script.thanks ?? []),
  };
  const calls = { gifts: 0, hints: 0, guesses: 0, thanks: 0 };

  const next = <K extends keyof PlayerScript>(
    action: Action,
    key: K,
  ): NonNullable<PlayerScript[K]>[number] => {
    calls[key] += 1;
    const queue = queues[key] as NonNullable<PlayerScript[K]>[number][];
    const value = queue.shift();
    if (value === undefined)
      throw new Error(
        `Jogador roteirizado ${id}: roteiro esgotado para ${action} (${key}), chamada ${calls[key]}`,
      );
    return value;
  };

  return {
    id,
    chooseGift: async () => ({ value: next("chooseGift", "gifts") }),
    giveHint: async () => ({ value: next("giveHint", "hints") }),
    guess: async () => ({ value: next("guess", "guesses") }),
    thank: async () => ({ value: next("thank", "thanks") }),
  };
}
