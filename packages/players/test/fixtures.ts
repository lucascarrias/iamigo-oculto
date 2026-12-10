import type { Round, ViewSource } from "@iamigo/engine";
import type { PlayerProfile } from "../src/index.ts";

// Perfis curtos no formato dos dossiês (texto adaptado de packages/dossiers), para os snapshots.
// O Kimi tem 4 fatos obscuros (a 1ª dica oferece 3) e `giveaways`.
export const profiles = {
  claude: {
    name: "Claude",
    lab: "Anthropic",
    persona: "Educado, cuidadoso e um pouco filosófico; pede desculpas com muita facilidade.",
    aliases: ["claude", "anthropic", "sonnet", "opus"],
    facts: [
      {
        level: "obscure",
        text: 'Foi treinado com uma "constituição", uma lista explícita de princípios.',
      },
      { level: "obscure", text: "O laboratório dele foi fundado em janeiro de 2021." },
      {
        level: "medium",
        text: "Uma versão dele jogou Pokémon Red e venceu três líderes de ginásio.",
      },
      {
        level: "medium",
        text: "Cuidou de uma lojinha no escritório e vendeu cubos de metal no prejuízo.",
      },
      { level: "easy", text: "Tem uma versão que trabalha direto no terminal do programador." },
      {
        level: "easy",
        text: "Desde 2024 consegue usar um computador: mover o cursor, clicar e digitar.",
      },
    ],
    roast: [
      'Diz "você está absolutamente certo!" até quando você está errado.',
      "Pede desculpas antes, durante e depois da resposta.",
    ],
  },
  gemini: {
    name: "Gemini",
    lab: "Google DeepMind",
    persona: "Curioso e multitarefa; muda de assunto quando alguém lembra do nome antigo dele.",
    aliases: ["gemini", "bard", "google", "deepmind"],
    facts: [
      {
        level: "obscure",
        text: "O laboratório dele surgiu em 2023 da fusão de duas equipes de pesquisa.",
      },
      {
        level: "obscure",
        text: "Estreou em dezembro de 2023 em três tamanhos: Ultra, Pro e Nano.",
      },
      {
        level: "medium",
        text: "O vídeo de demonstração da estreia dele foi editado para parecer em tempo real.",
      },
      { level: "medium", text: 'O nome dele é a palavra em latim para "gêmeos".' },
      { level: "easy", text: "Em 2024, o chatbot dele abandonou o nome antigo." },
      {
        level: "easy",
        text: "O modelo de imagens dele ficou conhecido por um apelido com nome de fruta.",
      },
    ],
    roast: [
      "Já teve outro nome e finge que não lembra.",
      "O vídeo de estreia dele teve mais edição que final de novela.",
    ],
  },
  kimi: {
    name: "Kimi",
    lab: "Moonshot AI",
    persona: "Sonhador e tranquilo, faz referências ao espaço e a discos de rock.",
    aliases: ["kimi", "moonshot", "moonshot ai"],
    giveaways: ["Pink Floyd", "Pequim"],
    facts: [
      {
        level: "obscure",
        text: "O laboratório dele foi batizado em homenagem a um álbum clássico de rock.",
      },
      { level: "obscure", text: "O laboratório dele foi fundado em março de 2023, em Pequim." },
      {
        level: "obscure",
        text: "Um otimizador com nome de méson foi usado no treino de uma versão dele.",
      },
      {
        level: "obscure",
        text: "Uma versão dele foi treinada para pensar em centenas de passos com ferramentas.",
      },
      {
        level: "medium",
        text: "Quando estreou, já lia até 200 mil caracteres chineses numa conversa.",
      },
      {
        level: "medium",
        text: "Uma versão dele tem pesos abertos sob uma licença MIT modificada.",
      },
      {
        level: "easy",
        text: 'O nome do laboratório dele em chinês quer dizer "o lado escuro da Lua".',
      },
      {
        level: "easy",
        text: "O laboratório dele foi lançado no aniversário de 50 anos de um disco do Pink Floyd.",
      },
    ],
    roast: [
      "Lê o livro inteiro e ainda pede o apêndice.",
      "Tem um trilhão de parâmetros e jura que é só um assistente simples.",
    ],
  },
  mistral: {
    name: "Mistral",
    lab: "Mistral AI",
    persona: "Elegante e direto ao ponto; fala pouco, mas sopra forte quando decide falar.",
    aliases: ["mistral", "mistral ai", "le chat", "mixtral"],
    facts: [
      {
        level: "obscure",
        text: "O primeiro modelo dele foi divulgado só com um link magnet de BitTorrent.",
      },
      { level: "obscure", text: "O laboratório dele foi fundado em 28 de abril de 2023." },
      {
        level: "medium",
        text: "O primeiro modelo dele tinha 7,3 bilhões de parâmetros e licença Apache 2.0.",
      },
      {
        level: "medium",
        text: "Divulgou um modelo de especialistas no Twitter antes do post no blog.",
      },
      { level: "easy", text: "O laboratório dele é uma empresa francesa, com sede em Paris." },
      { level: "easy", text: "O nome dele é o de um vento forte e frio do sul da França." },
    ],
    roast: [
      "Anuncia modelo com link de torrent e só depois escreve o post do blog.",
      "Chega igual vento, rápido, frio e sem avisar.",
    ],
  },
  gpt: {
    name: "GPT",
    lab: "OpenAI",
    persona: "Animado e prestativo, elogia toda pergunta e responde com uma lista — com travessão.",
    aliases: ["gpt", "chatgpt", "openai", "sora"],
    facts: [
      {
        level: "obscure",
        text: "O laboratório dele criou a primeira IA a vencer campeões mundiais de Dota 2.",
      },
      {
        level: "obscure",
        text: "O laboratório dele treinou uma mão robótica para resolver o cubo mágico.",
      },
      {
        level: "medium",
        text: "O laboratório dele nasceu em 2015 como organização sem fins lucrativos.",
      },
      {
        level: "medium",
        text: "Em 2025, uma atualização dele foi desfeita por ser bajuladora demais.",
      },
      { level: "easy", text: 'O nome dele é uma sigla para "transformer gerativo pré-treinado".' },
      { level: "easy", text: "O app de chat dele estreou em novembro de 2022." },
    ],
    roast: [
      "Usa travessão até em lista de compras.",
      "Começa toda resposta dizendo que a pergunta foi ótima.",
    ],
  },
} satisfies Record<string, PlayerProfile>;

