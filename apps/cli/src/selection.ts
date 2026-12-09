import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { checkSelectionAgainstDossiers, type Dossier, type Selection } from "@iamigo/dossiers";
import {
  DossierLoadError,
  loadDossiers,
  loadSelection,
  SELECTIONS_DIR,
} from "@iamigo/dossiers/node";
import { MAX_PARTICIPANTS, MIN_PARTICIPANTS, type Participant } from "@iamigo/engine";
import type { PlayerProfile } from "@iamigo/players";
import { UsageError } from "./errors.ts";

// Seleção (SPEC §10) → participantes com o dossiê como perfil. Mesma montagem do
// `scripts/record-cassette.ts`, sem depender do script (plano M4, Q2).

/** Pasta dos dossiês do repositório: `packages/dossiers`. */
export const DEFAULT_DOSSIERS_DIR = fileURLToPath(
  new URL("../../../packages/dossiers", import.meta.url),
);
export const DEFAULT_SELECTION = "classica-8";
/** Único provedor do M4 (SPEC §12). */
export const SUPPORTED_PROVIDER = "opencode-zen";

const SELECTION_ID = /^[a-z0-9][a-z0-9-]*$/;

export type ProfiledParticipant = Participant & { profile: PlayerProfile };

export type LoadedSelection = {
  selection: Selection;
  participants: ProfiledParticipant[];
};

/** Ids das seleções disponíveis (`<dossiers>/selections/*.yaml`), em ordem alfabética. */
export function listSelections(dossiersDir: string): string[] {
  const dir = join(dossiersDir, SELECTIONS_DIR);
  if (statSync(dir, { throwIfNoEntry: false })?.isDirectory() !== true) return [];
  return readdirSync(dir)
    .filter((name) => name.endsWith(".yaml"))
    .map((name) => name.slice(0, -".yaml".length))
    .filter((id) => SELECTION_ID.test(id))
    .sort();
}

function describeLoadError(error: unknown, label: string): never {
  if (error instanceof DossierLoadError) {
    throw new UsageError(`${label} inválido(s):\n${error.message}`);
  }
  throw error;
}

/**
 * Carrega a seleção `selectionId` e devolve os `count` primeiros participantes (todos, se
 * `count` for omitido). Erros de uso e de conteúdo viram `UsageError`.
 */
export function loadSelectionParticipants(
  dossiersDir: string,
  selectionId: string,
  count?: number,
): LoadedSelection {
  // O id é validado antes de virar caminho: nada de `..` nem barras.
  const available = listSelections(dossiersDir);
  if (!SELECTION_ID.test(selectionId) || !available.includes(selectionId)) {
    const list = available.length > 0 ? available.join(", ") : "nenhuma";
    throw new UsageError(`Seleção desconhecida: "${selectionId}". Disponíveis: ${list}.`);
  }
  let selection: Selection;
  let dossiers: Dossier[];
  try {
    selection = loadSelection(join(dossiersDir, SELECTIONS_DIR, `${selectionId}.yaml`));
  } catch (error) {
    describeLoadError(error, `Seleção ${selectionId}`);
  }
  try {
    dossiers = loadDossiers(dossiersDir);
  } catch (error) {
    describeLoadError(error, "Dossiê(s)");
  }
  const problems = checkSelectionAgainstDossiers(selection, dossiers);
  if (problems.length > 0) {
    const lines = problems.map((problem) => `  ${problem.path}: ${problem.message}`);
    throw new UsageError(`Seleção ${selectionId} inválida:\n${lines.join("\n")}`);
  }
  const unsupported = selection.participants.filter((p) => p.provider !== SUPPORTED_PROVIDER);
  if (unsupported.length > 0) {
    throw new UsageError(
      `Seleção ${selectionId}: só o provedor ${SUPPORTED_PROVIDER} é suportado ` +
        `(recebido: ${[...new Set(unsupported.map((p) => p.provider))].join(", ")}).`,
    );
  }

  const max = Math.min(selection.participants.length, MAX_PARTICIPANTS);
  const n = count ?? max;
  if (!Number.isInteger(n) || n < MIN_PARTICIPANTS || n > max) {
    throw new UsageError(
      `--participants deve ser um inteiro de ${MIN_PARTICIPANTS} a ${max} (recebido: ${count}).`,
    );
  }
  const byId = new Map(dossiers.map((dossier) => [dossier.id, dossier]));
  const participants = selection.participants.slice(0, n).map((entry) => {
    // `checkSelectionAgainstDossiers` garante que o dossiê existe.
    const dossier = byId.get(entry.dossier) as Dossier;
    return {
      id: entry.id,
      name: dossier.name,
      dossier: dossier.id,
      model: entry.model,
      provider: entry.provider,
      color: dossier.color,
      profile: dossier,
    };
  });
  return { selection, participants };
}
