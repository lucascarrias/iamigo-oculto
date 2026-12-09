import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { type Match, parseMatch } from "@iamigo/engine";
import { type CliDeps, EXIT_OK, EXIT_USAGE } from "../deps.ts";
import { UsageError } from "../errors.ts";
import { aggregate, GROUP_BYS, type GroupBy } from "../report/aggregate.ts";
import { formatReport } from "../report/format.ts";

// `iamigo report`: custo, tokens, latência e fallback por partida, modelo, participante ou
// período (ROADMAP M4-03). Só lê arquivos: nenhuma chamada de rede nem de modelo.

export const DEFAULT_DIR = "matches";

export const REPORT_USAGE = `Uso: pnpm iamigo report [opções]

Resume custo, tokens, latência e taxa de fallback das partidas gravadas.

  --dir <pasta>   pasta das partidas (padrão: ${DEFAULT_DIR}/, relativa à pasta atual)
  --by <grupo>    ${GROUP_BYS.join(" | ")} (padrão: match)
                  seat = participante que produziu a fala; day/week/month usam a data de
                  criação da partida em UTC (semana ISO, AAAA-Www)
  --json          imprime a agregação como JSON, em vez da tabela
  --help          mostra esta ajuda

Arquivos inválidos são ignorados com um aviso. Código de saída: 0 sucesso (inclusive sem
partidas), 2 erro de uso.`;

type ReportValues = { dir?: string; by?: string; json?: boolean; help?: boolean };

function parseReportArgs(argv: readonly string[]): ReportValues {
  try {
    return parseArgs({
      args: [...argv],
      options: {
        dir: { type: "string" },
        by: { type: "string" },
        json: { type: "boolean" },
        help: { type: "boolean" },
      },
      strict: true,
      allowPositionals: false,
    }).values;
  } catch (error) {
    throw new UsageError(translateParseError(error));
  }
}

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

function isGroupBy(value: string): value is GroupBy {
  return (GROUP_BYS as readonly string[]).includes(value);
}

/** Lê as partidas válidas da pasta; as inválidas viram aviso (nunca fatal). */
function readMatches(dir: string, warn: (text: string) => void): Match[] | undefined {
  const stat = statSync(dir, { throwIfNoEntry: false });
  if (stat === undefined) return undefined;
  if (!stat.isDirectory())
    throw new UsageError(`--dir aponta para um arquivo, não para uma pasta: ${dir}`);
  const matches: Match[] = [];
  const seen = new Map<string, string>();
  const files = readdirSync(dir)
    .filter((name) => name.endsWith(".json") && name !== "index.json")
    .sort();
  for (const name of files) {
    try {
      const match = parseMatch(JSON.parse(readFileSync(join(dir, name), "utf8")));
      const first = seen.get(match.id);
      if (first !== undefined) {
        warn(`Aviso: ${name} ignorado (o id "${match.id}" já foi lido em ${first}).\n`);
        continue;
      }
      seen.set(match.id, name);
      matches.push(match);
    } catch (error) {
      const reason =
        error instanceof SyntaxError
          ? "JSON inválido"
          : error instanceof Error
            ? error.message
            : String(error);
      warn(`Aviso: ${name} ignorado (${reason}).\n`);
    }
  }
  return matches;
}

export async function report(argv: readonly string[], deps: CliDeps): Promise<number> {
  let values: ReportValues;
  let by: GroupBy;
  let dir: string;
  try {
    values = parseReportArgs(argv);
    if (values.help === true) {
      deps.stdout(`${REPORT_USAGE}\n`);
      return EXIT_OK;
    }
    const requested = values.by ?? "match";
    if (!isGroupBy(requested)) {
      throw new UsageError(
        `--by inválido: "${requested}". Use um destes: ${GROUP_BYS.join(", ")}.`,
      );
    }
    by = requested;
    dir = resolve(deps.cwd, values.dir ?? DEFAULT_DIR);
  } catch (error) {
    if (!(error instanceof UsageError)) throw error;
    deps.stderr(`${error.message}\n\nVeja: pnpm iamigo report --help\n`);
    return EXIT_USAGE;
  }

  let found: Match[] | undefined;
  try {
    found = readMatches(dir, deps.stderr);
  } catch (error) {
    if (!(error instanceof UsageError)) throw error;
    deps.stderr(`${error.message}\n`);
    return EXIT_USAGE;
  }

  const matches = found ?? [];
  if (values.json === true) {
    deps.stdout(`${JSON.stringify(aggregate(matches, by), null, 2)}\n`);
    return EXIT_OK;
  }
  if (matches.length === 0) {
    deps.stdout(
      found === undefined
        ? `A pasta ${dir} não existe; nenhuma partida encontrada.\n`
        : `Nenhuma partida encontrada em ${dir}.\n`,
    );
    return EXIT_OK;
  }
  deps.stdout(`${formatReport(aggregate(matches, by))}\n`);
  return EXIT_OK;
}