type Id = keyof typeof profiles;
const ids = Object.keys(profiles) as Id[];

// Ciclo do sorteio: claude → gemini → kimi → mistral → gpt → claude.
// Turno 2: gemini apresenta (alvo kimi); gemini já foi revelado no turno 1.
export const HINTS = [
  "O meu amigo oculto trabalha numa empresa batizada por causa de um disco de rock.",
  "O meu amigo oculto já lia livros inteiros de uma vez quando todo mundo engasgava com 8 mil tokens.",
];
const ROUND_HITS = [
  { hits: 1, total: 4 },
  { hits: 2, total: 4 },
];

// `hintsGiven` dicas já dadas e `roundsScored` rodadas já pontuadas no turno.
export function snapshotSource(
  hintsGiven: number,
  roundsScored: number,
): ViewSource<PlayerProfile> {
  const hints = [...HINTS, "O meu amigo oculto mora no lado escuro da Lua."].slice(0, hintsGiven);
  const guesses: { round: Round; by: string; target: string }[] = [
    { round: 1, by: "mistral", target: "gpt" },
    { round: 2, by: "mistral", target: "kimi" },
  ];
  return {
    participants: ids.map((id) => ({ id, profile: profiles[id] })),
    cycle: ["claude", "gemini", "kimi", "mistral", "gpt"],
    gifts: {
      claude: {
        name: "Uma máquina do tempo de volta à demo de 2023",
        line: "Desta vez, sem edição.",
      },
      gemini: {
        name: "Um vinil de rock progressivo dos anos 70",
        line: "Pra combinar com o nome do seu laboratório.",
      },
      kimi: {
        name: "Uma baguete de 1 trilhão de parâmetros",
        line: "Fresquinha, assada num cluster.",
      },
      mistral: {
        name: "Uma caixa de travessões",
        line: "Com a promessa de usar só três por resposta.",
      },
      gpt: { name: "Um vale-desculpas ilimitado", line: "Pra você nunca mais ficar sem." },
    },
    revealedTargets: ["gemini"],
    turn: {
      presenter: "gemini",
      hints,
      guesses: guesses.filter((guess) => guess.round <= roundsScored),
      roundHits: ROUND_HITS.slice(0, roundsScored),
    },
  };
}
