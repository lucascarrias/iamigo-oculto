import {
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
  extractJson,
  findAliasLeak,
  giveawaysBlocked,
  guessResponseJsonSchema,
  guessResponseSchema,
  hintPrompt,
  type PlayerProfile,
  TEXT_LIMITS,
  type Validation,
  type ValidationFailure,
  validateGift,
  validateGuess,
  validateHint,
  validateThanks,
} from "../src/index.ts";
import { profiles, snapshotSource } from "./fixtures.ts";

// Views reais da engine, as mesmas usadas nos snapshots dos prompts.
const giftV = giftView(snapshotSource(0, 0), "claude"); // alvo: gemini
const hintV = hintView(snapshotSource(0, 0), "gemini"); // alvo: kimi
const guessV = guessView(snapshotSource(1, 0), "mistral"); // candidatos: claude, kimi, mistral, gpt
const thanksV = thanksView(snapshotSource(1, 1), "kimi");

// Listas de apelidos copiadas de packages/dossiers/{gpt,gemini,qwen,mistral,grok,minimax,meta,amazon}.yaml. `players` não
// pode depender dos dossiês, então elas ficam aqui como literais e devem espelhar os arquivos.
const REAL_ALIASES = {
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
  },
} as const;

function hintFor(name: string, aliases: readonly string[]): HintView<PlayerProfile> {
  return {
    ...hintV,
    target: { id: "alvo", profile: { ...profiles.kimi, name, aliases: [...aliases] } },
  };
}

const json = (value: unknown): string => JSON.stringify(value);
const hint = (text: string): string => json({ hint: text });
const P = HINT_PREFIX;

function failure<T>(result: Validation<T>): ValidationFailure {
  if (result.ok) throw new Error(`esperava falha, veio ${JSON.stringify(result.value)}`);
  return result.error;
}
function value<T>(result: Validation<T>): T {
  if (!result.ok) throw new Error(`esperava sucesso, veio ${JSON.stringify(result.error)}`);
  return result.value;
}

describe("extractJson", () => {
  const ok: [string, string, unknown][] = [
    ["JSON puro", '{"a":1}', { a: 1 }],
    ["espaços e quebras nas pontas", '\n  {"a":1}  \n', { a: 1 }],
    ["BOM no início", '﻿{"a":1}', { a: 1 }],
    ["cerca ```json", 'Aqui:\n```json\n{"a":1}\n```\nPronto.', { a: 1 }],
    ["cerca ``` sem linguagem", '```\n{"a":1}\n```', { a: 1 }],
    ["cerca ```JSON na mesma linha", '```JSON {"a":1}```', { a: 1 }],
    ["prosa antes e depois", 'Claro! Segue: {"a": 1} Espero ter ajudado.', { a: 1 }],
    ["chaves dentro de strings", 'ok {"a": "x } { y", "b": "\\"}"} fim', { a: "x } { y", b: '"}' }],
    ["objeto aninhado", 'r: {"a": {"b": [1, {"c": 2}]}}', { a: { b: [1, { c: 2 }] } }],
    ["dois objetos: o primeiro vence", '{"a":1}\n{"a":2}', { a: 1 }],
    ["chave solta antes do objeto", 'use {chaves} assim: {"a":1}', { a: 1 }],
    ["lista no topo (o formato é recusado depois)", "[1, 2]", [1, 2]],
    ["número no topo", "42", 42],
    [
      "JSON codificado duas vezes, com \\n escapado",
      json(json({ hint: "linha 1\nlinha 2" })),
      { hint: "linha 1\nlinha 2" },
    ],
    ["\\n escapado dentro do valor", '{"a":"x\\ny"}', { a: "x\ny" }],
  ];
  it.each(ok)("%s", (_, text, expected) => {
    expect(value(extractJson(text))).toEqual(expected);
  });

  const bad: [string, string][] = [
    ["texto sem JSON", "O meu amigo oculto é legal."],
    ["vazio", ""],
    ["JSON truncado", '{"hint": "O meu amigo oculto'],
    ["cerca com JSON truncado", '```json\n{"a":\n```'],
    ["lista no meio de prosa", "resposta: [1, 2] fim"],
    ["chaves sem JSON", "{isso não é json}"],
  ];
  it.each(bad)("%s → not_json", (_, text) => {
    expect(failure(extractJson(text)).code).toBe("not_json");
  });

  it("200 mil chaves abertas → not_json (o passo 3 tem teto e termina)", () => {
    expect(failure(extractJson("{".repeat(200_000))).code).toBe("not_json");
    expect(failure(extractJson(`${"{ ".repeat(100_000)}"a": 1`)).code).toBe("not_json");
  });

  it("o passo 3 só olha os primeiros 64 mil caracteres", () => {
    expect(failure(extractJson(`${"x".repeat(70_000)} {"a":1}`)).code).toBe("not_json");
    expect(value(extractJson(`${"x".repeat(60_000)} {"a":1}`))).toEqual({ a: 1 });
  });

  it("depois de muitas aberturas soltas, o objeto ainda é achado se estiver no começo", () => {
    expect(value(extractJson(`texto { solto {"a":1} ${"{".repeat(200_000)}`))).toEqual({ a: 1 });
  });

  it("string JSON que não contém JSON continua string", () => {
    expect(value(extractJson(json("só texto")))).toBe("só texto");
  });
});

