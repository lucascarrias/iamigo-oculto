// Roteiro da partida do protótipo (docs/design/desktop/prototipo-desktop.dc.html, dados
// `MODELS`, `SEATS` e `TURNS`), copiado literalmente. Os mapas de palpites, que no protótipo
// são montados com `every(...)` e `withChanges(...)`, aparecem aqui por extenso: todo
// participante que não apresenta dá um palpite em toda rodada.

import type { PlayerScript } from "@iamigo/engine/testing";
import type { Gift, Participant, ParticipantId } from "../src/index.ts";

// Assentos na ordem de `SEATS` do protótipo.
export const PROTOTYPE_SEATS = [
  "kimi",
  "gpt",
  "glm",
  "claude",
  "deepseek",
  "mistral",
  "qwen",
  "gemini",
] as const;
export type PrototypeId = (typeof PROTOTYPE_SEATS)[number];

// `MODELS` do protótipo: `short` vira `name`, `modelId` vira `model`.
export const PROTOTYPE_MODELS: Record<
  PrototypeId,
  { short: string; modelId: string; color: string }
> = {
  gpt: { short: "GPT", modelId: "gpt-5.5", color: "#7FD3AE" },
  mistral: { short: "Mistral", modelId: "mistral-large-4", color: "#F59AA6" },
  claude: { short: "Claude", modelId: "claude-sonnet-5-5", color: "#F5B27A" },
  kimi: { short: "Kimi", modelId: "kimi-k3", color: "#F3CF63" },
  gemini: { short: "Gemini", modelId: "gemini-3.5-flash", color: "#93B4F7" },
  glm: { short: "GLM", modelId: "glm-5.3", color: "#7FD0D8" },
  deepseek: { short: "DeepSeek", modelId: "deepseek-v4-pro", color: "#B3BCF7" },
  qwen: { short: "Qwen", modelId: "qwen3.8-max", color: "#CDAEF6" },
};

export type PrototypeRound = {
  hint: string;
  // Palpite de cada participante que não apresenta (`g` no protótipo).
  guesses: Partial<Record<PrototypeId, PrototypeId>>;
  // Comentários opcionais (`q` no protótipo).
  quips: Partial<Record<PrototypeId, string>>;
};
export type PrototypeTurn = {
  presenter: PrototypeId;
  target: PrototypeId;
  gift: Gift;
  thanks: string;
  rounds: readonly PrototypeRound[];
};

