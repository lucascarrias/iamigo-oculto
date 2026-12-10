import { giftView, guessView, hintView, type Round, thanksView } from "@iamigo/engine";
import { describe, expect, it } from "vitest";
import {
  buildSystemPrompt,
  giftPrompt,
  giftResponseJsonSchema,
  giftResponseSchema,
  guessPrompt,
  guessResponseJsonSchema,
  guessResponseSchema,
  HINT_LADDER,
  hintFacts,
  hintPrompt,
  hintResponseJsonSchema,
  hintResponseSchema,
  type Prompt,
  stableHash,
  thanksPrompt,
  thanksResponseJsonSchema,
  thanksResponseSchema,
} from "../src/index.ts";
import { HINTS, profiles, snapshotSource } from "./fixtures.ts";

const ROUNDS: Round[] = [1, 2, 3];

function render(prompt: Prompt): string {
  return `${prompt.system}\n\n=== user ===\n\n${prompt.user}\n`;
}

describe("snapshots dos prompts", () => {
  it("presente", async () => {
    const prompt = giftPrompt(giftView(snapshotSource(0, 0), "claude"));
    await expect(render(prompt)).toMatchFileSnapshot("__snapshots__/gift.txt");
  });

  it.each(ROUNDS)("dica, rodada %i", async (round) => {
    const prompt = hintPrompt(hintView(snapshotSource(round - 1, round - 1), "gemini"));
    await expect(render(prompt)).toMatchFileSnapshot(`__snapshots__/hint-r${round}.txt`);
  });

  it.each(ROUNDS)("palpite, rodada %i", async (round) => {
    const prompt = guessPrompt(guessView(snapshotSource(round, round - 1), "mistral"));
    await expect(render(prompt)).toMatchFileSnapshot(`__snapshots__/guess-r${round}.txt`);
  });

  it("agradecimento", async () => {
    const prompt = thanksPrompt(thanksView(snapshotSource(2, 2), "kimi"));
    await expect(render(prompt)).toMatchFileSnapshot("__snapshots__/thanks.txt");
  });
});

describe("system prompt", () => {
  it("traz identidade, personalidade e as regras do jogo", () => {
    const system = buildSystemPrompt(profiles.claude);
    expect(system).toContain("Você é Claude");
    expect(system).toContain("Anthropic");
    expect(system).toContain(profiles.claude.persona);
    expect(system).toContain('"O meu amigo oculto"');
    expect(system).toContain("3, 2 ou 1 ponto");
    expect(system).toContain("Vale chutar a si mesmo");
    expect(system).not.toContain("nunca pessoas");
    expect(system).toContain("não invente fatos");
    expect(system).toContain("tiques com moderação");
    expect(system).toContain("JSON");
  });

  it("toda ação usa o system prompt do próprio jogador", () => {
    expect(giftPrompt(giftView(snapshotSource(0, 0), "claude")).system).toBe(
      buildSystemPrompt(profiles.claude),
    );
    expect(hintPrompt(hintView(snapshotSource(0, 0), "gemini")).system).toBe(
      buildSystemPrompt(profiles.gemini),
    );
    expect(guessPrompt(guessView(snapshotSource(1, 0), "mistral")).system).toBe(
      buildSystemPrompt(profiles.mistral),
    );
    expect(thanksPrompt(thanksView(snapshotSource(1, 1), "kimi")).system).toBe(
      buildSystemPrompt(profiles.kimi),
    );
  });
});

