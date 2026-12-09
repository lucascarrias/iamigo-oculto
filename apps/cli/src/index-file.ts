import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { type MatchIndex, type MatchIndexEntry, parseMatch, parseMatchIndex } from "@iamigo/engine";
import { writeFileAtomic } from "./write.ts";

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
  return {
    id: match.id,
    createdAt: match.createdAt,
    participants: match.participants.map(({ id, name, color }) =>
      color === undefined ? { id, name } : { id, name, color },
    ),
  };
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
      warnings.push(`Arquivo ignorado no índice: ${file} (${reason(error)}).`);
    }
  }
  matches.sort((a, b) => b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id));
  return { index: parseMatchIndex({ version: 1, matches }), warnings };
}

/** Reconstrói e grava `<outDir>/index.json` de forma atômica (cria a pasta se preciso). */
export function writeIndex(outDir: string): BuiltIndex & { file: string } {
  const built = buildIndex(outDir);
  const file = join(outDir, INDEX_FILE);
  writeFileAtomic(file, `${JSON.stringify(built.index, null, 2)}\n`);
  return { ...built, file };
}
