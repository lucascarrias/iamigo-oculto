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
  hintPrompt,
  hintResponseJsonSchema,
  hintResponseSchema,
  type Prompt,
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
    [1, "obscure", "Nível desta dica: obscura"],
    [2, "medium", "Nível desta dica: média"],
    [3, "easy", "Nível desta dica: quase entregando"],
  ] as const)("rodada %i oferece só os fatos %s do alvo", (round, level, instruction) => {
    const { user } = hintPrompt(hintView(snapshotSource(round - 1, round - 1), "gemini"));
    expect(user).toContain(instruction);
    for (const fact of profiles.kimi.facts) {
      if (fact.level === level) expect(user).toContain(fact.text);
      else expect(user).not.toContain(fact.text);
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
});

describe("palpite", () => {
  it("mostra candidatos com id, o próprio alvo e os próprios palpites anteriores", () => {
    const { user } = guessPrompt(guessView(snapshotSource(3, 2), "mistral"));
    for (const id of ["claude", "kimi", "mistral", "gpt"] as const) {
      expect(user).toContain(`- ${id}: ${profiles[id].name} (${profiles[id].lab})`);
      expect(user).toContain(profiles[id].persona);
      for (const fact of profiles[id].facts) expect(user).toContain(fact.text);
    }
    expect(user).toContain("- mistral: Mistral (Mistral AI) (você)");
    expect(user).not.toContain("- gemini:");
    expect(user).toContain("Quem apresenta: Gemini (Google DeepMind).");
    expect(user).toContain("o seu amigo oculto é GPT (OpenAI), id gpt");
    expect(user).toContain("Chutar você mesmo ou o seu próprio amigo oculto é permitido.");
    expect(user).toContain("- dica 1: GPT (gpt)\n- dica 2: Kimi (kimi)");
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