describe("escada das dicas", () => {
  it("mapeia rodada → nível", () => {
    expect(HINT_LADDER).toEqual({ 1: "obscure", 2: "medium", 3: "easy" });
  });

  it.each([
    [1, "obscure", "Nível desta dica: obscura", 3],
    [2, "medium", "Nível desta dica: média", 2],
    [3, "easy", "Nível desta dica: quase entregando", 2],
  ] as const)("rodada %i oferece só fatos %s do alvo", (round, level, instruction, count) => {
    const { user } = hintPrompt(hintView(snapshotSource(round - 1, round - 1), "gemini"));
    expect(user).toContain(instruction);
    const offered = hintFacts(profiles.kimi, round, "gemini", "kimi");
    expect(offered).toHaveLength(count);
    for (const fact of profiles.kimi.facts) {
      if (offered.includes(fact.text)) {
        expect(fact.level).toBe(level);
        expect(user).toContain(fact.text);
      } else expect(user).not.toContain(fact.text);
    }
    for (const roast of profiles.kimi.roast) expect(user).not.toContain(roast);
    if (round === 1) expect(user).not.toContain(profiles.kimi.persona);
    else expect(user).toContain(profiles.kimi.persona);
  });

  it("lista as dicas anteriores e os acertos da rodada anterior", () => {
    const first = hintPrompt(hintView(snapshotSource(0, 0), "gemini")).user;
    expect(first).not.toContain("Dicas que você já deu");
    expect(first).not.toContain("Na dica anterior");

    const third = hintPrompt(hintView(snapshotSource(2, 2), "gemini")).user;
    for (const hint of HINTS) expect(third).toContain(hint);
    expect(third).toContain("Na dica anterior, 2 de 4 acertaram.");
  });

  it("nome e apelidos do alvo aparecem só como palavras proibidas", () => {
    const { user } = hintPrompt(hintView(snapshotSource(0, 0), "gemini"));
    const forbidden = user
      .split("\n")
      .find((line) => line.startsWith("Palavras proibidas na dica"));
    expect(forbidden).toBe(
      "Palavras proibidas na dica (nome e apelidos): Kimi, moonshot, moonshot ai.",
    );
    expect(user).toContain('Começa exatamente com "O meu amigo oculto"');
    expect(user).toContain("Até 200 caracteres");
  });

  it("giveaways aparecem como proibidos só nas dicas 1 e 2", () => {
    const line = (round: Round): string | undefined =>
      hintPrompt(hintView(snapshotSource(round - 1, round - 1), "gemini"))
        .user.split("\n")
        .find((entry) => entry.startsWith("Também proibidas"));
    const expected =
      "Também proibidas nesta dica (entregam demais; liberadas só na 3ª): Pink Floyd, Pequim.";
    expect(line(1)).toBe(expected);
    expect(line(2)).toBe(expected);
    expect(line(3)).toBeUndefined();
  });

  it("sem giveaways (ou só repetindo nome e apelidos), não há a linha extra", () => {
    const source = snapshotSource(0, 0);
    const withProfile = (giveaways: string[] | undefined) => {
      const participants = source.participants.map((entry) => {
        if (entry.id !== "kimi") return entry;
        const { giveaways: _, ...rest } = entry.profile;
        return { ...entry, profile: giveaways === undefined ? rest : { ...rest, giveaways } };
      });
      return hintPrompt(hintView({ ...source, participants }, "gemini")).user;
    };
    expect(withProfile(undefined)).not.toContain("Também proibidas");
    expect(withProfile([])).not.toContain("Também proibidas");
    expect(withProfile(["KIMI", "Móonshot"])).not.toContain("Também proibidas");
    expect(withProfile(["kimi", "Pink Floyd", "pink floyd"])).toContain(
      "(entregam demais; liberadas só na 3ª): Pink Floyd.",
    );
  });

  it("regras por rodada: charada sem números na 1ª, números na 2ª, quase tudo na 3ª", () => {
    const user = (round: Round) =>
      hintPrompt(hintView(snapshotSource(round - 1, round - 1), "gemini")).user;
    const first = user(1);
    expect(first).toContain("É uma charada, não uma citação");
    expect(first).toContain(
      "Sem datas, números, nomes de produtos, nomes de pessoas, cidades ou países.",
    );
    expect(first).toContain("Mire em até 140 caracteres.");
    expect(first).toContain("Não use os seus próprios tiques como pista.");
    expect(first).toContain(
      "Os fatos são só matéria-prima: reescreva de lado e não copie datas, números, nomes nem as palavras proibidas.",
    );
    expect(first).not.toContain("Se ninguém acertou");
    expect(user(2)).toContain(
      "Sem números exatos, quantidades de parâmetros, preços, datas nem nomes de versão",
    );
    expect(user(2)).not.toContain("Pode usar números");
    expect(user(2)).toContain("Use no máximo UM fato");
    expect(user(2)).toContain("Use no máximo um fato e um traço de personalidade, de forma vaga");
    expect(user(2)).toContain("parafraseie e não copie números, datas, nomes de produtos");
    expect(user(3)).not.toContain("matéria-prima");
    expect(user(3)).toContain("Vale tudo, menos o nome e os apelidos.");
    for (const round of ROUNDS)
      expect(user(round)).toContain(
        "Fale com a sua voz, mas a dica é sobre o seu amigo oculto, não sobre você.",
      );
    for (const round of [2, 3] as const) expect(user(round)).toContain("Se ninguém acertou");
  });
});

