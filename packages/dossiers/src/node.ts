/// <reference types="node" />
import { readdirSync, readFileSync, statSync } from "node:fs";
import { basename, join, relative, resolve } from "node:path";
import { parse } from "yaml";
import {
  checkSelectionAgainstDossiers,
  type Dossier,
  type Problem,
  type Selection,
  type ValidationResult,
  validateDossier,
  validateSelection,
} from "./schema.ts";

// Carregamento dos dossiês e seleções a partir do disco (só Node). Os dossiês ficam em
// `<dir>/<id>.yaml` e as seleções em `<dir>/selections/*.yaml` (SPEC §9 e §10).

export const SELECTIONS_DIR = "selections";

/** Um problema de validação ligado a um arquivo. */
export interface FileProblem extends Problem {
  file: string;
}

export class DossierLoadError extends Error {
  readonly problems: readonly FileProblem[];

  constructor(problems: readonly FileProblem[]) {
    super(problems.map((problem) => formatProblem(problem)).join("\n"));
    this.name = "DossierLoadError";
    this.problems = problems;
  }
}

/** Uma linha por problema: `arquivo: campo: mensagem`, com o arquivo relativo a `from`. */
export function formatProblem(problem: FileProblem, from?: string): string {
  const file = from === undefined ? problem.file : relative(from, problem.file);
  return `${file}: ${problem.path}: ${problem.message}`;
}

function listYamlFiles(dir: string): string[] {
  if (statSync(dir, { throwIfNoEntry: false })?.isDirectory() !== true) return [];
  return readdirSync(dir)
    .filter((name) => name.endsWith(".yaml"))
    .sort()
    .map((name) => join(dir, name))
    .filter((file) => statSync(file, { throwIfNoEntry: false })?.isFile() === true);
}

function readYaml(
  file: string,
): { ok: true; value: unknown } | { ok: false; problem: FileProblem } {
  try {
    return { ok: true, value: parse(readFileSync(file, "utf8")) };
  } catch (error) {
    const detail =
      error instanceof Error
        ? (error.message.split("\n")[0] ?? "").replace(/:$/, "")
        : String(error);
    return { ok: false, problem: { file, path: "(arquivo)", message: `YAML inválido: ${detail}` } };
  }
}

function withFile(file: string, problems: readonly Problem[]): FileProblem[] {
  return problems.map((problem) => ({ file, ...problem }));
}

function readAndValidate<T>(
  file: string,
  validate: (input: unknown) => ValidationResult<T>,
): { value?: T; problems: FileProblem[] } {
  const raw = readYaml(file);
  if (!raw.ok) return { problems: [raw.problem] };
  const result = validate(raw.value);
  if (!result.ok) return { problems: withFile(file, result.problems) };
  return { value: result.value, problems: [] };
}

function isFile(path: string): boolean {
  return statSync(path, { throwIfNoEntry: false })?.isFile() === true;
}

/** Valida um dossiê já lido: o id é o nome do arquivo e os avatares existem em `dir`. */
function checkDossierFile(file: string, dir: string, dossier: Dossier): FileProblem[] {
  const problems: FileProblem[] = [];
  const expectedId = basename(file, ".yaml");
  if (dossier.id !== expectedId) {
    problems.push({
      file,
      path: "id",
      message: `id precisa ser igual ao nome do arquivo (${expectedId})`,
    });
  }
  for (const field of ["avatar", "avatarThinking"] as const) {
    const path = dossier[field];
    if (path !== undefined && !isFile(resolve(dir, path))) {
      problems.push({ file, path: field, message: `arquivo não encontrado: ${path}` });
    }
  }
  return problems;
}

/** Lê e valida todos os dossiês de `dir`, sem lançar erro. */
export function collectDossiers(dir: string): { dossiers: Dossier[]; problems: FileProblem[] } {
  const dossiers: Dossier[] = [];
  const problems: FileProblem[] = [];
  for (const file of listYamlFiles(dir)) {
    const { value, problems: fileProblems } = readAndValidate(file, validateDossier);
    const extra = value === undefined ? [] : checkDossierFile(file, dir, value);
    problems.push(...fileProblems, ...extra);
    if (value !== undefined && extra.length === 0) dossiers.push(value);
  }
  return { dossiers, problems };
}

/** Carrega os dossiês de `dir` (`<dir>/*.yaml`); lança `DossierLoadError` se algum for inválido. */
export function loadDossiers(dir: string): Dossier[] {
  const { dossiers, problems } = collectDossiers(dir);
  if (problems.length > 0) throw new DossierLoadError(problems);
  return dossiers;
}

/** Carrega e valida o formato de uma seleção; lança `DossierLoadError` se for inválida. */
export function loadSelection(file: string): Selection {
  const { value, problems } = readAndValidate(file, validateSelection);
  if (value === undefined) throw new DossierLoadError(problems);
  return value;
}

/**
 * Valida a pasta inteira: dossiês em `<dir>/*.yaml` e seleções em `<dir>/selections/*.yaml`,
 * conferindo cada seleção contra os dossiês. Não lança erro nem escreve na saída.
 */
export function checkDossiersDir(dir: string): {
  ok: boolean;
  dossiers: number;
  /** Dossiês válidos com o campo opcional `giveaways` preenchido. */
  giveaways: number;
  selections: number;
  problems: FileProblem[];
} {
  const { dossiers, problems } = collectDossiers(dir);
  const selectionFiles = listYamlFiles(join(dir, SELECTIONS_DIR));
  for (const file of selectionFiles) {
    const { value, problems: fileProblems } = readAndValidate(file, validateSelection);
    problems.push(...fileProblems);
    if (value === undefined) continue;
    const crossProblems = checkSelectionAgainstDossiers(value, dossiers);
    problems.push(...withFile(file, crossProblems));
  }
  return {
    ok: problems.length === 0,
    dossiers: dossiers.length,
    giveaways: dossiers.filter((dossier) => (dossier.giveaways?.length ?? 0) > 0).length,
    selections: selectionFiles.length,
    problems,
  };
}
