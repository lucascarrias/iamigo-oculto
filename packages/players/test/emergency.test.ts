import {
  createRng,
  type GuessView,
  giftView,
  guessView,
  HINT_MAX_LENGTH,
  HINT_PREFIX,
  type HintView,
  hintView,
  thanksView,
} from "@iamigo/engine";
import { describe, expect, it } from "vitest";
import {
  codePointLength,
  EMERGENCY_GIFTS,
  EMERGENCY_HINTS,
  EMERGENCY_QUIPS,
  EMERGENCY_THANKS,
  emergencyGift,
  emergencyGuess,
  emergencyHint,
  emergencyThanks,
  findAliasLeak,
  type PlayerProfile,
  TEXT_LIMITS,
  validateGift,
  validateGuess,
  validateHint,
  validateThanks,
} from "../src/index.ts";
import { snapshotSource } from "./fixtures.ts";

// Nomes, apelidos e giveaways dos 12 dossiês (packages/dossiers/*.yaml). `players` não pode
// depender dos dossiês, então as listas ficam aqui como literais e devem espelhar os arquivos.
const DOSSIER_ALIASES: Record<string, { name: string; aliases: string[]; giveaways?: string[] }> = {
  claude: {
    name: "Claude",
    aliases: [
      "claude",
      "anthropic",
      "haiku",
      "sonnet",
      "sonnet 5",
      "opus",
      "claude opus",
      "claude code",
      "claudius",
      "mythos",
      "fable",
    ],
    giveaways: [
      "dario amodei",
      "daniela amodei",
      "amodei",
      "san francisco",
      "constitutional ai",
      "constitution",
      "constituição",
      "project vend",
      "artifacts",
      "computer use",
    ],
  },
  deepseek: {
    name: "DeepSeek",
    aliases: [
      "deepseek",
      "deep seek",
      "deepthink",
      "high-flyer",
      "r1",
      "deep-seek",
      "深度求索",
      "high flyer",
      "highflyer",
      "幻方",
      "v3",
      "v4",
      "deepseek-r1",
      "deepseek-v3",
      "deepseek-v4",
    ],
    giveaways: ["liang wenfeng", "梁文锋", "hangzhou", "baleia", "nvidia", "fire-flyer"],
  },
  gemini: {
    name: "Gemini",
    aliases: [
      "gemini",
      "gemini nano",
      "bard",
      "google",
      "deepmind",
      "google deepmind",
      "gemma",
      "veo",
      "nano banana",
      "nano-banana",
      "gemini pro",
      "gemini flash",
      "gemini ultra",
      "gemini cli",
      "alphabet",
      "imagen",
      "antigravity",
      "notebooklm",
      "alphafold",
      "alphago",
    ],
    giveaways: [
      "sergey brin",
      "larry page",
      "sundar pichai",
      "demis hassabis",
      "mountain view",
      "london",
      "transformer",
      "android",
      "youtube",
      "chrome",
    ],
  },
  glm: {
    name: "GLM",
    aliases: [
      "glm",
      "glm-4.5",
      "glm-4.7",
      "glm-5",
      "glm-5.3",
      "glm 5",
      "chatglm",
      "chat glm",
      "autoglm",
      "zhipu",
      "zhipu ai",
      "zhipuai",
      "zhipu huazhang",
      "智谱",
      "智谱华章",
      "智谱清言",
      "z.ai",
      "z ai",
      "zai",
      "knowledge atlas",
    ],
  },
  gpt: {
    name: "GPT",
    aliases: [
      "gpt",
      "chatgpt",
      "chat gpt",
      "gpt-5",
      "o3",
      "o4",
      "4o",
      "openai",
      "open ai",
      "dall-e",
      "dalle",
      "sora",
      "codex",
      "chat-gpt",
      "gpt-4",
      "gpt-oss",
      "gpt-image",
      "o1",
      "dall e",
    ],
    giveaways: [
      "sam altman",
      "altman",
      "greg brockman",
      "mira murati",
      "ilya sutskever",
      "stargate",
      "san francisco",
      "microsoft",
      "ghibli",
      "strawberry",
      "whisper",
      "musk",
      "elon musk",
    ],
  },
  kimi: {
    name: "Kimi",
    aliases: [
      "kimi",
      "kimi k1.5",
      "kimi k2",
      "kimi k2.5",
      "kimi k2.6",
      "kimi k3",
      "kimi-k2",
      "kimi-k3",
      "kimi code",
      "kimi.ai",
      "k1.5",
      "k2",
      "k2.5",
      "k2.6",
      "k3",
      "moonshot",
      "moonshotai",
      "moonshot ai",
      "moonshot-ai",
      "月之暗面",
    ],
  },
  mistral: {
    name: "Mistral",
    aliases: [
      "mistral",
      "mistral ai",
      "mistralai",
      "mistral-ai",
      "mistral vibe",
      "le chat",
      "mixtral",
      "codestral",
      "pixtral",
      "magistral",
      "devstral",
      "ministral",
      "mathstral",
      "voxtral",
      "robostral",
      "shieldstral",
      "le chonk",
      "le chaton fat",
    ],
  },
  qwen: {
    name: "Qwen",
    aliases: [
      "qwen",
      "qwen2",
      "qwen2.5",
      "qwen3",
      "qwen3.5",
      "qwen3.8",
      "qwen4",
      "qwen chat",
      "qwen code",
      "qwen-image",
      "qwq",
      "alibaba",
      "alibaba cloud",
      "alibabacloud",
      "ali baba",
      "aliyun",
      "tongyi",
      "qianwen",
      "tongyi qianwen",
      "通义千问",
      "通义",
      "千问",
    ],
  },
  grok: {
    name: "Grok",
    aliases: [
      "grok",
      "grok 2",
      "grok 3",
      "grok 4",
      "grok 4.5",
      "grok 4.7",
      "grok-4",
      "grok-4.5",
      "grok-4.7",
      "supergrok",
      "super grok",
      "grok imagine",
      "grok build",
      "grok code",
      "grokipedia",
      "xai",
      "x.ai",
      "x ai",
      "spacexai",
      "spacexsi",
      "spacex super intelligence",
    ],
    giveaways: [
      "elon musk",
      "musk",
      "spacex",
      "tesla",
      "twitter",
      "colossus",
      "memphis",
      "heinlein",
      "guia do mochileiro das galáxias",
      "mochileiro das galáxias",
      "hitchhiker",
      "rudi",
    ],
  },
  minimax: {
    name: "MiniMax",
    aliases: [
      "minimax",
      "mini max",
      "mini-max",
      "minimax ai",
      "minimax group",
      "minimax-m1",
      "minimax-m2",
      "minimax-m3",
      "minimax m1",
      "minimax m2",
      "minimax m3",
      "minimax-01",
      "minimax agent",
      "abab",
      "稀宇科技",
      "稀宇",
    ],
    giveaways: [
      "yan junjie",
      "闫俊杰",
      "hailuo",
      "海螺",
      "talkie",
      "xingye",
      "星野",
      "xangai",
      "shanghai",
      "sensetime",
      "mihoyo",
      "lightning attention",
      "teoria dos jogos",
    ],
  },
  meta: {
    name: "Muse",
    aliases: [
      "muse",
      "muse spark",
      "muse ember",
      "muse glimmer",
      "muse wonder",
      "muse-spark",
      "muse-ember",
      "meta",
      "meta ai",
      "meta.ai",
      "meta platforms",
      "meta superintelligence labs",
      "superintelligence labs",
      "msl",
      "facebook",
      "fair",
      "llama",
      "llama 2",
      "llama 3",
      "llama 4",
      "llama-4",
    ],
    giveaways: [
      "mark zuckerberg",
      "zuckerberg",
      "zuck",
      "alexandr wang",
      "yann lecun",
      "lecun",
      "menlo park",
      "instagram",
      "whatsapp",
      "messenger",
      "threads",
      "metaverso",
      "metaverse",
      "ray-ban",
      "cicero",
      "galactica",
      "blenderbot",
      "scale ai",
    ],
  },
  amazon: {
    name: "Ergo",
    aliases: [
      "ergo",
      "amazon ergo",
      "ergo 1.0",
      "ergo-1.0",
      "amazon-ergo",
      "amazon",
      "amazon.com",
      "aws",
      "amazon web services",
      "amazon nova",
      "amazon titan",
      "amazon q",
      "alexa",
      "alexa+",
      "rufus",
      "kiro",
      "bedrock",
      "amazon bedrock",
    ],
    giveaways: [
      "jeff bezos",
      "bezos",
      "andy jassy",
      "jassy",
      "seattle",
      "bellevue",
      "echo",
      "kindle",
      "prime video",
      "trainium",
      "inferentia",
      "amazonas",
      "rio amazonas",
      "cadabra",
      "re:invent",
      "reinvent",
    ],
  },
};