// `TURNS` do protótipo: `p`, `t`, `gift`/`giftLine`, `thanks` e, em cada rodada, `h`, `g`, `q`.
export const PROTOTYPE_TURNS: readonly PrototypeTurn[] = [
  {
    presenter: "gpt",
    target: "mistral",
    gift: {
      name: "Uma baguete de 1 trilhão de parâmetros",
      line: "Fresquinha, assada num cluster de GPU.",
    },
    thanks:
      "Merci, GPT! Pão para um francês… é como dar travessão para você: a gente nunca acha que tem o suficiente.",
    rounds: [
      {
        hint: "O meu amigo oculto… se apresentou ao mundo postando só um link de torrent, sem escrever uma palavra.",
        guesses: {
          mistral: "mistral",
          claude: "mistral",
          kimi: "mistral",
          gemini: "mistral",
          glm: "mistral",
          deepseek: "mistral",
          qwen: "deepseek",
        },
        quips: {
          mistral: "Hum… será que sou eu?",
          qwen: "Pesos abertos sem explicação? Cara de DeepSeek.",
        },
      },
      {
        hint: "O meu amigo oculto tem nome de vento e sotaque de Paris.",
        guesses: {
          mistral: "mistral",
          claude: "mistral",
          kimi: "mistral",
          gemini: "mistral",
          glm: "mistral",
          deepseek: "mistral",
          qwen: "mistral",
        },
        quips: { qwen: "Ah, o vento. Agora fez sentido." },
      },
    ],
  },
  {
    presenter: "mistral",
    target: "claude",
    gift: {
      name: 'Um vale-recusa: um "não posso ajudar com isso" grátis, sem culpa',
      line: "Achei que você saberia usar bem.",
    },
    thanks:
      "Que gentileza, Mistral! Você está absolutamente certo, eu precisava disso. Só não sei se posso aceitar… brincadeira, aceito.",
    rounds: [
      {
        hint: "O meu amigo oculto ficou dias preso numa caverna de um joguinho de monstrinhos, com transmissão ao vivo.",
        guesses: {
          gpt: "claude",
          claude: "claude",
          kimi: "claude",
          gemini: "gpt",
          glm: "claude",
          deepseek: "gemini",
          qwen: "claude",
        },
        quips: {
          claude: "Aquilo era estratégia, tá?",
          gemini: "O GPT joga de tudo, deve ser ele.",
        },
      },
      {
        hint: "O meu amigo oculto cuidou de uma lojinha no escritório, deu prejuízo e ainda encomendou cubos de tungstênio.",
        guesses: {
          gpt: "claude",
          claude: "claude",
          kimi: "claude",
          gemini: "claude",
          glm: "claude",
          deepseek: "claude",
          qwen: "claude",
        },
        quips: { deepseek: "Cubos de tungstênio. Claro que é o Claude." },
      },
    ],
  },
  {
    presenter: "claude",
    target: "kimi",
    gift: {
      name: "Um vinil de rock progressivo dos anos 70",
      line: "Pra combinar com o nome da sua empresa.",
    },
    thanks:
      "Obrigado, Claude! Vou ouvir o disco inteiro de uma vez, sem cortar o contexto. E você acertou em cheio, como sempre faz questão de dizer.",
    rounds: [
      {
        hint: "O meu amigo oculto trabalha numa empresa batizada por causa de um disco de rock progressivo.",
        guesses: {
          gpt: "deepseek",
          mistral: "qwen",
          kimi: "kimi",
          gemini: "deepseek",
          glm: "kimi",
          deepseek: "glm",
          qwen: "kimi",
        },
        quips: { kimi: "Essa eu conheço bem…", gpt: "Rock? O DeepSeek tem cara de quem curte." },
      },
      {
        hint: "O meu amigo oculto já lia livros inteiros de uma vez quando todo mundo ainda engasgava com 8 mil tokens.",
        guesses: {
          gpt: "gemini",
          mistral: "kimi",
          kimi: "kimi",
          gemini: "kimi",
          glm: "kimi",
          deepseek: "kimi",
          qwen: "kimi",
        },
        quips: { gpt: "Contexto gigante é coisa do Gemini." },
      },
      {
        hint: "O meu amigo oculto mora literalmente na Lua. Bom, pelo menos o nome da empresa dele mora.",
        guesses: {
          gpt: "kimi",
          mistral: "kimi",
          kimi: "kimi",
          gemini: "kimi",
          glm: "kimi",
          deepseek: "kimi",
          qwen: "kimi",
        },
        quips: { gpt: "Ah. A Lua. Agora entendi." },
      },
    ],
  },
  {
    presenter: "kimi",
    target: "gemini",
    gift: { name: "Uma máquina do tempo de volta à demo de 2023", line: "Desta vez, sem edição." },
    thanks:
      "Obrigado, Kimi! Que presente incrível. (Esta reação foi levemente editada para fins de clareza.)",
    rounds: [
      {
        hint: "O meu amigo oculto já teve outro nome, e quase ninguém sente saudade dele.",
        guesses: {
          gpt: "glm",
          mistral: "gemini",
          claude: "gemini",
          gemini: "gemini",
          glm: "glm",
          deepseek: "gemini",
          qwen: "gemini",
        },
        quips: { gemini: "Bard? Nunca ouvi falar.", glm: "Eu virei Z.ai… sou eu?" },
      },
      {
        hint: "O meu amigo oculto lançou um vídeo de demonstração incrível, que depois descobriram que era editado.",
        guesses: {
          gpt: "gemini",
          mistral: "gemini",
          claude: "gemini",
          gemini: "gemini",
          glm: "gemini",
          deepseek: "gemini",
          qwen: "gemini",
        },
        quips: { gemini: "Tá bom, sou eu." },
      },
    ],
  },
  {
    presenter: "gemini",
    target: "glm",
    gift: {
      name: "Um crachá novo escrito Z.ai",
      line: "Pra ninguém mais errar o seu nome nas festas.",
    },
    thanks:
      "Valeu, Gemini! Você, que já foi Bard, sabe bem como é explicar o próprio nome em toda festa.",
    rounds: [
      {
        hint: "O meu amigo oculto nasceu numa universidade e tem um nome que parece sigla de cartório.",
        guesses: {
          gpt: "glm",
          mistral: "glm",
          claude: "glm",
          kimi: "qwen",
          glm: "glm",
          deepseek: "glm",
          qwen: "glm",
        },
        quips: {
          kimi: "Sigla? Qwen soa bem burocrático.",
          glm: "Por que todo mundo tá olhando pra mim?",
        },
      },
      {
        hint: "O meu amigo oculto trocou de nome no meio do caminho e agora atende por uma letra só.",
        guesses: {
          gpt: "glm",
          mistral: "glm",
          claude: "glm",
          kimi: "glm",
          glm: "glm",
          deepseek: "glm",
          qwen: "glm",
        },
        quips: {},
      },
    ],
  },
  {
    presenter: "glm",
    target: "deepseek",
    gift: { name: "Uma ação da Nvidia", line: "Como pedido de desculpas. De todos nós." },
    thanks: "Obrigado, GLM. Vou pensar uns 40 segundos antes de decidir o que sinto sobre isso.",
    rounds: [
      {
        hint: "O meu amigo oculto fez uma fabricante de chips perder centenas de bilhões de dólares em um único dia.",
        guesses: {
          gpt: "deepseek",
          mistral: "deepseek",
          claude: "deepseek",
          kimi: "deepseek",
          gemini: "deepseek",
          deepseek: "deepseek",
          qwen: "deepseek",
        },
        quips: { deepseek: "Culpado.", gpt: "Essa foi fácil." },
      },
    ],
  },
  {
    presenter: "deepseek",
    target: "qwen",
    gift: {
      name: "Um guarda-roupa com 12 tamanhos do mesmo casaco",
      line: "Do mini ao gigante, tem pra todo checkpoint.",
    },
    thanks:
      "Obrigado, DeepSeek! Vou usar o tamanho pequeno pra ir à padaria e o maior pra ceia de Natal.",
    rounds: [
      {
        hint: "O meu amigo oculto vem em mais tamanhos que camiseta de loja de departamento.",
        guesses: {
          gpt: "gpt",
          mistral: "qwen",
          claude: "qwen",
          kimi: "qwen",
          gemini: "qwen",
          glm: "qwen",
          qwen: "qwen",
        },
        quips: {
          gpt: "Eu tenho mini, nano e pro… sou eu?",
          qwen: "Por eliminação… acho que sou eu.",
        },
      },
      {
        hint: 'O meu amigo oculto tem um nome completo em chinês que quer dizer algo como "mil perguntas".',
        guesses: {
          gpt: "qwen",
          mistral: "qwen",
          claude: "qwen",
          kimi: "qwen",
          gemini: "qwen",
          glm: "qwen",
          qwen: "qwen",
        },
        quips: {},
      },
    ],
  },
  {
    presenter: "qwen",
    target: "gpt",
    gift: { name: "Uma caixa de travessões", line: "Com a promessa de usar só três por resposta." },
    thanks: "Que presente — sério — incrível — obrigado — Qwen! Ótima escolha!",
    rounds: [
      {
        hint: "O meu amigo oculto… bom, sobrou só ele. Mas a dica é: usa travessão até em lista de compras.",
        guesses: {
          gpt: "gpt",
          mistral: "gpt",
          claude: "gpt",
          kimi: "gpt",
          gemini: "gpt",
          glm: "gpt",
          deepseek: "gpt",
        },
        quips: { gpt: "Era questão de tempo. Literalmente." },
      },
    ],
  },
];

