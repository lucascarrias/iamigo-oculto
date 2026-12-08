import { useCallback } from "react";
import { type FetchLike, loadMatch } from "../data/load.ts";
import { ErrorState, useLoad } from "./MatchList.tsx";

// Casca do player (slots da M5-01). O palco real chega nos itens M5-03 em diante.
export function MatchPage({ id, fetchFn }: { id: string; fetchFn?: FetchLike }) {
  const run = useCallback(() => loadMatch(id, fetchFn), [id, fetchFn]);
  const { result, retry } = useLoad(run);

  return (
    <div className="shell">
      <header className="topo">
        <a className="logo" href="#/">
          IAmigo Oculto
        </a>
        <div className="slot slot-rodada" data-slot="rodada" />
        <div className="slot slot-placar" data-slot="placar" />
      </header>
      <section className="palco" data-slot="palco" aria-label="Palco">
        {result === null ? (
          <p className="placeholder" role="status">
            Carregando partida…
          </p>
        ) : !result.ok ? (
          <ErrorState
            message={result.error.message}
            onRetry={result.error.retryable ? retry : undefined}
          />
        ) : (
          <p className="placeholder">
            Partida {result.value.id} carregada: {result.value.events.length} eventos.
          </p>
        )}
        <a className="btn voltar" href="#/">
          Voltar para a lista
        </a>
      </section>
      <section className="faixa" data-slot="faixa" aria-label="Narração" />
      <footer className="controles" data-slot="controles" />
    </div>
  );
}