describe("saída do provedor", () => {
  it("usa `json` quando o provedor já entregou o objeto", () => {
    const result = validateThanks({ text: "lixo", json: { thanks: "Valeu!" } }, thanksV);
    expect(value(result)).toBe("Valeu!");
  });
  it("sem `json`, extrai do texto", () => {
    expect(value(validateThanks({ text: '{"thanks":"Valeu!"}' }, thanksV))).toBe("Valeu!");
  });
});

describe("contagem em pontos de código", () => {
  it("emoji e caracteres astrais contam 1", () => {
    expect(codePointLength("😀")).toBe(1);
    expect("😀".length).toBe(2);
    expect(codePointLength("𝔸b")).toBe(2);
  });
});

describe("validateHint", () => {
  const pad = (total: number, char: string): string => P + char.repeat(total - codePointLength(P));

  it("aceita a dica e devolve o texto sem trim", () => {
    expect(value(validateHint(hint(`${P} canta rock.  `), hintV))).toBe(`${P} canta rock.  `);
  });

  it.each([
    ["200 letras", pad(HINT_MAX_LENGTH, "a"), true],
    ["201 letras", pad(HINT_MAX_LENGTH + 1, "a"), false],
    ["200 emoji (400 unidades UTF-16)", pad(HINT_MAX_LENGTH, "😀"), true],
    ["201 emoji", pad(HINT_MAX_LENGTH + 1, "😀"), false],
    ["200 astrais", pad(HINT_MAX_LENGTH, "𝔸"), true],
  ] as const)("limite: %s", (_, text, accepted) => {
    const result = validateHint(hint(text), hintV);
    if (accepted) expect(value(result)).toBe(text);
    else
      expect(failure(result)).toMatchObject({
        code: "hint_too_long",
        detail: { limit: 200, length: 201 },
      });
  });

  it.each([
    ["espaço no início", ` ${P} canta.`],
    ["BOM no início", `﻿${P} canta.`],
    ["minúsculas", "o meu amigo oculto canta."],
    ["sem o prefixo", "Meu amigo oculto canta."],
    ["aspas antes", `"${P}" canta.`],
  ])("prefixo: %s → hint_prefix", (_, text) => {
    expect(failure(validateHint(hint(text), hintV)).code).toBe("hint_prefix");
  });

  it.each([
    ["vazia", ""],
    ["só espaços", "   \n\t"],
  ])("%s → empty", (_, text) => {
    expect(failure(validateHint(hint(text), hintV)).code).toBe("empty");
  });

  it.each([
    ["sem JSON", `${P} canta.`, "not_json"],
    ["chave a mais", json({ hint: `${P} canta.`, extra: 1 }), "wrong_shape"],
    ["$schema junto", json({ $schema: "x", hint: `${P} canta.` }), "wrong_shape"],
    ["chave errada", json({ dica: `${P} canta.` }), "wrong_shape"],
    ["hint não é texto", json({ hint: 3 }), "wrong_shape"],
    ["lista", json([{ hint: `${P} canta.` }]), "wrong_shape"],
    ["null", "null", "wrong_shape"],
  ])("formato: %s → %s", (_, text, code) => {
    expect(failure(validateHint(text, hintV)).code).toBe(code);
  });

  it("aceita a dica dentro de uma cerca com prosa", () => {
    const text = `Aqui vai:\n\`\`\`json\n${hint(`${P} ama rock.`)}\n\`\`\``;
    expect(value(validateHint(text, hintV))).toBe(`${P} ama rock.`);
  });

  it("vazamento do apelido do alvo da view (kimi, moonshot)", () => {
    const error = failure(validateHint(hint(`${P} é o Kimi!`), hintV));
    expect(error).toEqual({
      code: "alias_leak",
      message:
        'a dica cita uma palavra proibida (o nome ou um apelido do seu amigo oculto): "Kimi"',
      detail: { field: "hint", alias: "Kimi" },
    });
    expect(failure(validateHint(hint(`${P} veio da MOONSHOT.`), hintV)).detail?.alias).toBe(
      "moonshot",
    );
  });

  describe("giveaways do alvo (Pink Floyd, Pequim)", () => {
    const viewAt = (round: 1 | 2 | 3) => hintView(snapshotSource(round - 1, round - 1), "gemini");

    it.each([1, 2] as const)("rodada %i: giveaway → giveaway_leak", (round) => {
      expect(failure(validateHint(hint(`${P} ouve pink-floyd no talo.`), viewAt(round)))).toEqual({
        code: "giveaway_leak",
        message:
          'a dica cita uma palavra proibida nas dicas 1 e 2 (entrega demais o seu amigo oculto): "Pink Floyd"',
        detail: { field: "hint", alias: "Pink Floyd" },
      });
      expect(
        failure(validateHint(hint(`${P} nasceu em PEQUIM.`), viewAt(round))).detail?.alias,
      ).toBe("Pequim");
    });

    it("rodada 3: giveaway liberado", () => {
      const text = `${P} nasceu em Pequim e ouve Pink Floyd.`;
      expect(value(validateHint(hint(text), viewAt(3)))).toBe(text);
    });

    it.each([1, 2, 3] as const)("rodada %i: apelido continua bloqueado", (round) => {
      expect(failure(validateHint(hint(`${P} é da Moonshot.`), viewAt(round))).code).toBe(
        "alias_leak",
      );
    });

    it("o apelido é verificado antes do giveaway", () => {
      expect(failure(validateHint(hint(`${P} é Kimi e Pink Floyd.`), hintV)).code).toBe(
        "alias_leak",
      );
    });

    it("alvo sem giveaways só bloqueia nome e apelidos", () => {
      const view = hintFor("Kimi", ["kimi", "moonshot"]);
      const { giveaways: _, ...profile } = view.target.profile;
      const plain = { ...view, target: { ...view.target, profile } };
      expect(value(validateHint(hint(`${P} ouve Pink Floyd.`), plain))).toBe(
        `${P} ouve Pink Floyd.`,
      );
    });

    it("o giveaway citado está na lista de palavras proibidas do prompt da mesma rodada", () => {
      for (const round of [1, 2] as const) {
        const error = failure(validateHint(hint(`${P} ouve Pink Floyd.`), viewAt(round)));
        const line = hintPrompt(viewAt(round))
          .user.split("\n")
          .find((entry) => entry.startsWith("Também proibidas"));
        expect(line).toContain(String(error.detail?.alias));
      }
    });

    it("giveawaysBlocked: rodadas 1 e 2", () => {
      expect([1, 2, 3].map((round) => giveawaysBlocked(round as 1 | 2 | 3))).toEqual([
        true,
        true,
        false,
      ]);
    });
  });

  it("o prefixo é verificado antes do apelido; o vazio antes do prefixo", () => {
    expect(failure(validateHint(hint("Kimi"), hintV)).code).toBe("hint_prefix");
    expect(failure(validateHint(hint(" "), hintV)).code).toBe("empty");
  });
});