const ALL_WORDS = Object.values(DOSSIER_ALIASES).flatMap((entry) => [entry.name, ...entry.aliases]);

const giftV = giftView(snapshotSource(0, 0), "claude");
const baseHintV = hintView(snapshotSource(0, 0), "gemini");
const guessV = guessView(snapshotSource(1, 0), "mistral");
const thanksV = thanksView(snapshotSource(1, 1), "kimi");

// View de dica com o alvo trocado pelo nome e apelidos reais de um dossiê.
function hintViewFor(dossier: string): HintView<PlayerProfile> {
  const real = DOSSIER_ALIASES[dossier];
  if (real === undefined) throw new Error(dossier);
  return {
    ...baseHintV,
    target: {
      id: dossier,
      profile: {
        ...baseHintV.target.profile,
        name: real.name,
        aliases: real.aliases,
        giveaways: real.giveaways ?? [],
      },
    },
  };
}

const asJson = (json: unknown) => ({ text: "", json });

describe("banco de falas de emergência", () => {
  it("tem pelo menos 8 falas por ação, sem repetição", () => {
    for (const bank of [
      EMERGENCY_GIFTS.map((gift) => gift.name),
      EMERGENCY_GIFTS.map((gift) => gift.line),
      EMERGENCY_HINTS,
      EMERGENCY_QUIPS,
      EMERGENCY_THANKS,
    ]) {
      expect(bank.length).toBeGreaterThanOrEqual(8);
      expect(new Set(bank).size).toBe(bank.length);
    }
  });

  it("todo presente passa na validação do presente", () => {
    for (const gift of EMERGENCY_GIFTS) {
      expect(validateGift(asJson(gift), giftV)).toEqual({ ok: true, value: gift });
      expect(codePointLength(gift.name)).toBeLessThanOrEqual(TEXT_LIMITS.giftName);
      expect(codePointLength(gift.line)).toBeLessThanOrEqual(TEXT_LIMITS.giftLine);
    }
  });

  it("toda dica começa com o prefixo, cabe em 200 e passa na validação para os 12 dossiês", () => {
    for (const hint of EMERGENCY_HINTS) {
      expect(hint.startsWith(HINT_PREFIX)).toBe(true);
      expect(codePointLength(hint)).toBeLessThanOrEqual(HINT_MAX_LENGTH);
      for (const dossier of Object.keys(DOSSIER_ALIASES)) {
        expect(validateHint(asJson({ hint }), hintViewFor(dossier))).toEqual({
          ok: true,
          value: hint,
        });
      }
    }
  });

  it("todo comentário de palpite passa na validação com cada candidato", () => {
    for (const quip of EMERGENCY_QUIPS)
      for (const candidate of guessV.candidates)
        expect(validateGuess(asJson({ target: candidate.id, quip }), guessV)).toEqual({
          ok: true,
          value: { target: candidate.id, quip },
        });
  });

  it("todo agradecimento passa na validação do agradecimento", () => {
    for (const thanks of EMERGENCY_THANKS)
      expect(validateThanks(asJson({ thanks }), thanksV)).toEqual({ ok: true, value: thanks });
  });

  it("nenhuma fala cita nome ou apelido de modelo ou empresa dos dossiês", () => {
    const all = [
      ...EMERGENCY_GIFTS.flatMap((gift) => [gift.name, gift.line]),
      ...EMERGENCY_HINTS,
      ...EMERGENCY_QUIPS,
      ...EMERGENCY_THANKS,
    ];
    for (const line of all) expect(findAliasLeak(line, ALL_WORDS), line).toBeNull();
  });

  it("nenhuma fala pede desculpa ou perdão (tique compartilhado por todos os jogadores)", () => {
    const all = [
      ...EMERGENCY_GIFTS.flatMap((gift) => [gift.name, gift.line]),
      ...EMERGENCY_HINTS,
      ...EMERGENCY_QUIPS,
      ...EMERGENCY_THANKS,
    ];
    for (const line of all) expect(line, line).not.toMatch(/desculp|perd[aã]o/i);
  });
});

