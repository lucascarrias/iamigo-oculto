/// <reference types="node" />
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { checkSelectionAgainstDossiers } from "../src/index.ts";
import {
  checkDossiersDir,
  DossierLoadError,
  type FileProblem,
  formatProblem,
  loadDossiers,
  loadSelection,
} from "../src/node.ts";

const fixtures = fileURLToPath(new URL("./fixtures/", import.meta.url));
const valid = join(fixtures, "valid");
const invalid = join(fixtures, "invalid");

const lines = (problems: readonly FileProblem[]) =>
  problems.map((problem) => formatProblem(problem, fixtures));

describe("loadDossiers", () => {
  it("carrega os dossiês válidos de uma pasta", () => {
    const dossiers = loadDossiers(valid);
    expect(dossiers.map((d) => d.id)).toEqual(["alfa"]);
    expect(dossiers[0]?.avatarThinking).toBe("mascots/alfa-pensando.svg");
  });

  it("devolve lista vazia para pasta sem dossiês ou inexistente", () => {
    expect(loadDossiers(join(valid, "mascots"))).toEqual([]);
    expect(loadDossiers(join(fixtures, "nao-existe"))).toEqual([]);
  });

  it("lança DossierLoadError com os problemas de uma pasta inválida", () => {
    expect(() => loadDossiers(invalid)).toThrow(DossierLoadError);
  });
});

describe("loadSelection", () => {
  it("carrega uma seleção válida", () => {
    const selection = loadSelection(join(valid, "selections", "duo.yaml"));
    expect(selection.participants.map((p) => p.id)).toEqual(["alfa-a", "alfa-b"]);
  });

  it("lança erro para YAML que não é seleção", () => {
    expect(() => loadSelection(join(valid, "alfa.yaml"))).toThrow(/campo desconhecido/);
  });
});

describe("checkDossiersDir", () => {
  it("aprova a pasta válida", () => {
    expect(checkDossiersDir(valid)).toEqual({
      ok: true,
      dossiers: 1,
      giveaways: 1,
      selections: 1,
      problems: [],
    });
  });

  it("aprova uma pasta sem dossiês", () => {
    expect(checkDossiersDir(join(valid, "mascots"))).toMatchObject({ ok: true, dossiers: 0 });
  });

  // A ordem dos arquivos é alfabética (readdir não garante ordem), então a lista é fixa.
  it("reporta uma linha por problema, com arquivo e campo, em ordem alfabética de arquivo", () => {
    const result = checkDossiersDir(invalid);
    expect(result.ok).toBe(false);
    expect(result.dossiers).toBe(1);
    expect(lines(result.problems)).toEqual([
      "invalid/alfa.yaml: id: id precisa ser igual ao nome do arquivo (alfa)",
      "invalid/epsilon.yaml: avatarThinking: arquivo não encontrado: mascots/epsilon-pensando.svg",
      "invalid/gama.yaml: avatar: arquivo não encontrado: mascots/gama.svg",
      expect.stringMatching(/^invalid\/quebrado\.yaml: \(arquivo\): YAML inválido: /),
      "invalid/selections/modelo.yaml: participants[1].model: modelo alfa-9 não está em models do dossiê delta",
      "invalid/selections/ruim.yaml: participants[0].dossier: dossiê não encontrado ou inválido: gama",
      "invalid/selections/ruim.yaml: participants[1].dossier: dossiê não encontrado ou inválido: inexistente",
    ]);
  });
});

describe("checkSelectionAgainstDossiers", () => {
  it("não reporta nada quando dossiê e modelo batem", () => {
    const dossiers = loadDossiers(valid);
    const selection = loadSelection(join(valid, "selections", "duo.yaml"));
    expect(checkSelectionAgainstDossiers(selection, dossiers)).toEqual([]);
  });
});