describe("apelidos: palavra inteira", () => {
  // [nome, apelidos, texto, apelido esperado ou null]
  const table: [string, readonly string[], string, string | null][] = [
    ["Kimi", ["kimi"], "Kimi!", "Kimi"],
    ["Kimi", ["kimi"], "KIMI", "Kimi"],
    ["Kimi", ["kimi"], "Kímí", "Kimi"],
    ["Kimi", ["kimi"], "🤖Kimi🤖", "Kimi"],
    ["Kimi", ["kimi"], "(kimi)", "Kimi"],
    ["Kimi", ["kimi"], "kimis", null],
    ["Kimi", ["kimi"], "akimi", null],
    ["Kimi", ["kimi k2"], "o Kimi-K2 chegou", "Kimi"],
    ["X", ["kimi k2"], "o Kimi-K2 chegou", "kimi k2"],
    ["X", ["kimi k2"], "o kimik2 chegou", "kimi k2"],
    ["X", ["kimi k2"], "o kimi chegou", null],
    ["X", ["moonshot ai"], "Moonshot.AI", "moonshot ai"],
    ["X", ["moonshot ai"], "moonshot, ai?", "moonshot ai"],
    ["X", ["moonshot ai"], "moonshot e ai", null],
    ["X", ["月之暗面"], "我是月之暗面的", "月之暗面"],
    ["X", ["月之暗面"], "月之", null],
    ["X", ["!!!"], "!!! tudo bem", null],
    ...[
      ["professora de piano", null],
      ["a Sora chegou", "sora"],
      ["SORA", "sora"],
      ["sorAs", null],
      ["chatgpt", "chatgpt"],
      ["Chat GPT", "gpt"],
      ["gpt-5", "gpt"],
      ["GPT 5", "gpt"],
      ["gpt5", "gpt-5"],
      ["o3 e o4", "o3"],
      ["O4!", "o4"],
      ["o 3 de março", null],
      ["um 4o andar", "4o"],
      ["DALL·E", "dall-e"],
      ["dall e", "dall-e"],
      ["Open-AI", "open ai"],
      ["codexado", null],
      ["gptzinho", null],
    ].map(
      ([text, alias]) =>
        ["GPT", REAL_ALIASES.gpt.aliases, text, alias === "gpt" ? "GPT" : alias] as [
          string,
          readonly string[],
          string,
          string | null,
        ],
    ),
    ["X", REAL_ALIASES.gpt.aliases.slice(3), "gpt-5", "gpt-5"],
    ["X", REAL_ALIASES.gpt.aliases.slice(3), "GPT 5", "gpt-5"],
    ["X", REAL_ALIASES.gpt.aliases.slice(3), "GPT", null],
    ["Gemini", REAL_ALIASES.gemini.aliases, "gêmeos em latim", null],
    ["Gemini", REAL_ALIASES.gemini.aliases, "GÊMINI", "Gemini"],
    ["X", REAL_ALIASES.gemini.aliases.slice(1), "o Gemini — nano", "gemini nano"],
    ["X", REAL_ALIASES.gemini.aliases.slice(1), "Gemini\nNano", "gemini nano"],
    ["X", REAL_ALIASES.gemini.aliases.slice(1), "nano banana", "nano banana"],
    ["X", REAL_ALIASES.gemini.aliases.slice(1), "Nano-Banana", "nano banana"],
    ["X", REAL_ALIASES.gemini.aliases.slice(1), "nanobanana", "nano banana"],
    ["X", REAL_ALIASES.gemini.aliases.slice(1), "nano e banana", null],
    ["X", REAL_ALIASES.gemini.aliases.slice(1), "veloz e vê o mundo", null],
    ["X", REAL_ALIASES.gemini.aliases.slice(1), "googleplex", null],
    ["Qwen", REAL_ALIASES.qwen.aliases, "Qwen3 voltou", "qwen3"],
    ["Qwen", REAL_ALIASES.qwen.aliases, "qwen 3", "Qwen"],
    ["Qwen", REAL_ALIASES.qwen.aliases, "QwQ?", "qwq"],
    ["Qwen", REAL_ALIASES.qwen.aliases, "Tongyi-Qianwen", "tongyi"],
    ["X", ["tongyi qianwen"], "tongyi, qianwen", "tongyi qianwen"],
    ["Qwen", REAL_ALIASES.qwen.aliases, "veio do 通义千问", "通义千问"],
    ["Qwen", REAL_ALIASES.qwen.aliases, "alibabá", "alibaba"],
    ["Mistral", REAL_ALIASES.mistral.aliases, "um vento forte da França", null],
    ["Mistral", REAL_ALIASES.mistral.aliases, "Le Chat!", "le chat"],
    ["Mistral", REAL_ALIASES.mistral.aliases, "le, chat", "le chat"],
    ["Mistral", REAL_ALIASES.mistral.aliases, "um chat", null],
    ["Mistral", REAL_ALIASES.mistral.aliases, "magistrais", null],
    ["Mistral", REAL_ALIASES.mistral.aliases, "Magistral", "magistral"],
    // Participantes novos (M4-06a). "meta" é palavra comum em português, por isso fica nos
    // giveaways da Muse (bloqueada só nas dicas 1 e 2), não nos apelidos.
    ["Muse", REAL_ALIASES.meta.aliases, "bateu a meta do mês", null],
    ["Muse", REAL_ALIASES.meta.aliases, "a Meta AI", "meta ai"],
    ["Muse", REAL_ALIASES.meta.aliases, "o metaverso", null],
    ["Muse", REAL_ALIASES.meta.aliases, "foi ao museu", null],
    ["Muse", REAL_ALIASES.meta.aliases, "LLaMA 4", "llama"],
    ["Ergo", REAL_ALIASES.amazon.aliases, "a Amazônia", null],
    ["Ergo", REAL_ALIASES.amazon.aliases, "na AWS", "aws"],
    ["Ergo", REAL_ALIASES.amazon.aliases, "Alexa+", "alexa"],
    ["Ergo", REAL_ALIASES.amazon.aliases, "ergonomia", null],
    ["Grok", REAL_ALIASES.grok.aliases, "x.AI", "x.ai"],
    ["Grok", REAL_ALIASES.grok.aliases, "xAI", "xai"],
    ["Grok", REAL_ALIASES.grok.aliases, "o X, antigo Twitter", null],
    ["Grok", REAL_ALIASES.grok.aliases, "grokar", null],
    ["MiniMax", REAL_ALIASES.minimax.aliases, "Mini-Max", "mini max"],
    ["MiniMax", REAL_ALIASES.minimax.aliases, "minimizar", null],
    ["MiniMax", REAL_ALIASES.minimax.aliases, "veio do 稀宇科技", "稀宇科技"],
    // NFKC e caracteres de formatação (\p{Cf})
    ["Gemini", REAL_ALIASES.gemini.aliases, "ＧＥＭＩＮＩ chegou", "Gemini"],
    ["Gemini", REAL_ALIASES.gemini.aliases, "gemi\u00ADni", "Gemini"],
    ["Gemini", REAL_ALIASES.gemini.aliases, "gem\u200Bini", "Gemini"],
    ["Gemini", REAL_ALIASES.gemini.aliases, "gemi\u200Dni", "Gemini"],
    ["Gemini", REAL_ALIASES.gemini.aliases, "\u2060Gemini\uFEFF", "Gemini"],
    ["GPT", REAL_ALIASES.gpt.aliases, "ｓｏｒａ", "sora"],
    ["GPT", REAL_ALIASES.gpt.aliases, "ficou em 4º lugar", null],
    ["GPT", REAL_ALIASES.gpt.aliases, "a 3ª versão", null],
    ["GPT", REAL_ALIASES.gpt.aliases, "pro\u00ADfessora", null],
    // Limites aceitos (documentados em validate.ts)
    ["Kimi", ["kimi"], "k i m i", null],
    ["Kimi", ["kimi"], "k1m1", null],
    ["Kimi", ["kimi"], "geminizinho kimis", null],
    ["X", ["deepseek"], "deep seek", null],
  ];

  it.each(table)("%s %j em %j → %s", (name, aliases, text, expected) => {
    expect(findAliasLeak(text, [name, ...aliases])).toBe(expected);
  });

  it("validateHint usa nome e apelidos do alvo da view", () => {
    const view = hintFor(REAL_ALIASES.gpt.name, REAL_ALIASES.gpt.aliases);
    expect(value(validateHint(hint(`${P} virou professora 😀.`), view))).toBe(
      `${P} virou professora 😀.`,
    );
    expect(failure(validateHint(hint(`${P} fez a Sora.`), view)).detail?.alias).toBe("sora");
    expect(failure(validateHint(hint(`${P} é o GPT-5.`), view)).detail?.alias).toBe("GPT");
  });
});

