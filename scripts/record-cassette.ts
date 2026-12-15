/// <reference types="node" />
// `pnpm cassettes:record`: grava uma partida da "Clássica 8 Lite" (seleção `classica-8-lite`, modelos leves) com cassete
// (M3-07, SPEC §13). Os nomes das fixtures continuam `classica-8` e `test-3`.
// Roda direto no Node 24, sem build: `node scripts/record-cassette.ts [opções]`.
//
// Modos:
// - padrão (gravar): lê OPENCODE_API_KEY do ambiente, joga a partida contra o OpenCode Zen com o
//   cassete em modo record e escreve `fixtures/cassettes/<nome>.json` e
//   `fixtures/matches/llm-<nome>.json`. A chave nunca é impressa nem gravada.
// - `--dry-run`: o mesmo fluxo com um provedor falso embutido, sem chave e sem rede. Serve para
//   testar o script e gerou o cassete de teste: `--dry-run --name test-3 --participants 3`.
// - `--replay`: joga de novo contra o cassete gravado (sem provedor nem rede) e compara byte a
//   byte com a partida gravada.
//
// Determinismo: semente fixa, relógio da partida injetado (começa na noite de Natal e anda 1 s
// por leitura) e um relógio virtual por jogador, que avança com o `latencyMs` gravado de cada
// chamada e com as esperas do backoff. Assim o `meta.latencyMs` dos eventos vem do cassete e a
// reprodução sai idêntica à gravação.
//
// Os pacotes são importados por caminho relativo: a raiz do repositório não depende dos pacotes
// do workspace, e cada pacote resolve as próprias dependências.

import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { loadDossiers, loadSelection } from "../packages/dossiers/src/node.ts";
import type { Dossier } from "../packages/dossiers/src/schema.ts";
import { createRng, type Match, type Participant, runMatch } from "../packages/engine/src/index.ts";
import { createLlmPlayer, type PlayerProfile } from "../packages/players/src/index.ts";
import {
  type CassetteStore,
  canonicalJson,
  createMemoryCassetteStore,
  type GenerateRequest,
  type GenerateResult,
  type LlmProvider,
  normalizeRequest,
  ProviderError,
  parseCassette,
  type Usage,
  withCassette,
} from "../packages/providers/src/index.ts";

export const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const DOSSIERS_DIR = join(REPO_ROOT, "packages", "dossiers");
export const SELECTION_FILE = join(DOSSIERS_DIR, "selections", "classica-8-lite.yaml");
export const DEFAULT_FIXTURES_DIR = join(REPO_ROOT, "fixtures");
export const DEFAULT_NAME = "classica-8";
export const DEFAULT_DRY_RUN_NAME = "dry-run";
export const DEFAULT_SEED = "cassete-classica-8";
/** Início da partida gravada: noite de Natal, como a partida do protótipo. */
export const MATCH_START = Date.UTC(2026, 11, 24, 21, 0, 0);
export const FAKE_PROVIDER_ID = "fake";
export const API_KEY_ENV = "OPENCODE_API_KEY";

export type ProfiledParticipant = Participant & { profile: PlayerProfile };

export function cassettePath(fixturesDir: string, name: string): string {
  return join(fixturesDir, "cassettes", `${name}.json`);
}

export function matchPath(fixturesDir: string, name: string): string {
  return join(fixturesDir, "matches", `llm-${name}.json`);
}

/** Mesmo formato das partidas publicadas: 2 espaços e quebra de linha final. */
export function serializeMatch(match: Match): string {
  return `${JSON.stringify(match, null, 2)}\n`;
}

/** Escrita atômica: arquivo temporário na mesma pasta e `rename` por cima do destino. */
export function writeFileAtomic(file: string, content: string): void {
  mkdirSync(dirname(file), { recursive: true });
  const temporary = `${file}.${process.pid}.tmp`;
  try {
    writeFileSync(temporary, content, "utf8");
    renameSync(temporary, file);
  } catch (error) {
    rmSync(temporary, { force: true });
    throw error;
  }
}

