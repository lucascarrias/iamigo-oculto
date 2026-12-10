/// <reference types="node" />

// `pnpm ladder:report`: mede a escada de dicas de partidas já jogadas (M4-04b).
// Roda direto no Node 24: `node scripts/ladder-report.ts --dir <pasta> [--json]`.
// Lê cada `*.json` da pasta (ignora `index.json`; arquivo inválido vira aviso) e imprime as
// métricas por partida e agregadas, com as faixas de aceite do plano M4-04 §5. Não chama LLM.

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { type Match, parseMatch } from "../packages/engine/src/index.ts";
import { buildReport, formatReport } from "./lib/ladder.ts";

const USAGE = "Uso: node scripts/ladder-report.ts --dir <pasta> [--json]";

export type Io = { out: (text: string) => void; err: (text: string) => void };

/** Lê as partidas de uma pasta; o que não der para ler ou validar vira aviso. */
export function loadMatches(dir: string): { matches: Match[]; warnings: string[] } {
  const matches: Match[] = [];
  const warnings: string[] = [];
  const names = readdirSync(dir)
    .filter((name) => name.endsWith(".json") && name !== "index.json")
    .sort();
  for (const name of names) {
    try {
      matches.push(parseMatch(JSON.parse(readFileSync(join(dir, name), "utf8"))));
    } catch (error) {
      const reason = error instanceof Error ? error.message.split("\n")[0] : String(error);
      warnings.push(`${name} ignorado: ${reason}`);
    }
  }
  return { matches, warnings };
}

/** Devolve o código de saída: 0 com partidas lidas, 1 sem nenhuma, 2 em uso incorreto. */
export function main(argv: string[], io: Io): number {
  let values: { dir?: string; json?: boolean };
  try {
    values = parseArgs({
      args: argv,
      options: { dir: { type: "string" }, json: { type: "boolean" } },
      strict: true,
    }).values;
  } catch {
    io.err(`Argumentos inválidos.\n${USAGE}\n`);
    return 2;
  }
  if (values.dir === undefined) {
    io.err(`${USAGE}\n`);
    return 2;
  }
  let loaded: ReturnType<typeof loadMatches>;
  try {
    loaded = loadMatches(values.dir);
  } catch (error) {
    io.err(
      `Não foi possível ler ${values.dir}: ${error instanceof Error ? error.message : String(error)}\n`,
    );
    return 2;
  }
  const report = buildReport(loaded.matches, loaded.warnings);
  if (values.json) io.out(`${JSON.stringify(report, null, 2)}\n`);
  else {
    io.out(formatReport(report));
    // Avisos (arquivos ignorados) vão para o stderr no modo texto; no --json ficam no relatório.
    for (const warning of report.warnings) io.err(`Aviso: ${warning}\n`);
  }
  return loaded.matches.length === 0 ? 1 : 0;
}

if (import.meta.main) {
  process.exitCode = main(process.argv.slice(2), {
    out: (text) => process.stdout.write(text),
    err: (text) => process.stderr.write(text),
  });
}