describe("fatos oferecidos na dica (hintFacts)", () => {
  const facts = (level: "obscure" | "medium" | "easy", n: number) =>
    Array.from({ length: n }, (_, index) => ({ level, text: `${level}-${index}` }));
  const profile = {
    ...profiles.kimi,
    facts: [...facts("obscure", 7), ...facts("medium", 5), ...facts("easy", 1)],
  };

  it("é determinístico: o mesmo par recebe sempre os mesmos fatos", () => {
    for (const round of ROUNDS)
      expect(hintFacts(profile, round, "a", "b")).toEqual(hintFacts(profile, round, "a", "b"));
  });

  it("pares diferentes recebem subconjuntos diferentes", () => {
    const subsets = new Set(
      ["claude", "gemini", "gpt", "kimi", "mistral", "qwen", "glm", "deepseek"].map((presenter) =>
        hintFacts(profile, 1, presenter, "alvo").join("|"),
      ),
    );
    expect(subsets.size).toBeGreaterThan(1);
  });

  it("só o nível da rodada, 3/2/2 fatos seguidos ou todos se houver menos", () => {
    const first = hintFacts(profile, 1, "a", "b");
    expect(first).toHaveLength(3);
    for (const fact of first) expect(fact).toMatch(/^obscure-/);
    const indexes = first.map((fact) => Number(fact.split("-")[1]));
    for (let i = 1; i < indexes.length; i++)
      expect(indexes[i]).toBe(((indexes[i - 1] ?? 0) + 1) % 7);
    const second = hintFacts(profile, 2, "a", "b");
    expect(second).toHaveLength(2);
    for (const fact of second) expect(fact).toMatch(/^medium-/);
    expect(hintFacts(profile, 3, "a", "b")).toEqual(["easy-0"]);
    expect(hintFacts({ ...profile, facts: facts("medium", 2) }, 1, "a", "b")).toEqual([]);
  });

  it("stableHash é estável (FNV-1a)", () => {
    expect(stableHash("")).toBe(0x811c9dc5);
    expect(stableHash("a")).toBe(0xe40c292c);
  });
});