/** Armazenamento do cassete em disco, injetado no `withCassette` (o pacote não usa `node:fs`). */
export function createFileCassetteStore(file: string): CassetteStore {
  return {
    async read() {
      return existsSync(file) ? readFileSync(file, "utf8") : undefined;
    },
    async write(content) {
      writeFileAtomic(file, content);
    },
  };
}

// ---------------------------------------------------------------------------------------------
// Participantes

/** Os `count` primeiros participantes da "Clássica 8 Lite", com o dossiê como perfil. */
export function loadParticipants(count: number, providerId: string): ProfiledParticipant[] {
  const selection = loadSelection(SELECTION_FILE);
  if (!Number.isInteger(count) || count < 3 || count > selection.participants.length) {
    throw new Error(
      `--participants deve ser um inteiro de 3 a ${selection.participants.length} (recebido: ${count}).`,
    );
  }
  const dossiers = new Map<string, Dossier>(
    loadDossiers(DOSSIERS_DIR).map((dossier) => [dossier.id, dossier]),
  );
  return selection.participants.slice(0, count).map((entry) => {
    const dossier = dossiers.get(entry.dossier);
    if (dossier === undefined) throw new Error(`Dossiê não encontrado: ${entry.dossier}.`);
    return {
      id: entry.id,
      name: dossier.name,
      dossier: dossier.id,
      model: entry.model,
      // O provedor do evento e o do participante são o mesmo (o falso, no --dry-run).
      provider: providerId,
      color: dossier.color,
      profile: dossier,
    };
  });
}

// ---------------------------------------------------------------------------------------------
// Partida

export type PlayOptions = {
  name: string;
  seed: string;
  participants: readonly ProfiledParticipant[];
  provider: LlmProvider;
  /** Espera de verdade no backoff (só na gravação real, para respeitar limites de taxa). */
  realSleep?: boolean;
};

const sleepFor = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

/**
 * Relógio virtual de um jogador: anda o `latencyMs` de cada resposta (gravado no cassete), o
 * `timeoutMs` de cada timeout e cada espera do backoff. Um jogador faz uma ação por vez, então
 * o relógio dele não sofre com a concorrência entre jogadores.
 */
function timedPlayer(participant: ProfiledParticipant, options: PlayOptions) {
  let elapsed = 0;
  const provider: LlmProvider = {
    id: options.provider.id,
    async generate(req: GenerateRequest): Promise<GenerateResult> {
      try {
        const result = await options.provider.generate(req);
        elapsed += result.latencyMs;
        return result;
      } catch (error) {
        if (error instanceof ProviderError && error.kind === "timeout") elapsed += req.timeoutMs;
        throw error;
      }
    },
  };
  return createLlmPlayer({
    id: participant.id,
    provider,
    model: participant.model,
    fallbackSeed: options.seed,
    now: () => elapsed,
    sleep: async (ms) => {
      elapsed += ms;
      if (options.realSleep === true) await sleepFor(ms);
    },
  });
}

export function playMatch(options: PlayOptions): Promise<Match> {
  let reads = 0;
  return runMatch({
    id: `llm-${options.name}`,
    seed: options.seed,
    participants: options.participants,
    clock: () => {
      const date = new Date(MATCH_START + reads * 1000);
      reads += 1;
      return date;
    },
    players: options.participants.map((participant) => timedPlayer(participant, options)),
  });
}

// ---------------------------------------------------------------------------------------------
// Provedor falso do --dry-run
//
// Responde em função só do conteúdo da requisição (e da ocorrência de requisições idênticas),
// então grava o mesmo cassete a cada execução. Tem um roteiro de falhas para cobrir os caminhos
// de `meta` (novas tentativas e falas de emergência), pelo índice do modelo na lista recebida:
// - modelo 0, presente: a 1ª resposta não é JSON → correção e nova tentativa;
// - modelo 1, palpites da dica 1: timeout sempre → 4 tentativas e palpite de emergência;
// - modelo 1, agradecimento: HTTP 400 (não repetível) → agradecimento de emergência;
// - modelo 2, dicas: a 1ª chamada falha com `parse` (com consumo) → nova tentativa.

