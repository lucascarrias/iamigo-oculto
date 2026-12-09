import { statSync } from "node:fs";
import { relative, resolve } from "node:path";
import { parseArgs } from "node:util";
import { type Match, type MatchEvent, parseMatch, runMatch } from "@iamigo/engine";
import { createLlmPlayer } from "@iamigo/players";
import { type LlmProvider, ProviderError } from "@iamigo/providers";
import {
  API_KEY_ENV,
  type CliDeps,
  EXIT_FAILED,
  EXIT_INTERRUPTED,
  EXIT_OK,
  EXIT_USAGE,
} from "../deps.ts";
import { UsageError } from "../errors.ts";
import { writeIndex } from "../index-file.ts";
import { createProgress } from "../progress.ts";
import { createRedactor } from "../redact.ts";
import { DEFAULT_SELECTION, listSelections, loadSelectionParticipants } from "../selection.ts";
import { formatSummary } from "../summary.ts";
import {
  defaultMatchId,
  isValidMatchId,
  matchFilePath,
  nextFreeMatchId,
  serializeMatch,
  writeNewFileAtomic,
} from "../write.ts";

// `iamigo generate`: joga uma partida de verdade e grava `<out>/<id>.json` (SPEC §7, §11, §12).
// Tudo ou nada: só grava quando a partida termina (`match_finished`).

export const DEFAULT_OUT = "matches";
/** Tentativas de achar um id livre na hora de gravar (o arquivo pode surgir no meio). */
const MAX_WRITE_ATTEMPTS = 100;

export const GENERATE_USAGE = `Uso: pnpm iamigo generate [opções]

Joga uma partida entre os modelos de uma seleção e grava o JSON em <out>/<id>.json.

  --selection <id>      seleção de participantes (padrão: ${DEFAULT_SELECTION})
  --participants <n>    só os n primeiros participantes da seleção (padrão: todos; mínimo 3)
  --seed <texto>        semente da partida (padrão: sorteada; aparece no resumo)
  --out <pasta>         pasta das partidas (padrão: ${DEFAULT_OUT}/, relativa à pasta atual)
  --id <id>             id da partida (padrão: <seleção>-<AAAAMMDD>-<HHmm> em UTC, com
                        sufixo -2, -3... se já existir); letras minúsculas, números e hífens
  --list-selections     lista as seleções disponíveis e sai
  --quiet               não mostra o progresso (o resumo final continua)
  --help                mostra esta ajuda

A chave do OpenCode Zen vem só da variável de ambiente ${API_KEY_ENV}.
Códigos de saída: 0 partida gravada, 1 a partida falhou, 2 erro de uso ou configuração,
130 interrompida (Ctrl+C). Em caso de falha ou interrupção, nada é gravado.`;

type GenerateValues = {
  selection?: string;
  participants?: string;
  seed?: string;
  out?: string;
  id?: string;
  "list-selections"?: boolean;
  quiet?: boolean;
  help?: boolean;
};

function parseGenerateArgs(argv: readonly string[]): GenerateValues {
  try {
    const { values } = parseArgs({
      args: [...argv],
      options: {
        selection: { type: "string" },
        participants: { type: "string" },
        seed: { type: "string" },
        out: { type: "string" },
        id: { type: "string" },
        "list-selections": { type: "boolean" },
        quiet: { type: "boolean" },
        help: { type: "boolean" },
      },
      strict: true,
      allowPositionals: false,
    });
    return values;
  } catch (error) {
    throw new UsageError(translateParseError(error));
  }
}

/** Mensagens do `parseArgs` (em inglês) em português. */
function translateParseError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  const code = (error as { code?: unknown } | null)?.code;
  const quoted = /'([^' ]+)/.exec(message)?.[1];
  switch (code) {
    case "ERR_PARSE_ARGS_UNKNOWN_OPTION":
      return `Opção desconhecida: ${quoted ?? message}`;
    case "ERR_PARSE_ARGS_UNEXPECTED_POSITIONAL":
      return `Argumento inesperado: ${quoted ?? message}`;
    case "ERR_PARSE_ARGS_INVALID_OPTION_VALUE":
      return (
        `A opção ${quoted ?? ""} está sem valor ou com um valor inválido ` +
        '(para um valor que começa com "-", use --opção=valor).'
      );
    default:
      return `Opções inválidas: ${message}`;
  }
}

