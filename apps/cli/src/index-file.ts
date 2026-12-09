import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  type MatchIndex,
  type MatchIndexEntry,
  matchIndexEntrySchema,
  parseMatch,
  parseMatchIndex,
} from "@iamigo/engine";
import { writeFileAtomic } from "./write.ts";

// Obs.: duas execuções de `generate` ao mesmo tempo podem fazer uma entrada sumir do índice até
// a próxima reconstrução; rode `iamigo index` para consertar.
// `matches/index.json` (SPEC §7): reconstruído do zero a partir dos arquivos da pasta, nunca
// acrescentado. Assim é idempotente e acompanha a curadoria manual (apagar ou mover partidas).

export const INDEX_FILE = "index.json";

export type BuiltIndex = {
  index: MatchIndex;
  /** Arquivos ignorados, em português. Nunca é silencioso: quem chama mostra ao usuário. */
  warnings: string[];
};

function reason(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Entrada do índice de uma partida lida do disco, ou o motivo de ela não servir. */
function readEntry(outDir: string, file: string): MatchIndexEntry {
  const match = parseMatch(JSON.parse(readFileSync(join(outDir, file), "utf8")));
  if (file !== `${match.id}.json`) {
    throw new Error(`o nome do arquivo não bate com o id da partida ("${match.id}")`);
  }
  const entry = {
    id: match.id,
    createdAt: match.createdAt,
    participants: match.participants.map(({ id, name, color }) =>
      color === undefined ? { id, name } : { id, name, color },
    ),
  };
  // `parseMatch` aceita cores que o índice não aceita (#RRGGBB): valida a entrada aqui para
  // pular só esta partida, e não derrubar o índice inteiro.
  const checked = matchIndexEntrySchema.safeParse(entry);
  if (!checked.success) {
    throw new Error("participantes com dados fora do formato do índice (cor deve ser #RRGGBB)");
  }
  return entry;
}

/** Lê `<outDir>/*.json` (menos `index.json`) e monta o índice: mais nova primeiro, empate por id. */
export function buildIndex(outDir: string): BuiltIndex {
  let files: string[];
  try {
    files = readdirSync(outDir);
  } catch (error) {
    if ((error as { code?: unknown } | null)?.code === "ENOENT") files = [];
    else throw error;
  }
  const warnings: string[] = [];
  const matches: MatchIndexEntry[] = [];
  for (const file of files.filter((f) => f.endsWith(".json") && f !== INDEX_FILE).sort()) {
    try {
      matches.push(readEntry(outDir, file));
    } catch (error) {
      warnings.push(`Arquivo ignorado no índice: ${JSON.stringify(file)} (${reason(error)}).`);
    }
  }
  // Data como número (precisões diferentes ordenam certo) e id por comparação simples, sem
  // `localeCompare`: os bytes não dependem da máquina.
  matches.sort(
    (a, b) =>
      Date.parse(b.createdAt) - Date.parse(a.createdAt) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
  return { index: parseMatchIndex({ version: 1, matches }), warnings };
}

/** Reconstrói e grava `<outDir>/index.json` de forma atômica (cria a pasta se preciso). */
export function writeIndex(outDir: string): BuiltIndex & { file: string } {
  const built = buildIndex(outDir);
  const file = join(outDir, INDEX_FILE);
  writeFileAtomic(file, `${JSON.stringify(built.index, null, 2)}\n`);
  return { ...built, file };
}