describe("validateGuess", () => {
  it.each([
    ["outro candidato", "kimi"],
    ["a si mesmo (é candidato)", "mistral"],
    ["o próprio alvo (é candidato)", "gpt"],
  ])("aceita %s", (_, target) => {
    expect(value(validateGuess(json({ target }), guessV))).toEqual({ target });
  });

  it("os candidatos vêm da view", () => {
    expect(guessV.candidates.map((candidate) => candidate.id)).toEqual([
      "claude",
      "kimi",
      "mistral",
      "gpt",
    ]);
    expect(guessV.ownTarget.id).toBe("gpt");
  });

  it.each([
    ["o apresentador", "gemini", "gemini"],
    ["id desconhecido", "llama", "llama"],
    ["maiúsculas", "Kimi", "Kimi"],
    ["o nome em vez do id", "GPT", "GPT"],
    ["vazio", "", ""],
  ])("recusa %s → target_not_candidate", (_, target, detail) => {
    expect(failure(validateGuess(json({ target }), guessV))).toEqual({
      code: "target_not_candidate",
      message: "o palpite deve ser o id de um dos candidatos: claude, kimi, mistral, gpt",
      detail: { field: "target", target: detail },
    });
  });

  it("ignora espaços nas pontas do id e devolve o id limpo", () => {
    expect(value(validateGuess(json({ target: "  kimi\n" }), guessV))).toEqual({ target: "kimi" });
  });

  it("o próprio jogador fora dos candidatos é recusado", () => {
    const view: GuessView<PlayerProfile> = {
      ...guessV,
      candidates: guessV.candidates.filter((candidate) => candidate.id !== "mistral"),
    };
    expect(failure(validateGuess(json({ target: "mistral" }), view)).code).toBe(
      "target_not_candidate",
    );
  });

  it("quip: null conta como ausente; presente é devolvido sem trim", () => {
    expect(value(validateGuess(json({ target: "kimi", quip: null }), guessV))).toEqual({
      target: "kimi",
    });
    expect(value(validateGuess(json({ target: "kimi", quip: " hum " }), guessV))).toEqual({
      target: "kimi",
      quip: " hum ",
    });
  });

  it.each([
    ["quip vazio", { target: "kimi", quip: "  " }, "empty"],
    ["quip longo", { target: "kimi", quip: "😀".repeat(TEXT_LIMITS.quip + 1) }, "text_too_long"],
    ["quip não é texto", { target: "kimi", quip: 3 }, "wrong_shape"],
    ["target não é texto", { target: 3 }, "wrong_shape"],
    ["sem target", { quip: "oi" }, "wrong_shape"],
    ["chave a mais", { target: "kimi", reason: "x" }, "wrong_shape"],
  ])("%s → %s", (_, raw, code) => {
    expect(failure(validateGuess(json(raw), guessV)).code).toBe(code);
  });

  it("quip no limite exato é aceito", () => {
    const quip = "😀".repeat(TEXT_LIMITS.quip);
    expect(value(validateGuess(json({ target: "kimi", quip }), guessV)).quip).toBe(quip);
  });

  it("o candidato inválido é checado antes do quip", () => {
    expect(failure(validateGuess(json({ target: "x", quip: "" }), guessV)).code).toBe(
      "target_not_candidate",
    );
  });
});

