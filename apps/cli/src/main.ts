#!/usr/bin/env node
// CLI do IAmigo Oculto (M4). Roda direto no Node 24, sem build: `pnpm iamigo <comando>`.
// `main` recebe tudo de fora por `deps` (testes usam provedor falso, relógio fixo e pastas
// temporárias); o embrulho no fim do arquivo liga as dependências de verdade.

import { randomBytes } from "node:crypto";
import { createZenProvider } from "@iamigo/providers/zen";
import { generate } from "./commands/generate.ts";
import { indexCommand } from "./commands/index.ts";
import { report } from "./commands/report.ts";
import { type CliDeps, EXIT_FAILED, EXIT_OK, EXIT_USAGE } from "./deps.ts";
import { createRedactor } from "./redact.ts";
import { DEFAULT_DOSSIERS_DIR } from "./selection.ts";

export type { CliDeps } from "./deps.ts";

export const USAGE = `Uso: pnpm iamigo <comando> [opções]

Comandos:
  generate    joga uma partida entre modelos e grava o JSON em matches/
  index       reconstrói matches/index.json a partir das partidas da pasta
  report      resume custo, tokens, latência e fallback das partidas gravadas

Use "pnpm iamigo <comando> --help" para ver as opções de cada comando.`;

/** Nunca rejeita: um erro inesperado vira mensagem (sem a chave) e código 1. */
export async function main(argv: readonly string[], deps: CliDeps): Promise<number> {
  try {
    return await dispatch(argv, deps);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    deps.stderr(createRedactor(deps.env).redact(`Erro inesperado: ${message}\n`));
    return EXIT_FAILED;
  }
}

async function dispatch(argv: readonly string[], deps: CliDeps): Promise<number> {
  const [command, ...rest] = argv;
  if (command === undefined || command === "--help" || command === "-h" || command === "help") {
    deps.stdout(`${USAGE}\n`);
    return EXIT_OK;
  }
  if (command === "generate") return generate(rest, deps);
  if (command === "index") return indexCommand(rest, deps);
  if (command === "report") return report(rest, deps);
  deps.stderr(`Comando desconhecido: ${command}\n\n${USAGE}\n`);
  return EXIT_USAGE;
}

/** Semente padrão: 8 caracteres hexadecimais aleatórios. */
export function randomSeed(): string {
  return randomBytes(4).toString("hex");
}

if (import.meta.main) {
  const controller = new AbortController();
  // Primeiro Ctrl+C: interrompe a partida sem gravar. O segundo usa o tratamento padrão.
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
  // Com Ctrl+C, `main` devolve 130 na hora (corrida com o sinal), sem esperar o lote em curso;
  // depois de uma falha, outros jogadores do lote podem ainda estar chamando o provedor.
  // `process.exit` descarta essas chamadas em voo em vez de esperar por elas.
  process.exit(code);
}
