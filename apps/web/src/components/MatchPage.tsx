import type { Match } from "@iamigo/engine";
import { type CSSProperties, type ReactNode, useCallback, useMemo } from "react";
import { type FetchLike, loadMatch } from "../data/load.ts";
import { useIsDesktop } from "../hooks/useIsDesktop.ts";
import { usePlayer } from "../hooks/usePlayer.ts";
import { useStageScale } from "../hooks/useStageScale.ts";
import { buildBeats } from "../scene/beats.ts";
import { type Scene, sceneAt } from "../scene/scene.ts";
import { Stage, stageParticipants } from "../stage/Stage.tsx";
import { Controls } from "./Controls.tsx";
import { FaixaCards } from "./FaixaCards.tsx";
import { ErrorState, useLoad } from "./MatchList.tsx";
import { Narration } from "./Narration.tsx";
import { ScoreSheet, ScoreSheetHost } from "./ScoreSheet.tsx";
import { MAIN_ID } from "./SkipLink.tsx";

// Casca do player (slots da M5-01): topo / palco / faixa / controles, e no desktop a seção do
// placar. Marcos: topo (`header`), conteúdo (`main`, alvo do "Ir para o conteúdo", com o `h1` da
// rota só para leitores de tela), controles (`footer`) e, no desktop, a região do placar.
// A ordem no DOM é a ordem visual nos dois layouts (e a do Tab): no mobile os controles ficam
// fixos embaixo; no desktop ficam ao lado da narração, com o placar abaixo (tokens.css).
function Shell({
  titulo,
  rodada,
  palco,
  faixa,
  controles,
  placar,
  placarSecao,
  style,
}: {
  titulo: string;
  rodada?: ReactNode;
  palco: ReactNode;
  faixa?: ReactNode;
  controles?: ReactNode;
  placar?: ReactNode;
  placarSecao?: ReactNode;
  style?: CSSProperties;
}) {
  return (
    <div className="shell" style={style}>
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
      <main id={MAIN_ID} tabIndex={-1}>
        <h1 className="sr-only">{titulo}</h1>
        <section className="palco" data-slot="palco" aria-label="Palco">
          {palco}
        </section>
        <section className="faixa" data-slot="faixa" aria-label="Narração">
          {faixa}
        </section>
      </main>
      <footer className="controles" data-slot="controles">
        {controles}
      </footer>
      {placarSecao ? (
        <div className="placar-secao" data-slot="placar-secao">
          {placarSecao}
        </div>
      ) : null}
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

// Título da rota do player (o `h1`, só para leitores de tela).
export function matchHeading(id: string): string {
  return `Partida ${id}`;
}

function MatchPlayer({ match }: { match: Match }) {
  const beats = useMemo(() => buildBeats(match), [match]);
  const player = usePlayer(beats);
  // Desktop (>= 900 px): palco em semicírculo, reduzido para caber na janela, e placar como seção
  // fixa (sem botão nem painel). Mobile: ferradura e botão "Placar" no topo.
  const desktop = useIsDesktop();
  const stageScale = useStageScale(desktop);
  const scene = useMemo(
    () => (beats.length > 0 ? sceneAt(match, player.index) : null),
    [match, beats, player.index],
  );

  if (scene === null)
    return (
      <Shell
        titulo={matchHeading(match.id)}
        palco={<p className="placeholder">Esta partida não tem passos.</p>}
      />
    );

  return (
    <Shell
      titulo={matchHeading(match.id)}
      style={desktop ? ({ "--stage-scale": String(stageScale) } as CSSProperties) : undefined}
      rodada={<TurnBadge scene={scene} />}
      palco={
        <Stage
          scene={scene}
          participants={stageParticipants(match.participants)}
          layout={desktop ? "desktop" : "mobile"}
        />
      }
      faixa={
        <>
          <Narration text={scene.narration} />
          <FaixaCards scene={scene} />
        </>
      }
      controles={<Controls {...player} />}
      placar={
        desktop ? undefined : <ScoreSheetHost scene={scene} participants={match.participants} />
      }
      placarSecao={
        desktop ? (
          <ScoreSheet scene={scene} participants={match.participants} variant="section" />
        ) : undefined
      }
    />
  );
}

export function MatchPage({ id, fetchFn }: { id: string; fetchFn?: FetchLike }) {
  const run = useCallback(() => loadMatch(id, fetchFn), [id, fetchFn]);
  const { result, retry } = useLoad(run);

  if (result?.ok) return <MatchPlayer key={result.value.id} match={result.value} />;

  return (
    <Shell
      titulo={matchHeading(id)}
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
