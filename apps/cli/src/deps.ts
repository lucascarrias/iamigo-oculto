import type { LlmProvider } from "@iamigo/providers";

// Tudo o que o CLI usa do mundo de fora, injetado para os testes (plano M4, Q1).
export type CliDeps = {
  /** Variáveis de ambiente: a chave só é lida daqui (`OPENCODE_API_KEY`). */
  env: Readonly<Record<string, string | undefined>>;
  stdout: (text: string) => void;
  stderr: (text: string) => void;
  /** Relógio de verdade no uso normal: `createdAt`, `at` dos eventos, id padrão e duração. */
  now: () => Date;
  /** Monta o provedor a partir da chave. Só é chamado depois de a chave ser validada. */
  createProvider: (apiKey: string) => LlmProvider;
  /** Semente padrão quando não há `--seed`. */
  randomSeed: () => string;
  /** Pasta de trabalho: `--out` relativo sai daqui. */
  cwd: string;
  /** Pasta dos dossiês e das seleções. */
  dossiersDir: string;
  /** Interrupção (Ctrl+C): a partida para e nada é gravado. */
  signal?: AbortSignal;
};

/** A chave do OpenCode Zen vem só desta variável de ambiente. */
export const API_KEY_ENV = "OPENCODE_API_KEY";

export const EXIT_OK = 0;
export const EXIT_FAILED = 1;
export const EXIT_USAGE = 2;
/** Interrompido por SIGINT (128 + 2). */
export const EXIT_INTERRUPTED = 130;
