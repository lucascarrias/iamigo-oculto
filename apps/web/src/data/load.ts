import {
  type Match,
  type MatchIndex,
  matchIdSchema,
  parseMatch,
  parseMatchIndex,
} from "@iamigo/engine";

export type LoadErrorKind = "network" | "http" | "parse" | "schema";
export type LoadError = { kind: LoadErrorKind; message: string; retryable: boolean };
export type LoadResult<T> = { ok: true; value: T } | { ok: false; error: LoadError };
export type FetchLike = (input: string) => Promise<Response>;

const fail = (
  kind: LoadErrorKind,
  message: string,
  retryable = true,
): { ok: false; error: LoadError } => ({
  ok: false,
  error: { kind, message, retryable },
});

// Busca e valida um JSON. Nunca lança: todo problema vira um erro tipado em pt-BR.
async function load<T>(
  url: string,
  parse: (input: unknown) => T,
  what: string,
  fetchFn: FetchLike,
): Promise<LoadResult<T>> {
  let response: Response;
  try {
    response = await fetchFn(url);
  } catch {
    return fail("network", `Não foi possível carregar ${what}. Verifique sua conexão.`);
  }
  if (!response.ok) {
    return fail(
      "http",
      response.status === 404
        ? `Não encontramos ${what}.`
        : `O servidor respondeu com erro ${response.status} ao carregar ${what}.`,
    );
  }
  let json: unknown;
  try {
    json = await response.json();
  } catch {
    return fail("parse", `O arquivo de ${what} não é um JSON válido.`);
  }
  try {
    return { ok: true, value: parse(json) };
  } catch {
    return fail("schema", `O arquivo de ${what} está fora do formato esperado.`);
  }
}

const defaultFetch: FetchLike = (input) => fetch(input);

export function loadIndex(fetchFn: FetchLike = defaultFetch): Promise<LoadResult<MatchIndex>> {
  return load(
    `${import.meta.env.BASE_URL}matches/index.json`,
    parseMatchIndex,
    "a lista de partidas",
    fetchFn,
  );
}

export async function loadMatch(
  id: string,
  fetchFn: FetchLike = defaultFetch,
): Promise<LoadResult<Match>> {
  // Só ids válidos do Match entram na URL: sem "/", "..", "?" nem "#", e nunca "index".
  if (!matchIdSchema.safeParse(id).success)
    return fail("schema", "Identificador de partida inválido.", false);
  return load(`${import.meta.env.BASE_URL}matches/${id}.json`, parseMatch, "a partida", fetchFn);
}
