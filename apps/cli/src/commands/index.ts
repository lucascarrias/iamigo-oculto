import { statSync } from "node:fs";
import { relative, resolve } from "node:path";
import { parseArgs } from "node:util";
import { type CliDeps, EXIT_FAILED, EXIT_OK, EXIT_USAGE } from "../deps.ts";
import { writeIndex } from "../index-file.ts";
import { createRedactor } from "../redact.ts";

// `iamigo index`: só reconstrói `<out>/index.json` (útil depois de apagar ou mover partidas).

export const DEFAULT_INDEX_OUT = "matches";

export const INDEX_USAGE = `Uso: pnpm iamigo index [opções]

Reconstrói <out>/index.json a partir das partidas (<id>.json) da pasta.

  --out <pasta>   pasta das partidas (padrão: ${DEFAULT_INDEX_OUT}/, relativa à pasta atual)
  --help          mostra esta ajuda

Arquivos inválidos são ignorados, com um aviso. Códigos de saída: 0 índice gravado,
1 falha ao gravar, 2 erro de uso.`;

function displayPath(file: string, cwd: string): string {
  const path = relative(cwd, file);
  return path === "" || path.startsWith("..") ? file : path;
}

export async function indexCommand(argv: readonly string[], deps: CliDeps): Promise<number> {
  const { redact } = createRedactor(deps.env);
  const out = (text: string): void => deps.stdout(redact(text));
  const err = (text: string): void => deps.stderr(redact(text));

  let values: { out?: string; help?: boolean };
  try {
    ({ values } = parseArgs({
      args: [...argv],
      options: { out: { type: "string" }, help: { type: "boolean" } },
      strict: true,
      allowPositionals: false,
    }));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const quoted = /'([^' ]+)/.exec(message)?.[1] ?? message;
    err(`Opção inválida: ${quoted}\n\nVeja: pnpm iamigo index --help\n`);
    return EXIT_USAGE;
  }
  if (values.help === true) {
    out(`${INDEX_USAGE}\n`);
    return EXIT_OK;
  }
  const outDir = resolve(deps.cwd, values.out ?? DEFAULT_INDEX_OUT);
  const stat = statSync(outDir, { throwIfNoEntry: false });
  if (stat !== undefined && !stat.isDirectory()) {
    err(`--out aponta para um arquivo, não para uma pasta: ${outDir}\n`);
    return EXIT_USAGE;
  }
  try {
    const { index, warnings, file } = writeIndex(outDir);
    for (const warning of warnings) err(`${warning}\n`);
    out(`Índice atualizado: ${displayPath(file, deps.cwd)} (${index.matches.length} partidas)\n`);
    return EXIT_OK;
  } catch (error) {
    err(
      `Não foi possível atualizar o índice: ${error instanceof Error ? error.message : String(error)}\n`,
    );
    return EXIT_FAILED;
  }
}
