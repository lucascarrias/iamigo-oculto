import { relative } from "node:path";

// Pequenos helpers compartilhados pelos comandos.

/** Mensagens do `parseArgs` (em inglês) em português. */
export function translateParseError(error: unknown): string {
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
export function displayPath(file: string, cwd: string): string {
  const path = relative(cwd, file);
  return path === "" || path.startsWith("..") ? file : path;
}
