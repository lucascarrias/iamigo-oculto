/// <reference types="node" />
// CLI `pnpm dossiers:check`: valida os dossiês e as seleções da pasta do pacote (ou da pasta
// passada como argumento). Roda direto no Node 24, sem build: `node packages/dossiers/src/check.ts`.
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { checkDossiersDir, formatProblem } from "./node.ts";

const packageDir = dirname(dirname(fileURLToPath(import.meta.url)));
const dir = resolve(process.argv[2] ?? packageDir);
const result = checkDossiersDir(dir);
const cwd = process.cwd();

if (result.ok) {
  process.stdout.write(
    `Dossiês OK: ${result.dossiers} dossiê(s) (${result.giveaways} com giveaways) e ${result.selections} seleção(ões) válidos.\n`,
  );
} else {
  for (const problem of result.problems) process.stderr.write(`${formatProblem(problem, cwd)}\n`);
  process.stderr.write(`Dossiês com ${result.problems.length} problema(s).\n`);
  process.exitCode = 1;
}
