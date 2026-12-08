import type { Match } from "@iamigo/engine";
import { type ReactNode, useCallback, useMemo } from "react";
import { type FetchLike, loadMatch } from "../data/load.ts";
import { usePlayer } from "../hooks/usePlayer.ts";
import { buildBeats } from "../scene/beats.ts";
import { type Scene, sceneAt } from "../scene/scene.ts";
import { Stage, stageParticipants } from "../stage/Stage.tsx";
import { Controls } from "./Controls.tsx";
import { FaixaCards } from "./FaixaCards.tsx";
import { ErrorState, useLoad } from "./MatchList.tsx";
import { ScoreSheet, ScoreSheetHost } from "./ScoreSheet.tsx";

// Casca do player (slots da M5-01): topo / palco / faixa / controles.
function Shell({
  rodada,
  palco,
  faixa,
  controles,
  placar,
  placarSecao,
}: {
  rodada?: ReactNode;
  palco: ReactNode;
  faixa?: ReactNode;
  controles?: ReactNode;
  placar?: ReactNode;
  placarSecao?: ReactNode;
}) {
  return (
    <div className="shell">
      <header className="topo">
        {/* O aria-label é o nome acessível; o "‹" é só o desenho. */}
        <a className="voltar" href="#/" aria-label="Voltar para a lista">
          ‹
        </a>
        <a className="logo" href="#/">
          IAmigo Oculto
        </a>
        <div className="slot slot-rodada" data-slot="rodada">
          {rodada}
        </div>
        <div className="slot slot-placar" data-slot="placar">
          {placar}
        </div>
      </header>
      <section className="palco" data-slot="palco" aria-label="Palco">
        {palco}
      </section>
      <section className="faixa" data-slot="faixa" aria-label="Narração">
        {faixa}
      </section>
      {placarSecao ? (
        <div className="placar-secao" data-slot="placar-secao">
          {placarSecao}
        </div>
      ) : null}
      <footer className="controles" data-slot="controles">
        {controles}
      </footer>
    </div>
  );
}

// Indicador do topo. O design diz "Rodada 3/8", mas no SPEC (§4.4) "rodada" é a rodada de dica
// (1..3) dentro de um turno; o número que o topo mostra é o turno (um por participante), então
// o rótulo é "Turno N/T". Fora de um turno (abertura, presentes, fim) o indicador some.
export function TurnBadge({ scene }: { scene: Scene }) {
  if (scene.turn === null) return null;
  const total = scene.seats.length;
  return (
    <span className="turno">
      Turno {scene.turn}/{total}
    </span>
  );
}

function MatchPlayer({ match }: { match: Match }) {
  const beats = useMemo(() => buildBeats(match), [match]);
  const player = usePlayer(beats);
  const scene = useMemo(
    () => (beats.length > 0 ? sceneAt(match, player.index) : null),
    [match, beats, player.index],
  );

  if (scene === null)
    return <Shell palco={<p className="placeholder">Esta partida não tem passos.</p>} />;

  return (
    <Shell
      rodada={<TurnBadge scene={scene} />}
      palco={<Stage scene={scene} participants={stageParticipants(match.participants)} />}
      faixa={
        <>
          <p className="narracao" aria-live="polite">
            {scene.narration}
          </p>
          <FaixaCards scene={scene} />
        </>
      }
      controles={<Controls {...player} />}
      placar={<ScoreSheetHost scene={scene} participants={match.participants} />}
      placarSecao={<ScoreSheet scene={scene} participants={match.participants} variant="section" />}
    />
  );
}

export function MatchPage({ id, fetchFn }: { id: string; fetchFn?: FetchLike }) {
  const run = useCallback(() => loadMatch(id, fetchFn), [id, fetchFn]);
  const { result, retry } = useLoad(run);

  if (result?.ok) return <MatchPlayer key={result.value.id} match={result.value} />;

  return (
    <Shell
      palco={
        result === null ? (
          <p className="placeholder" role="status">
            Carregando partida…
          </p>
        ) : (
          <ErrorState
            message={result.error.message}
            onRetry={result.error.retryable ? retry : undefined}
          />
        )
      }
    />
  );
}