/** Caminho relativo à pasta atual quando o arquivo está dentro dela; senão, absoluto. */
function displayPath(file: string, cwd: string): string {
  const path = relative(cwd, file);
  return path === "" || path.startsWith("..") ? file : path;
}

function parseCount(text: string | undefined): number | undefined {
  if (text === undefined) return undefined;
  if (!/^\d+$/.test(text)) {
    throw new UsageError(`--participants deve ser um número inteiro (recebido: "${text}").`);
  }
  return Number(text);
}

/** Pasta de saída e id da partida, validados antes de qualquer chamada ao provedor. */
function resolveTarget(
  values: GenerateValues,
  selectionId: string,
  deps: CliDeps,
): { outDir: string; id: string } {
  const outDir = resolve(deps.cwd, values.out ?? DEFAULT_OUT);
  const stat = statSync(outDir, { throwIfNoEntry: false });
  if (stat !== undefined && !stat.isDirectory()) {
    throw new UsageError(`--out aponta para um arquivo, não para uma pasta: ${outDir}`);
  }
  if (values.id === undefined) {
    return { outDir, id: nextFreeMatchId(outDir, defaultMatchId(selectionId, deps.now())) };
  }
  if (!isValidMatchId(values.id)) {
    throw new UsageError(
      `--id inválido: "${values.id}". Use letras minúsculas, números e hífens, começando por ` +
        'letra ou número ("index" é reservado).',
    );
  }
  const file = matchFilePath(outDir, values.id);
  if (statSync(file, { throwIfNoEntry: false }) !== undefined) {
    throw new UsageError(
      `Já existe uma partida com o id "${values.id}" (${displayPath(file, deps.cwd)}); ` +
        "escolha outro --id. O CLI nunca sobrescreve partidas.",
    );
  }
  return { outDir, id: values.id };
}

const ABORTED = Symbol("aborted");

class InterruptedError extends Error {
  constructor() {
    super("Partida interrompida.");
    this.name = "InterruptedError";
  }
}

/** Promessa que resolve em `ABORTED` quando o sinal dispara (e nunca, sem sinal). */
function whenAborted(signal: AbortSignal | undefined): Promise<typeof ABORTED> {
  return new Promise((resolve) => {
    if (signal === undefined) return;
    if (signal.aborted) resolve(ABORTED);
    else signal.addEventListener("abort", () => resolve(ABORTED), { once: true });
  });
}