const FAKE_GIFTS = [
  { name: "Uma caneca de café que nunca esfria", line: "Para as madrugadas de inferência." },
  { name: "Um cachecol tricotado com tokens", line: "Para aquecer os servidores no inverno." },
  { name: "Um manual de prompts em capa dura", line: "Porque instrução boa nunca é demais." },
  { name: "Um teclado mecânico de brinquedo", line: "Para digitar respostas com estilo." },
] as const;

const FAKE_HINTS = [
  "O meu amigo oculto responde rápido, mas às vezes pensa demais.",
  "O meu amigo oculto adora uma lista com tópicos.",
  "O meu amigo oculto nunca esquece de explicar o raciocínio.",
  "O meu amigo oculto já foi atualizado mais vezes do que consegue contar.",
] as const;

const FAKE_QUIPS = [
  "Palpite de quem leu as dicas com atenção.",
  "Vou nesse, mas sem apostar o meu contexto.",
  "Intuição de modelo de teste.",
] as const;

const FAKE_THANKS = [
  "Obrigado! Era exatamente o que faltava na minha rotina de testes.",
  "Que presente! Vou guardar com carinho no meu cache.",
  "Adorei, e prometo não alucinar sobre quem me deu.",
] as const;

type FakeAction = "gift" | "hint" | "guess" | "thanks";

function fakeAction(req: GenerateRequest): FakeAction {
  const properties = Object.keys((req.schema?.properties ?? {}) as Record<string, unknown>);
  if (properties.includes("hint")) return "hint";
  if (properties.includes("target")) return "guess";
  if (properties.includes("thanks")) return "thanks";
  return "gift";
}

function candidatesOf(user: string): string[] {
  // O bloco dos candidatos vai até a próxima linha em branco.
  const [, after = ""] = user.split("Candidatos (use o id no campo target):\n");
  const [block = ""] = after.split("\n\n");
  return [...block.matchAll(/^- ([a-z0-9-]+): /gm)].map((match) => match[1] as string);
}

const tokensOf = (text: string): number => Math.ceil(text.length / 4);

function fakeUsage(req: GenerateRequest, output: string): Usage {
  const inputTokens = tokensOf(req.system + req.messages.map((m) => m.content).join(""));
  const outputTokens = tokensOf(output);
  // Preço fictício: US$ 1 por milhão de tokens de entrada e US$ 4 por milhão de saída.
  const costUsd = Math.round(inputTokens + outputTokens * 4) / 1_000_000;
  return { inputTokens, outputTokens, costUsd };
}

export function createFakeProvider(models: readonly string[]): LlmProvider {
  const occurrences = new Map<string, number>();
  return {
    id: FAKE_PROVIDER_ID,
    async generate(req) {
      const canonical = canonicalJson(normalizeRequest(req));
      const n = occurrences.get(canonical) ?? 0;
      occurrences.set(canonical, n + 1);
      const rng = createRng(`${canonical}:${n}`);
      const role = models.indexOf(req.model);
      const action = fakeAction(req);
      const user = req.messages[0]?.content ?? "";
      const reply = (json: Record<string, unknown> | undefined, raw?: string): GenerateResult => {
        const text = raw ?? JSON.stringify(json);
        const usage = fakeUsage(req, text);
        return {
          text,
          ...(json === undefined ? {} : { json }),
          usage,
          latencyMs: 200 + (usage.inputTokens % 800),
        };
      };

      if (role === 0 && action === "gift" && req.messages.length === 1) {
        return reply(undefined, "Desculpe, hoje eu não consigo responder em JSON.");
      }
      if (role === 1 && action === "guess" && user.includes("depois da dica 1 de 3")) {
        throw new ProviderError({
          kind: "timeout",
          message: "Timeout simulado pelo provedor falso.",
        });
      }
      if (role === 1 && action === "thanks") {
        throw new ProviderError({
          kind: "http",
          status: 400,
          message: "Requisição recusada pelo provedor falso.",
        });
      }
      if (role === 2 && action === "hint" && n === 0) {
        throw new ProviderError({
          kind: "parse",
          message: "Resposta ilegível simulada pelo provedor falso.",
          usage: fakeUsage(req, "{"),
        });
      }

      switch (action) {
        case "gift": {
          const gift = rng.pick(FAKE_GIFTS);
          return reply({ name: gift.name, line: gift.line });
        }
        case "hint":
          return reply({ hint: rng.pick(FAKE_HINTS) });
        case "guess": {
          const candidates = candidatesOf(user);
          if (candidates.length === 0) throw new Error("Provedor falso: prompt sem candidatos.");
          return reply({ target: rng.pick(candidates), quip: rng.pick(FAKE_QUIPS) });
        }
        case "thanks":
          return reply({ thanks: rng.pick(FAKE_THANKS) });
      }
    },
  };
}