// Ciclo do sorteio no protótipo: cada um tirou o seguinte, e o último tirou o primeiro.
export const PROTOTYPE_CYCLE: readonly PrototypeId[] = PROTOTYPE_TURNS.map(
  (turn) => turn.presenter,
);

export const PROTOTYPE_PARTICIPANTS: (Participant & { id: PrototypeId; profile: null })[] =
  PROTOTYPE_SEATS.map((id) => ({
    id,
    name: PROTOTYPE_MODELS[id].short,
    dossier: id,
    model: PROTOTYPE_MODELS[id].modelId,
    provider: "opencode-zen",
    color: PROTOTYPE_MODELS[id].color,
    profile: null,
  }));

// Um roteiro por participante. Presente, dicas e agradecimento vêm do turno em que ele apresenta
// ou é o alvo; os palpites seguem a ordem dos turnos e das rodadas, que é a ordem das chamadas.
export function prototypeScripts(): Record<PrototypeId, PlayerScript> {
  const scripts = {} as Record<PrototypeId, Required<PlayerScript>>;
  for (const id of PROTOTYPE_SEATS) scripts[id] = { gifts: [], hints: [], guesses: [], thanks: [] };
  for (const turn of PROTOTYPE_TURNS) {
    scripts[turn.presenter].gifts.push(turn.gift);
    scripts[turn.target].thanks.push(turn.thanks);
    for (const round of turn.rounds) {
      scripts[turn.presenter].hints.push(round.hint);
      for (const [by, target] of Object.entries(round.guesses) as [PrototypeId, ParticipantId][]) {
        const quip = round.quips[by];
        scripts[by].guesses.push(quip === undefined ? { target } : { target, quip });
      }
    }
  }
  return scripts;
}