describe("escolhas de emergência", () => {
  it("seguem o RNG recebido", () => {
    expect(emergencyGift(createRng("x"))).toEqual(createRng("x").pick(EMERGENCY_GIFTS));
    expect(emergencyThanks(createRng("x"))).toBe(createRng("x").pick(EMERGENCY_THANKS));
    expect(emergencyHint(createRng("x"), baseHintV)).toBe(createRng("x").pick(EMERGENCY_HINTS));
  });

  it("dica de emergência pula falas que vazariam um apelido do alvo", () => {
    // Alvo inventado cujo apelido é uma palavra do banco: nenhuma fala com "contexto" sai.
    const view: HintView<PlayerProfile> = {
      ...baseHintV,
      target: {
        id: "x",
        profile: { ...baseHintV.target.profile, name: "X", aliases: ["contexto"] },
      },
    };
    for (let i = 0; i < 50; i++) {
      const hint = emergencyHint(createRng(`s${i}`), view);
      expect(validateHint(asJson({ hint }), view).ok).toBe(true);
    }
  });

  it("palpite de emergência é sempre um candidato da view, com comentário do banco", () => {
    const ids = guessV.candidates.map((candidate) => candidate.id);
    const seen = new Set<string>();
    for (let i = 0; i < 50; i++) {
      const value = emergencyGuess(createRng(`s${i}`), guessV);
      expect(ids).toContain(value.target);
      expect(EMERGENCY_QUIPS).toContain(value.quip);
      expect(validateGuess(asJson(value), guessV).ok).toBe(true);
      seen.add(value.target);
    }
    // Sementes diferentes espalham o palpite entre os candidatos.
    expect(seen.size).toBeGreaterThan(1);
  });

  it("palpite de emergência: mesma semente, mesmo palpite", () => {
    const view: GuessView<PlayerProfile> = guessV;
    expect(emergencyGuess(createRng("a"), view)).toEqual(emergencyGuess(createRng("a"), view));
  });
});