describe("palpite", () => {
  it("mostra candidatos com id, o próprio alvo e os próprios palpites anteriores", () => {
    const { user } = guessPrompt(guessView(snapshotSource(3, 2), "mistral"));
    for (const id of ["claude", "kimi", "mistral", "gpt"] as const) {
      expect(user).toContain(`- ${id}: ${profiles[id].name} (${profiles[id].lab})`);
      expect(user).not.toContain(profiles[id].persona);
    }
    expect(user).not.toContain("Personalidade:");
    expect(user).toContain("- mistral: Mistral (Mistral AI) (você)");
    expect(user).not.toContain("- gemini:");
    expect(user).toContain("Quem apresenta: Gemini (Google DeepMind).");
    expect(user).toContain("o seu amigo oculto é GPT (OpenAI), id gpt");
    expect(user).toContain("Chutar você mesmo ou o seu próprio amigo oculto é permitido.");
    expect(user).toContain("- dica 1: GPT (gpt)\n- dica 2: Kimi (kimi)");
  });

  it("nenhum fato nem provocação de ninguém chega ao prompt do palpite", () => {
    for (const round of ROUNDS) {
      const prompt = guessPrompt(guessView(snapshotSource(round, round - 1), "mistral"));
      const all = `${prompt.system}\n${prompt.user}`;
      for (const profile of Object.values(profiles)) {
        for (const fact of profile.facts) expect(all).not.toContain(fact.text);
        for (const roast of profile.roast) expect(all).not.toContain(roast);
        for (const giveaway of "giveaways" in profile ? profile.giveaways : [])
          expect(all).not.toContain(giveaway);
      }
      expect(prompt.user).not.toContain("Fatos:");
    }
  });

  it("agradecimento proíbe abertura genérica e pede um detalhe com alfinetada", () => {
    const { user } = thanksPrompt(thanksView(snapshotSource(1, 1), "kimi"));
    expect(user).toContain('Não comece com frases genéricas como "Obrigado"');
    expect(user).toContain("Reaja a UM detalhe engraçado do presente");
    expect(user).toContain("Mencione o detalhe, não reconte o presente inteiro");
    expect(user).toContain("alfinetada de leve");
  });

  it("explica a 1ª dica difícil e a regra do comentário", () => {
    const { user } = guessPrompt(guessView(snapshotSource(1, 0), "mistral"));
    expect(user).toContain(
      "A 1ª dica é feita para ser difícil: errar nela é normal e não custa nada.",
    );
    expect(user).toContain("não por quem sobrou na lista");
    expect(user).toContain("quip: opcional, até 80 caracteres (nunca mais de 100)");
    expect(user).toContain("uma alfinetada em quem apresenta");
    expect(user).toContain("Não repita palavras da dica.");
    expect(user).toContain("Só inclua o quip se tiver uma piada boa e nova");
    expect(user).toContain(
      'omita o campo quip (não escreva texto vazio; "quip": null também vale)',
    );
    expect(user).toContain('só com o target quando não houver piada: {"target": "id"}');
    expect(user).toContain("Lembrete: o seu amigo oculto é");
    expect(user).toContain("Resposta:\n- target: o id de um dos candidatos.");
  });

  it("na rodada 1 não há acertos anteriores nem palpites anteriores", () => {
    const { user } = guessPrompt(guessView(snapshotSource(1, 0), "mistral"));
    expect(user).not.toContain("Na dica anterior");
    expect(user).not.toContain("Seus palpites anteriores");
  });
});

describe("schemas de resposta", () => {
  const cases = [
    [
      "presente",
      giftResponseSchema,
      giftResponseJsonSchema,
      { name: "x", line: "y" },
      ["name", "line"],
    ],
    ["dica", hintResponseSchema, hintResponseJsonSchema, { hint: "O meu amigo oculto…" }, ["hint"]],
    ["palpite", guessResponseSchema, guessResponseJsonSchema, { target: "kimi" }, ["target"]],
    [
      "agradecimento",
      thanksResponseSchema,
      thanksResponseJsonSchema,
      { thanks: "valeu" },
      ["thanks"],
    ],
  ] as const;

  it.each(cases)("%s: objeto estrito", (_, schema, json, valid, required) => {
    expect(schema.safeParse(valid).success).toBe(true);
    expect(schema.safeParse({ ...valid, extra: "x" }).success).toBe(false);
    expect(json.type).toBe("object");
    expect(json.additionalProperties).toBe(false);
    expect(json.required).toEqual(required);
  });

  it("textos vazios são rejeitados e o quip é opcional", () => {
    expect(hintResponseSchema.safeParse({ hint: "" }).success).toBe(false);
    expect(guessResponseSchema.safeParse({ target: "kimi", quip: "hum" }).success).toBe(true);
    expect(guessResponseSchema.safeParse({ target: "kimi", quip: "" }).success).toBe(false);
    expect(Object.keys(guessResponseJsonSchema.properties as object)).toEqual(["target", "quip"]);
  });

  it("cada prompt leva o JSON Schema da sua ação, numa cópia", () => {
    const gift = giftPrompt(giftView(snapshotSource(0, 0), "claude"));
    expect(gift.schema).toEqual(giftResponseJsonSchema);
    gift.schema.type = "mexido";
    expect(giftResponseJsonSchema.type).toBe("object");
    expect(hintPrompt(hintView(snapshotSource(0, 0), "gemini")).schema).toEqual(
      hintResponseJsonSchema,
    );
    expect(guessPrompt(guessView(snapshotSource(1, 0), "mistral")).schema).toEqual(
      guessResponseJsonSchema,
    );
    expect(thanksPrompt(thanksView(snapshotSource(1, 1), "kimi")).schema).toEqual(
      thanksResponseJsonSchema,
    );
  });
});
