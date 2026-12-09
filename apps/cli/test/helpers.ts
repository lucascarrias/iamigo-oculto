import { mkdtempSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { LlmProvider } from "@iamigo/providers";
import type { CliDeps } from "../src/main.ts";
import { DEFAULT_DOSSIERS_DIR } from "../src/selection.ts";

/** Chave falsa e fácil de achar: não pode aparecer em nenhuma saída nem arquivo. */
export const SENTINEL_KEY = "sk-SENTINELA-nao-pode-vazar-7f3a9c2e1b";
/** 9 de dezembro de 2026, 14:30 UTC. */
export const START = Date.UTC(2026, 11, 9, 14, 30, 0);
export const DEFAULT_ID = "classica-8-20261209-1430";

export type Harness = {
  deps: CliDeps;
  dir: string;
  stdout: () => string;
  stderr: () => string;
  /** Chaves recebidas pela fábrica de provedores. */
  providerKeys: string[];
  /** Arquivos na pasta de saída (vazio se ela não existe). */
  files: () => string[];
};

export function tempDir(): string {
  return mkdtempSync(join(tmpdir(), "iamigo-cli-"));
}

export function harness(options: {
  provider?: LlmProvider | (() => LlmProvider);
  env?: Record<string, string | undefined>;
  signal?: AbortSignal;
  seed?: string;
}): Harness {
  const dir = tempDir();
  let out = "";
  let err = "";
  let reads = 0;
  const providerKeys: string[] = [];
  const deps: CliDeps = {
    env: options.env ?? { OPENCODE_API_KEY: SENTINEL_KEY },
    stdout: (text) => {
      out += text;
    },
    stderr: (text) => {
      err += text;
    },
    // Relógio que anda 1 s por leitura.
    now: () => new Date(START + 1000 * reads++),
    createProvider: (apiKey) => {
      providerKeys.push(apiKey);
      const provider = options.provider;
      if (provider === undefined) throw new Error("Provedor não configurado no teste.");
      return typeof provider === "function" ? provider() : provider;
    },
    randomSeed: () => options.seed ?? "semente-sorteada",
    cwd: dir,
    dossiersDir: DEFAULT_DOSSIERS_DIR,
    ...(options.signal === undefined ? {} : { signal: options.signal }),
  };
  return {
    deps,
    dir,
    stdout: () => out,
    stderr: () => err,
    providerKeys,
    files: () => {
      try {
        return readdirSync(join(dir, "matches")).sort();
      } catch {
        return [];
      }
    },
  };
}
