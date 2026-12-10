import { describe, expect, it } from "vitest";
import {
  type Dossier,
  DossierValidationError,
  normalizeAlias,
  type Problem,
  parseDossier,
  parseSelection,
  validateDossier,
  validateSelection,
} from "../src/index.ts";

const fact = (level: string, n: number) => ({
  level,
  text: `Fato ${level} ${n}.`,
  source: `https://example.com/${level}-${n}`,
});

const validDossier = (): Record<string, unknown> => ({
  id: "alfa",
  name: "Alfa",
  lab: "Laboratório Fictício",
  models: ["alfa-1"],
  aliases: ["alfa", "Álfa Lab"],
  persona: "Calmo e metódico.",
  facts: [
    fact("obscure", 1),
    fact("obscure", 2),
    fact("medium", 1),
    fact("medium", 2),
    fact("easy", 1),
    fact("easy", 2),
  ],
  roast: ["Responde antes de você terminar a pergunta."],
  avatar: "mascots/alfa.svg",
  color: "#4F7CFF",
});

function problemsOf(input: unknown): Problem[] {
  const result = validateDossier(input);
  if (result.ok) throw new Error("Esperava dossiê inválido");
  return result.problems;
}

function expectProblem(input: unknown, path: string, message: RegExp): void {
  expect(problemsOf(input)).toContainEqual({ path, message: expect.stringMatching(message) });
}

const facts = (d: Record<string, unknown>) => d.facts as ReturnType<typeof fact>[];