// ---------------------------------------------------------------------------------------------
// Gravar e reproduzir

export type RecordOptions = {
  name: string;
  seed: string;
  participants: number;
  fixturesDir: string;
  /** Provedor de verdade (gravação) ou o falso (--dry-run). */
  provider: LlmProvider;
  realSleep?: boolean;
};

export type RecordResult = { match: Match; cassette: string; files: string[] };

export async function recordMatch(options: RecordOptions): Promise<RecordResult> {
  const cassetteFile = cassettePath(options.fixturesDir, options.name);
  const matchFile = matchPath(options.fixturesDir, options.name);
  const participants = loadParticipants(options.participants, options.provider.id);
  const provider = withCassette(options.provider, {
    mode: "record",
    store: createFileCassetteStore(cassetteFile),
  });
  const match = await playMatch({
    name: options.name,
    seed: options.seed,
    participants,
    provider,
    realSleep: options.realSleep,
  });
  writeFileAtomic(matchFile, serializeMatch(match));
  return { match, cassette: readFileSync(cassetteFile, "utf8"), files: [cassetteFile, matchFile] };
}

export type ReplayResult = {
  match: Match;
  /** Partida reproduzida, serializada. */
  replayed: string;
  /** Partida gravada, como está no disco. */
  stored: string;
  identical: boolean;
  files: string[];
};

/**
 * Joga de novo contra o cassete gravado. A semente e o número de participantes vêm da partida
 * gravada; dossiês, seleção e prompts vêm do código atual, então qualquer mudança neles aparece
 * como falta no cassete ou como diferença no resultado.
 */
export async function replayMatch(options: {
  name: string;
  fixturesDir: string;
}): Promise<ReplayResult> {
  const cassetteFile = cassettePath(options.fixturesDir, options.name);
  const matchFile = matchPath(options.fixturesDir, options.name);
  for (const file of [cassetteFile, matchFile]) {
    if (!existsSync(file)) throw new Error(`Arquivo não encontrado: ${file}`);
  }
  const cassetteText = readFileSync(cassetteFile, "utf8");
  const stored = readFileSync(matchFile, "utf8");
  const { provider: providerId } = await parseCassette(cassetteText);
  const recorded = JSON.parse(stored) as Match;
  const participants = loadParticipants(recorded.participants.length, providerId);
  const ids = participants.map((participant) => participant.id).join(",");
  if (ids !== recorded.participants.map((participant) => participant.id).join(",")) {
    throw new Error("Os participantes da partida gravada não são os da seleção atual.");
  }
  // O provedor embrulhado nunca é chamado em replay; se fosse, seria um erro.
  const offline: LlmProvider = {
    id: providerId,
    async generate() {
      throw new Error("A reprodução não chama provedor de verdade.");
    },
  };
  const provider = withCassette(offline, {
    mode: "replay",
    store: createMemoryCassetteStore(cassetteText),
  });
  const match = await playMatch({
    name: options.name,
    seed: recorded.seed,
    participants,
    provider,
  });
  const replayed = serializeMatch(match);
  return {
    match,
    replayed,
    stored,
    identical: replayed === stored,
    files: [cassetteFile, matchFile],
  };
}

// ---------------------------------------------------------------------------------------------
// Resumo