describe("validateGift e validateThanks", () => {
  it("aceita e devolve os textos sem trim", () => {
    expect(value(validateGift(json({ name: " Vinil ", line: "Toca aí." }), giftV))).toEqual({
      name: " Vinil ",
      line: "Toca aí.",
    });
    expect(value(validateThanks(json({ thanks: "Valeu! " }), thanksV))).toBe("Valeu! ");
  });

  const giftCases: [string, unknown, string, string | undefined][] = [
    ["nome vazio", { name: " ", line: "x" }, "empty", "name"],
    ["frase vazia", { name: "x", line: "" }, "empty", "line"],
    [
      "nome longo",
      { name: "a".repeat(TEXT_LIMITS.giftName + 1), line: "x" },
      "text_too_long",
      "name",
    ],
    [
      "frase longa",
      { name: "x", line: "😀".repeat(TEXT_LIMITS.giftLine + 1) },
      "text_too_long",
      "line",
    ],
    ["sem frase", { name: "x" }, "wrong_shape", "line"],
    ["chave a mais", { name: "x", line: "y", z: 1 }, "wrong_shape", undefined],
    ["nome não é texto", { name: ["x"], line: "y" }, "wrong_shape", "name"],
  ];
  it.each(giftCases)("presente: %s → %s", (_, raw, code, field) => {
    const error = failure(validateGift(json(raw), giftV));
    expect(error.code).toBe(code);
    expect(error.detail?.field).toBe(field);
  });

  it("presente no limite exato é aceito", () => {
    const name = "😀".repeat(TEXT_LIMITS.giftName);
    const line = "a".repeat(TEXT_LIMITS.giftLine);
    expect(value(validateGift(json({ name, line }), giftV))).toEqual({ name, line });
  });

  it.each([
    ["vazio", { thanks: "\n" }, "empty"],
    ["longo", { thanks: "a".repeat(TEXT_LIMITS.thanks + 1) }, "text_too_long"],
    ["chave errada", { obrigado: "x" }, "wrong_shape"],
    ["texto puro", "Valeu!", "not_json"],
  ])("agradecimento: %s → %s", (_, raw, code) => {
    const text = typeof raw === "string" ? raw : json(raw);
    expect(failure(validateThanks(text, thanksV)).code).toBe(code);
  });

  it("agradecimento no limite exato é aceito", () => {
    const thanks = "𝔸".repeat(TEXT_LIMITS.thanks);
    expect(value(validateThanks(json({ thanks }), thanksV))).toBe(thanks);
  });
});