describe("dossierSchema", () => {
  it("aceita um dossiê válido, com e sem avatarThinking", () => {
    const dossier: Dossier = parseDossier(validDossier());
    expect(dossier.id).toBe("alfa");
    expect(parseDossier({ ...validDossier(), avatarThinking: "mascots/alfa-2.svg" })).toMatchObject(
      { avatarThinking: "mascots/alfa-2.svg" },
    );
  });

  it("parseDossier lança DossierValidationError com os problemas", () => {
    expect(() => parseDossier({ ...validDossier(), color: "azul" })).toThrow(
      DossierValidationError,
    );
  });

  it("rejeita campo desconhecido (strict), também dentro de um fato", () => {
    expectProblem({ ...validDossier(), extra: 1 }, "extra", /campo desconhecido/);
    const d = validDossier();
    facts(d)[0] = { ...fact("obscure", 1), note: "x" } as never;
    expectProblem(d, "facts[0].note", /campo desconhecido/);
  });

  it.each([
    "id",
    "name",
    "lab",
    "models",
    "aliases",
    "persona",
    "facts",
    "roast",
    "avatar",
    "color",
  ])("rejeita dossiê sem %s", (field) => {
    const d = validDossier();
    delete d[field];
    expectProblem(d, field, /campo obrigatório ausente/);
  });

  it("rejeita id fora do padrão", () => {
    for (const id of ["Alfa", "-alfa", "alfa_1", "al fa", ""]) {
      expectProblem({ ...validDossier(), id }, "id", /minúsculas, dígitos e hífens/);
    }
    expect(validateDossier({ ...validDossier(), id: "gpt-5" }).ok).toBe(true);
  });

  it.each(["name", "lab", "persona"])("rejeita %s vazio", (field) => {
    expectProblem(
      { ...validDossier(), [field]: "  " },
      field,
      new RegExp(`${field} não pode ser vazio`),
    );
  });

  it("rejeita models vazio ou com item vazio", () => {
    expectProblem({ ...validDossier(), models: [] }, "models", /pelo menos 1/);
    expectProblem({ ...validDossier(), models: ["alfa-1", ""] }, "models[1]", /não pode ser vazio/);
  });

  it("rejeita aliases vazio ou com item vazio", () => {
    expectProblem({ ...validDossier(), aliases: [] }, "aliases", /pelo menos 1/);
    expectProblem(
      { ...validDossier(), aliases: ["alfa", " "] },
      "aliases[1]",
      /não pode ser vazio/,
    );
  });

  it("rejeita aliases duplicados ignorando maiúsculas e acentos", () => {
    expectProblem({ ...validDossier(), aliases: ["alfa", "ALFA"] }, "aliases[1]", /duplicado/);
    expectProblem(
      { ...validDossier(), aliases: ["Gêmeo", "x", "gemeo"] },
      "aliases[2]",
      /duplicado de aliases\[0\]/,
    );
    expect(normalizeAlias("Ãçé Ü")).toBe("ace u");
  });

  it("giveaways é opcional e aceito quando válido", () => {
    expect(parseDossier(validDossier()).giveaways).toBeUndefined();
    expect(
      parseDossier({ ...validDossier(), giveaways: ["Fulano de Tal", "Cidade X"] }).giveaways,
    ).toEqual(["Fulano de Tal", "Cidade X"]);
    expect(validateDossier({ ...validDossier(), giveaways: [] }).ok).toBe(true);
  });

  it("rejeita giveaways com item vazio ou que não é lista", () => {
    expectProblem(
      { ...validDossier(), giveaways: ["x", "  "] },
      "giveaways[1]",
      /giveaway não pode ser vazio/,
    );
    expectProblem({ ...validDossier(), giveaways: "x" }, "giveaways", /uma lista/);
  });

  it("rejeita giveaways duplicados ignorando maiúsculas e acentos", () => {
    expectProblem(
      { ...validDossier(), giveaways: ["São Paulo", "x", "sao paulo"] },
      "giveaways[2]",
      /duplicado de giveaways\[0\]/,
    );
  });

  it("rejeita giveaway que repete um alias", () => {
    expectProblem(
      { ...validDossier(), giveaways: ["x", "ALFA LAB"] },
      "giveaways[1]",
      /repete aliases\[1\]/,
    );
    // Com aliases inválido, o problema é o do campo, sem quebrar a checagem cruzada.
    expectProblem({ ...validDossier(), aliases: "x", giveaways: ["x"] }, "aliases", /uma lista/);
  });

  it("rejeita nível de fato inválido", () => {
    const d = validDossier();
    facts(d)[0] = fact("hard", 1);
    expectProblem(d, "facts[0].level", /obscure, medium ou easy/);
  });

  it("rejeita fato sem source, com texto vazio ou com source que não é URL https", () => {
    const missing = validDossier();
    const { source: _source, ...withoutSource } = fact("obscure", 1);
    facts(missing)[0] = withoutSource as never;
    expectProblem(missing, "facts[0].source", /campo obrigatório ausente/);

    const emptyText = validDossier();
    facts(emptyText)[1] = { ...fact("obscure", 2), text: "" };
    expectProblem(emptyText, "facts[1].text", /não pode ser vazio/);

    for (const source of ["http://example.com/x", "example.com/x", "ftp://example.com", ""]) {
      const d = validDossier();
      facts(d)[2] = { ...fact("medium", 1), source };
      expectProblem(d, "facts[2].source", /URL https/);
    }
  });

  it("exige pelo menos 2 fatos de cada nível", () => {
    for (const level of ["obscure", "medium", "easy"]) {
      const d = validDossier();
      d.facts = facts(d).filter((f, i) => f.level !== level || i % 2 === 0);
      expectProblem(d, "facts", new RegExp(`2 fatos de nível ${level} \\(tem 1\\)`));
    }
    expectProblem({ ...validDossier(), facts: [] }, "facts", /nível obscure \(tem 0\)/);
  });

  it("rejeita roast vazio ou com item vazio", () => {
    expectProblem({ ...validDossier(), roast: [] }, "roast", /pelo menos 1/);
    expectProblem({ ...validDossier(), roast: [""] }, "roast[0]", /não pode ser vazio/);
  });

  it("rejeita avatar e avatarThinking que não são caminho relativo", () => {
    for (const avatar of [
      "/abs/alfa.svg",
      "../alfa.svg",
      "mascots/../../x.svg",
      "C:/x.svg",
      "a\\b.svg",
      "",
    ]) {
      expect(problemsOf({ ...validDossier(), avatar }).map((p) => p.path)).toContain("avatar");
    }
    expectProblem(
      { ...validDossier(), avatarThinking: "/abs.svg" },
      "avatarThinking",
      /caminho relativo/,
    );
  });

  it("rejeita color fora do formato #RRGGBB", () => {
    for (const color of ["4F7CFF", "#4F7CF", "#4F7CFFAA", "#GGGGGG", "azul"]) {
      expectProblem({ ...validDossier(), color }, "color", /#RRGGBB/);
    }
    expect(validateDossier({ ...validDossier(), color: "#abcdef" }).ok).toBe(true);
  });

  it("rejeita tipos errados com mensagem em pt-BR", () => {
    expectProblem({ ...validDossier(), models: "alfa-1" }, "models", /precisa ser uma lista/);
    expectProblem(null, "(raiz)", /precisa ser um objeto/);
  });
});

const participant = (id: string) => ({ id, dossier: "alfa", model: "alfa-1", provider: "p" });
const validSelection = () => ({
  id: "duo",
  name: "Duo",
  participants: [participant("a"), participant("b")],
});

describe("selectionSchema", () => {
  it("aceita uma seleção válida", () => {
    expect(parseSelection(validSelection()).participants).toHaveLength(2);
  });

  it("exige pelo menos 2 participantes", () => {
    const result = validateSelection({ ...validSelection(), participants: [participant("a")] });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.problems[0]?.message).toMatch(/pelo menos 2 participantes/);
  });

  it("rejeita ids de participante repetidos", () => {
    const result = validateSelection({
      ...validSelection(),
      participants: [participant("a"), participant("a")],
    });
    expect(result).toEqual({
      ok: false,
      problems: [{ path: "participants[1].id", message: "id de participante repetido: a" }],
    });
  });

  it("rejeita campo desconhecido dentro de um participante", () => {
    const result = validateSelection({
      ...validSelection(),
      participants: [{ ...participant("a"), x: 1 }, participant("b")],
    });
    expect(result).toEqual({
      ok: false,
      problems: [{ path: "participants[0].x", message: "campo desconhecido" }],
    });
  });

  it("é estrita e exige todos os campos do participante", () => {
    const result = validateSelection({
      ...validSelection(),
      extra: true,
      participants: [participant("a"), { id: "b", dossier: "alfa", model: "alfa-1" }],
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.problems).toContainEqual({ path: "extra", message: "campo desconhecido" });
      expect(result.problems).toContainEqual({
        path: "participants[1].provider",
        message: "campo obrigatório ausente",
      });
    }
  });
});
