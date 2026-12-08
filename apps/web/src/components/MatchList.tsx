import type { MatchIndex } from "@iamigo/engine";
import { useCallback, useEffect, useState } from "react";
import { type FetchLike, type LoadResult, loadIndex } from "../data/load.ts";

export function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString("pt-BR", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

// Estado de uma carga assíncrona com nova tentativa; `null` = carregando.
export function useLoad<T>(run: () => Promise<LoadResult<T>>) {
  const [result, setResult] = useState<LoadResult<T> | null>(null);
  const [attempt, setAttempt] = useState(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `attempt` força a recarga
  useEffect(() => {
    let cancelled = false;
    setResult(null);
    run().then((next) => {
      if (!cancelled) setResult(next);
    });
    return () => {
      cancelled = true;
    };
  }, [run, attempt]);
  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  return { result, retry };
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="estado" role="alert">
      <p>{message}</p>
      {onRetry ? (
        <button type="button" className="btn" onClick={onRetry}>
          Tentar de novo
        </button>
      ) : null}
    </div>
  );
}

export function MatchList({ fetchFn }: { fetchFn?: FetchLike }) {
  const run = useCallback(() => loadIndex(fetchFn), [fetchFn]);
  const { result, retry } = useLoad<MatchIndex>(run);

  return (
    <main className="list-page">
      <h1 className="logo">IAmigo Oculto</h1>
      {result === null ? (
        <p className="estado" role="status">
          Carregando partidas…
        </p>
      ) : !result.ok ? (
        <ErrorState message={result.error.message} onRetry={retry} />
      ) : result.value.matches.length === 0 ? (
        <p className="estado">Nenhuma partida publicada ainda.</p>
      ) : (
        <ul className="partidas">
          {result.value.matches.map((match) => (
            <li key={match.id}>
              <a className="partida" href={`#/p/${match.id}`}>
                <time dateTime={match.createdAt}>{formatDate(match.createdAt)}</time>
                <span className="chips">
                  {match.participants.map((p) => (
                    <span
                      key={p.id}
                      className="chip"
                      style={p.color ? { backgroundColor: p.color } : undefined}
                    >
                      {p.name}
                    </span>
                  ))}
                </span>
              </a>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
