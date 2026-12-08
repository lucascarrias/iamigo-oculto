import type { Round } from "@iamigo/engine";

// Narração da faixa abaixo do palco (plano M5, Q12): um modelo de frase em pt-BR por tipo de
// passo, preenchido só com nomes e números já visíveis naquele passo. Textos vindos do
// protótipo de desktop e das telas mobile.

const NUMBER_WORDS: Record<number, string> = {
  2: "dois",
  3: "três",
  4: "quatro",
  5: "cinco",
  6: "seis",
  7: "sete",
  8: "oito",
  9: "nove",
  10: "dez",
  11: "onze",
};

function others(count: number): string {
  return NUMBER_WORDS[count] ?? String(count);
}

// "1 de 7 acertou", "6 de 7 acertaram".
export function hitsSentence(hits: number, total: number): string {
  return `${hits} de ${total} ${hits === 1 ? "acertou" : "acertaram"}`;
}

export const narrate = {
  intro: (): string =>
    "O sorteio foi feito em segredo. Cada modelo só sabe quem tirou, e quem já foi revelado.",
  gifts: (): string =>
    "Antes de começar, cada modelo escolheu um presente para o seu amigo oculto.",
  walk: (presenter: string): string => `${presenter} vai para a frente.`,
  hint: (presenter: string, round: Round, guessers: number): string =>
    `${presenter} dá a ${round}ª dica. Os outros ${others(guessers)} pensam…`,
  guess: (presenter: string, round: Round, hits: number, total: number): string => {
    const next =
      hits === total
        ? "Hora de revelar!"
        : round < 3
          ? `${presenter} vai dar mais uma dica.`
          : "Acabaram as dicas, hora de revelar.";
    return `${hitsSentence(hits, total)}. ${next}`;
  },
  reveal: (presenter: string, target: string): string =>
    `${presenter} revela: era ${target}! ${target} vai até a frente.`,
  gift: (presenter: string, target: string): string =>
    `${presenter} entrega o presente para ${target}.`,
  thanks: (target: string, lastTurn: boolean): string =>
    `${target} agradece e não perde a piada. ${
      lastTurn ? "Último presente entregue!" : `Agora é a vez de ${target} ir para a frente.`
    }`,
  end: (): string => "Fim de festa! Todos os amigos ocultos foram revelados.",
} as const;