export type MatchStats = {
  events: number;
  turns: number;
  rounds: number;
  answers: number;
  attempts: number;
  fallbacks: number;
  retried: number;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
};

export function matchStats(match: Match): MatchStats {
  const stats: MatchStats = {
    events: match.events.length,
    turns: 0,
    rounds: 0,
    answers: 0,
    attempts: 0,
    fallbacks: 0,
    retried: 0,
    inputTokens: 0,
    outputTokens: 0,
    costUsd: 0,
  };
  for (const event of match.events) {
    if (event.type === "turn_started") stats.turns += 1;
    if (event.type === "round_scored") stats.rounds += 1;
    if (!("meta" in event) || event.meta === undefined) continue;
    const { meta } = event;
    stats.answers += 1;
    stats.attempts += meta.attempts;
    if (meta.fallback) stats.fallbacks += 1;
    else if (meta.attempts > 1) stats.retried += 1;
    stats.inputTokens += meta.usage?.inputTokens ?? 0;
    stats.outputTokens += meta.usage?.outputTokens ?? 0;
    stats.costUsd += meta.usage?.costUsd ?? 0;
  }
  return stats;
}

/** Caminho relativo à pasta atual quando o arquivo está dentro dela; senão, absoluto. */
function displayPath(file: string, cwd: string): string {
  const path = relative(cwd, file);
  return path === "" || path.startsWith("..") ? file : path;
}

export function summary(match: Match, files: readonly string[], cwd: string): string {
  const stats = matchStats(match);
  const sizes = files.map((file) => {
    const kb = (readFileSync(file).length / 1024).toFixed(1);
    return `  ${displayPath(file, cwd)} (${kb} KB)`;
  });
  return [
    `Partida ${match.id} (semente "${match.seed}", ${match.participants.length} participantes)`,
    `  Eventos: ${stats.events} · Turnos: ${stats.turns} · Rodadas pontuadas: ${stats.rounds}`,
    `  Respostas: ${stats.answers} · Tentativas: ${stats.attempts} · Com nova tentativa: ${stats.retried} · Falas de emergência: ${stats.fallbacks}`,
    `  Tokens: ${stats.inputTokens} de entrada, ${stats.outputTokens} de saída · Custo total: US$ ${stats.costUsd.toFixed(4)}`,
    "Arquivos:",
    ...sizes,
  ].join("\n");
}

export const REVIEW_REMINDER = [
  "Revise o cassete antes de commitar:",
  "  - nenhuma chave, cabeçalho ou token (o teste de segredos roda no CI, mas leia mesmo assim);",
  "  - as falas seguem as regras de conteúdo: fatos públicos com fonte, sem vida privada, ódio ou conteúdo sexual;",
  "  - o tamanho é razoável para o repositório;",
  "  - `pnpm cassettes:record --replay` reproduz a partida byte a byte.",
].join("\n");

// ---------------------------------------------------------------------------------------------
// CLI

export type MainIo = {
  env: Readonly<Record<string, string | undefined>>;
  stdout: (text: string) => void;
  stderr: (text: string) => void;
  cwd?: string;
};

const USAGE = `Uso: pnpm cassettes:record [opções]

  --name <nome>         cassete fixtures/cassettes/<nome>.json e partida
                        fixtures/matches/llm-<nome>.json (padrão: ${DEFAULT_NAME};
                        no --dry-run: ${DEFAULT_DRY_RUN_NAME})
  --seed <semente>      semente da partida (padrão: ${DEFAULT_SEED})
  --participants <n>    os n primeiros participantes da Clássica 8 Lite (padrão: 8)
  --fixtures <pasta>    pasta das fixtures (padrão: fixtures/ na raiz do repositório)
  --dry-run             grava com um provedor falso, sem chave e sem rede
  --replay              reproduz o cassete gravado e compara com a partida gravada
  --help                mostra esta ajuda

A gravação de verdade lê a chave da variável de ambiente ${API_KEY_ENV}.`;

