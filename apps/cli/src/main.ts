#!/usr/bin/env node
// CLI do IAmigo Oculto (M4). Roda direto no Node 24, sem build: `pnpm iamigo <comando>`.
// `main` recebe tudo de fora por `deps` (testes usam provedor falso, relógio fixo e pastas
// temporárias); o embrulho no fim do arquivo liga as dependências de verdade.

import { randomBytes } from "node:crypto";
import { createZenProvider } from "@iamigo/providers/zen";
import { generate } from "./commands/generate.ts";
import { type CliDeps, EXIT_OK, EXIT_USAGE } from "./deps.ts";
import { DEFAULT_DOSSIERS_DIR } from "./selection.ts";

export type { CliDeps } from "./deps.ts";

export const USAGE = `Uso: pnpm iamigo <comando> [opções]

Comandos:
  generate    joga uma partida entre modelos e grava o JSON em matches/

Use "pnpm iamigo <comando> --help" para ver as opções de cada comando.`;

export async function main(argv: readonly string[], deps: CliDeps): Promise<number> {
  const [command, ...rest] = argv;
  if (command === undefined || command === "--help" || command === "-h" || command === "help") {
    deps.stdout(`${USAGE}\n`);
    return EXIT_OK;
  }
  if (command === "generate") return generate(rest, deps);
  deps.stderr(`Comando desconhecido: ${command}\n\n${USAGE}\n`);
  return EXIT_USAGE;
}

/** Semente padrão: 8 caracteres hexadecimais aleatórios. */
export function randomSeed(): string {
  return randomBytes(4).toString("hex");
}

if (import.meta.main) {
  const controller = new AbortController();
  // Primeiro Ctrl+C: para no fim do lote em curso, sem gravar. O segundo encerra na hora.
  process.once("SIGINT", () => {
    process.stderr.write("\nInterrompendo...\n");
    controller.abort();
  });
  const code = await main(process.argv.slice(2), {
    env: process.env,
    stdout: (text) => process.stdout.write(text),
    stderr: (text) => process.stderr.write(text),
    now: () => new Date(),
    createProvider: (apiKey) => createZenProvider({ apiKey }),
    randomSeed,
    cwd: process.cwd(),
    dossiersDir: DEFAULT_DOSSIERS_DIR,
    signal: controller.signal,
  });
  // Chamadas ainda em voo (outros jogadores do lote, depois de uma falha ou de Ctrl+C) não
  // seguram o processo.
  process.exit(code);
}