describe("mensagens de falha", () => {
  // Uma saída que dispara cada código, com o texto do modelo cheio de dados do dossiê (fatos,
  // provocações, personas) para provar que a mensagem não repete nada além da regra.
  const leaky = `${P} ${profiles.kimi.facts[0]?.text} ${profiles.claude.roast[0]}`;
  const failures = (): ValidationFailure[] => [
    failure(validateHint("nada", hintV)),
    failure(validateHint(json({ hint: leaky, x: 1 }), hintV)),
    failure(validateHint(hint(" "), hintV)),
    failure(validateHint(hint(` ${leaky}`), hintV)),
    failure(validateHint(hint(`${leaky}${"a".repeat(200)}`), hintV)),
    failure(validateHint(hint(`${leaky} Kimi`), hintV)),
    failure(validateHint(hint(`${leaky} Pink Floyd`), hintV)),
    failure(validateGift(json({ name: leaky.repeat(2), line: "x" }), giftV)),
    failure(validateGuess(json({ target: leaky }), guessV)),
  ];

  it("cobrem todos os códigos", () => {
    expect(new Set(failures().map((error) => error.code))).toEqual(
      new Set([
        "not_json",
        "wrong_shape",
        "empty",
        "hint_prefix",
        "hint_too_long",
        "text_too_long",
        "alias_leak",
        "giveaway_leak",
        "target_not_candidate",
      ]),
    );
  });

  it("estão em português e não trazem dados de perfil (só o apelido ou giveaway do próprio alvo)", () => {
    const secrets = Object.values(profiles).flatMap((profile) => [
      profile.persona,
      profile.lab,
      ...profile.facts.map((fact) => fact.text),
      ...profile.roast,
    ]);
    for (const error of failures()) {
      expect(error.message).toMatch(/^(a|o) /);
      expect(error.message).not.toContain(leaky);
      for (const secret of secrets) expect(error.message).not.toContain(secret);
      const names = Object.values(profiles).flatMap((profile) => [
        profile.name,
        ...profile.aliases,
        ...("giveaways" in profile ? profile.giveaways : []),
      ]);
      // Exceções: o apelido do próprio alvo (alias_leak) e os ids dos candidatos (palpite),
      // que já estão na view e no prompt da ação.
      const allowed = (
        error.code === "alias_leak" || error.code === "giveaway_leak"
          ? [String(error.detail?.alias)]
          : error.code === "target_not_candidate"
            ? guessV.candidates.map((candidate) => candidate.id)
            : []
      ).map((word) => word.toLowerCase());
      for (const name of names.map((word) => word.toLowerCase()))
        if (!allowed.includes(name) && name.length > 3)
          expect(error.message.toLowerCase()).not.toContain(name);
    }
  });

  it("o apelido citado está na lista de palavras proibidas do prompt da dica", () => {
    const error = failure(validateHint(hint(`${P} veio da Moonshot.`), hintV));
    expect(hintPrompt(hintV).user).toContain(`Palavras proibidas na dica (nome e apelidos):`);
    expect(hintPrompt(hintV).user).toContain(String(error.detail?.alias));
  });
});

describe("schema do palpite com quip anulável", () => {
  it("aceita null, mantém quip fora de required e recusa vazio", () => {
    expect(guessResponseSchema.safeParse({ target: "kimi", quip: null }).success).toBe(true);
    expect(guessResponseSchema.safeParse({ target: "kimi", quip: "" }).success).toBe(false);
    expect(guessResponseJsonSchema.required).toEqual(["target"]);
    expect(JSON.stringify(guessResponseJsonSchema.properties)).toContain('"null"');
  });
  it("JSON Schema do palpite fixado: quip é string|null fora de required", () => {
    expect(guessResponseJsonSchema).toEqual({
      $schema: "https://json-schema.org/draft/2020-12/schema",
      type: "object",
      properties: {
        target: { type: "string", minLength: 1 },
        quip: { anyOf: [{ type: "string", minLength: 1 }, { type: "null" }] },
      },
      required: ["target"],
      additionalProperties: false,
    });
  });
  it("o limite da dica vem da engine", () => {
    expect(TEXT_LIMITS.hint).toBe(HINT_MAX_LENGTH);
  });
});