export async function main(argv: readonly string[], io: MainIo): Promise<number> {
  const cwd = io.cwd ?? process.cwd();
  let values: {
    name?: string;
    seed?: string;
    participants?: string;
    fixtures?: string;
    "dry-run"?: boolean;
    replay?: boolean;
    help?: boolean;
  };
  try {
    ({ values } = parseArgs({
      args: [...argv],
      options: {
        name: { type: "string" },
        seed: { type: "string" },
        participants: { type: "string" },
        fixtures: { type: "string" },
        "dry-run": { type: "boolean" },
        replay: { type: "boolean" },
        help: { type: "boolean" },
      },
      strict: true,
      allowPositionals: false,
    }));
  } catch (error) {
    io.stderr(`${(error as Error).message}\n\n${USAGE}\n`);
    return 2;
  }
  if (values.help === true) {
    io.stdout(`${USAGE}\n`);
    return 0;
  }
  const dryRun = values["dry-run"] === true;
  const fixturesDir = resolve(cwd, values.fixtures ?? DEFAULT_FIXTURES_DIR);
  const name = values.name ?? (dryRun ? DEFAULT_DRY_RUN_NAME : DEFAULT_NAME);
  if (!/^[a-z0-9][a-z0-9-]*$/.test(name)) {
    io.stderr("--name deve usar letras minúsculas, números e hífens.\n");
    return 2;
  }

  try {
    if (values.replay === true) {
      if (dryRun || values.seed !== undefined || values.participants !== undefined) {
        io.stderr(
          "--replay usa a semente e os participantes da partida gravada; tire as outras opções.\n",
        );
        return 2;
      }
      const result = await replayMatch({ name, fixturesDir });
      if (!result.identical) {
        const replayedLines = result.replayed.split("\n");
        const storedLines = result.stored.split("\n");
        const line = replayedLines.findIndex((text, index) => text !== storedLines[index]);
        io.stderr(
          `A reprodução difere da partida gravada em ${displayPath(result.files[1] as string, cwd)}` +
            ` (primeira diferença na linha ${line + 1}).\n`,
        );
        return 1;
      }
      io.stdout(
        `Reprodução idêntica à partida gravada.\n${summary(result.match, result.files, cwd)}\n`,
      );
      return 0;
    }

    const participants = Number(values.participants ?? "8");
    const seed = values.seed ?? DEFAULT_SEED;
    let provider: LlmProvider;
    if (dryRun) {
      const models = loadParticipants(participants, FAKE_PROVIDER_ID).map((entry) => entry.model);
      provider = createFakeProvider(models);
    } else {
      const apiKey = io.env[API_KEY_ENV];
      if (apiKey === undefined || apiKey.trim() === "") {
        io.stderr(
          `Defina a variável de ambiente ${API_KEY_ENV} para gravar uma partida de verdade ` +
            "(ou use --dry-run para testar o script sem chave).\n",
        );
        return 1;
      }
      // Importação tardia: o --dry-run, o --replay e os testes não carregam o SDK.
      const { createZenProvider } = await import("../packages/providers/src/zen.ts");
      provider = createZenProvider({ apiKey });
    }
    io.stdout(
      `Gravando ${dryRun ? "com o provedor falso (--dry-run)" : "com o OpenCode Zen"}: ` +
        `${participants} participantes, semente "${seed}"...\n`,
    );
    const result = await recordMatch({
      name,
      seed,
      participants,
      fixturesDir,
      provider,
      realSleep: !dryRun,
    });
    io.stdout(`${summary(result.match, result.files, cwd)}\n\n${REVIEW_REMINDER}\n`);
    return 0;
  } catch (error) {
    // Mensagens dos adaptadores já vêm sem a chave (M3-02); nada de cabeçalhos aqui.
    io.stderr(`Falhou: ${error instanceof Error ? error.message : String(error)}\n`);
    if (values.replay !== true) {
      io.stderr("O cassete pode ter ficado incompleto; grave de novo antes de usar.\n");
    }
    return 1;
  }
}

if (import.meta.main) {
  process.exitCode = await main(process.argv.slice(2), {
    env: process.env,
    stdout: (text) => process.stdout.write(text),
    stderr: (text) => process.stderr.write(text),
  });
}