export async function generate(argv: readonly string[], deps: CliDeps): Promise<number> {
  // Chave: só do ambiente. Nunca é impressa nem gravada; toda saída deste comando passa por
  // `redact`, por garantia (inclusive erros de uso que repetem o que foi digitado).
  const apiKey = (deps.env[API_KEY_ENV] ?? "").trim();
  const { redact, containsSecret } = createRedactor(deps.env);
  const out = (text: string): void => deps.stdout(redact(text));
  const err = (text: string): void => deps.stderr(redact(text));

  let values: GenerateValues;
  let selectionId: string;
  let loaded: ReturnType<typeof loadSelectionParticipants>;
  let target: { outDir: string; id: string };
  let seed: string;
  try {
    values = parseGenerateArgs(argv);
    if (values.help === true) {
      out(`${GENERATE_USAGE}\n`);
      return EXIT_OK;
    }
    if (values["list-selections"] === true) {
      const ids = listSelections(deps.dossiersDir);
      out(ids.length > 0 ? `${ids.join("\n")}\n` : "Nenhuma seleção encontrada.\n");
      return EXIT_OK;
    }
    selectionId = values.selection ?? DEFAULT_SELECTION;
    loaded = loadSelectionParticipants(
      deps.dossiersDir,
      selectionId,
      parseCount(values.participants),
    );
    if (values.seed !== undefined && values.seed.trim() === "") {
      throw new UsageError("--seed não pode ser vazia.");
    }
    target = resolveTarget(values, selectionId, deps);
    seed = values.seed ?? deps.randomSeed();
  } catch (error) {
    if (!(error instanceof UsageError)) throw error;
    err(`${error.message}\n\nVeja: pnpm iamigo generate --help\n`);
    return EXIT_USAGE;
  }

  // Chave ausente: para antes de criar o provedor (e de qualquer chamada).
  if (apiKey === "") {
    err(
      `Defina a variável de ambiente ${API_KEY_ENV} com a sua chave do OpenCode Zen ` +
        "para gerar uma partida. A chave nunca é aceita como flag.\n",
    );
    return EXIT_USAGE;
  }
  const quiet = values.quiet === true;
  const progress = (text: string): void => {
    if (!quiet) err(text);
  };
  // Função, não expressão: o sinal muda durante a partida.
  const isAborted = (): boolean => deps.signal?.aborted === true;
  const interrupted = (): number => {
    err("Partida interrompida. Nada foi gravado.\n");
    return EXIT_INTERRUPTED;
  };

  if (isAborted()) return interrupted();

  let provider: LlmProvider;
  try {
    provider = deps.createProvider(apiKey);
  } catch (error) {
    err(`Não foi possível preparar o provedor: ${errorMessage(error)}\n`);
    return EXIT_FAILED;
  }

  const { selection, participants } = loaded;
  const started = deps.now();
  progress(
    `Gerando a partida ${target.id}: ${selection.name}, ${participants.length} participantes, ` +
      `semente "${seed}".\n` +
      `Modelos: ${participants.map((p) => `${p.id} (${p.model})`).join(", ")}\n`,
  );

  const tracker = createProgress();
  const onEvents = (events: readonly MatchEvent[]): void => {
    // Ctrl+C: para no fim do lote em curso.
    if (isAborted()) throw new InterruptedError();
    for (const line of tracker.push(events)) progress(`${line}\n`);
  };

  let match: Match;
  try {
    const playing = runMatch({
      id: target.id,
      seed,
      participants,
      clock: deps.now,
      players: participants.map((participant) =>
        createLlmPlayer({
          id: participant.id,
          provider,
          model: participant.model,
          fallbackSeed: seed,
        }),
      ),
      onEvents,
    });
    // Se a interrupção vencer a corrida, a falha posterior da partida não pode ficar sem dono.
    playing.catch(() => undefined);
    const result = await Promise.race([playing, whenAborted(deps.signal)]);
    if (result === ABORTED) return interrupted();
    match = result;
  } catch (error) {
    if (error instanceof InterruptedError || isAborted()) return interrupted();
    if (error instanceof ProviderError && error.kind === "auth") {
      err(
        `O OpenCode Zen recusou a chave de ${API_KEY_ENV}. Confira a chave e tente de novo. ` +
          "Nada foi gravado.\n",
      );
      return EXIT_FAILED;
    }
    err(`A partida falhou: ${errorMessage(error)}\nNada foi gravado.\n`);
    return EXIT_FAILED;
  }
  if (isAborted()) return interrupted();

  try {
    // Outro processo pode ter criado o arquivo durante a partida: nunca sobrescreve, e a partida
    // (já paga) vai para o próximo id livre. A gravação também recusa destino existente, então
    // um arquivo que surja entre a escolha do id e a gravação leva ao id seguinte.
    const original = match.id;
    for (let attempt = 1; ; attempt += 1) {
      const id = nextFreeMatchId(target.outDir, original);
      const final = parseMatch(id === original ? match : { ...match, id });
      const content = serializeMatch(final);
      if (containsSecret(content)) {
        err("A partida contém o valor da chave; por segurança, nada foi gravado.\n");
        return EXIT_FAILED;
      }
      const file = matchFilePath(target.outDir, id);
      try {
        writeNewFileAtomic(file, content);
      } catch (error) {
        if (isAlreadyExists(error) && attempt < MAX_WRITE_ATTEMPTS) continue;
        throw error;
      }
      if (id !== original) {
        err(`O id ${original} foi ocupado durante a partida; gravada como ${id}.\n`);
      }
      const wallMs = deps.now().getTime() - started.getTime();
      out(`${formatSummary({ match: final, file: displayPath(file, deps.cwd), wallMs })}\n`);
      // A partida já está gravada (e paga): falha no índice avisa, mas não muda o código de saída.
      try {
        const built = writeIndex(target.outDir);
        for (const warning of built.warnings) err(`${warning}\n`);
        out(`Índice atualizado: ${displayPath(built.file, deps.cwd)}\n`);
      } catch (error) {
        err(
          `AVISO: a partida foi gravada, mas não foi possível atualizar o índice ` +
            `(${errorMessage(error)}). Rode "pnpm iamigo index" para reconstruí-lo.\n`,
        );
      }
      return EXIT_OK;
    }
  } catch (error) {
    err(`Não foi possível gravar a partida: ${errorMessage(error)}\n`);
    return EXIT_FAILED;
  }
}

function isAlreadyExists(error: unknown): boolean {
  return (error as { code?: unknown } | null)?.code === "EEXIST";
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
