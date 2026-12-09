import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { type Match, matchIdSchema } from "@iamigo/engine";

// Escrita das partidas em disco (SPEC §7: um arquivo `<id>.json` por partida, escrita atômica).
// O M4-02 constrói o índice em cima deste módulo.

/** Mesmo formato das partidas publicadas: 2 espaços e quebra de linha final. */
export function serializeMatch(match: Match): string {
  return `${JSON.stringify(match, null, 2)}\n`;
}

/** Id de partida válido (SPEC §7): `^[a-z0-9][a-z0-9-]*$` e nunca `index`. */
export function isValidMatchId(id: string): boolean {
  return matchIdSchema.safeParse(id).success;
}

/** Caminho do arquivo da partida. Só chame com um id válido: ele não pode sair de `outDir`. */
export function matchFilePath(outDir: string, id: string): string {
  if (!isValidMatchId(id)) throw new Error(`Id de partida inválido: ${id}`);
  return join(outDir, `${id}.json`);
}

const pad = (value: number): string => String(value).padStart(2, "0");

/** Id padrão: `<seleção>-<AAAAMMDD>-<HHmm>`, em UTC. */
export function defaultMatchId(selectionId: string, date: Date): string {
  const day = `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}`;
  return `${selectionId}-${day}-${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}`;
}

/** `base` se `<outDir>/<base>.json` está livre; senão `base-2`, `base-3`... */
export function nextFreeMatchId(outDir: string, base: string): string {
  if (!existsSync(matchFilePath(outDir, base))) return base;
  for (let n = 2; ; n += 1) {
    const id = `${base}-${n}`;
    if (!existsSync(matchFilePath(outDir, id))) return id;
  }
}

/**
 * Escrita atômica: arquivo temporário na mesma pasta e `rename` por cima do destino. Cria a
 * pasta se preciso; em caso de erro, o temporário é apagado.
 */
export function writeFileAtomic(file: string, content: string): void {
  mkdirSync(dirname(file), { recursive: true });
  const temporary = `${file}.${randomBytes(6).toString("hex")}.tmp`;
  try {
    writeFileSync(temporary, content, { encoding: "utf8", flag: "wx" });
    renameSync(temporary, file);
  } catch (error) {
    rmSync(temporary, { force: true });
    throw error;
  }
}
