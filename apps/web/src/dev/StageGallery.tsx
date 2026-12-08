import { useCallback, useEffect, useRef, useState } from "react";
import { FaixaCards } from "../components/FaixaCards.tsx";
import { useLoad } from "../components/MatchList.tsx";
import { type FetchLike, loadMatch } from "../data/load.ts";
import { buildBeats } from "../scene/beats.ts";
import { sceneAt } from "../scene/scene.ts";
import { DESKTOP_LAYOUT } from "../stage/geometry.ts";
import { Stage, stageParticipants } from "../stage/Stage.tsx";

// Galeria de desenvolvimento do palco (só com import.meta.env.DEV; nunca entra no build).
// "#/dev/stage/<partida>/<passo>": o palco de 390 px no passo pedido, com anterior/próximo e as
// setas do teclado. O botão "Desktop" troca para o palco em semicírculo (1200 x 720, escala 1).
// Serve para conferir o visual por captura de tela.
export default function StageGallery({
  id,
  beat,
  fetchFn,
}: {
  id: string;
  beat: number;
  fetchFn?: FetchLike;
}) {
  const run = useCallback(() => loadMatch(id, fetchFn), [id, fetchFn]);
  const { result } = useLoad(run);
  const [desktop, setDesktop] = useState(false);
  const match = result?.ok ? result.value : null;
  const total = match ? buildBeats(match).length : 0;
  const index = total > 0 ? Math.min(Math.max(beat, 0), total - 1) : 0;

  // Só anima entre passos vizinhos (anterior/próximo). Num salto (hash digitado, recarga) o palco
  // já aparece no lugar final, para a captura de tela não pegar a transição no meio do caminho.
  const previous = useRef(index);
  const animate = Math.abs(index - previous.current) === 1;
  useEffect(() => {
    previous.current = index;
  }, [index]);

  const go = useCallback(
    (next: number) => {
      if (next < 0 || next >= total) return;
      window.location.hash = `#/dev/stage/${encodeURIComponent(id)}/${next}`;
    },
    [id, total],
  );

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "ArrowLeft") go(index - 1);
      if (event.key === "ArrowRight") go(index + 1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [go, index]);

  if (result === null) return <p className="placeholder">Carregando partida…</p>;
  if (!result.ok) return <p role="alert">{result.error.message}</p>;
  if (!match) return null;

  const scene = sceneAt(match, index);
  const stage = (
    <Stage
      scene={scene}
      participants={stageParticipants(match.participants)}
      animate={animate}
      layout={desktop ? "desktop" : "mobile"}
    />
  );
  return (
    <div style={{ width: desktop ? DESKTOP_LAYOUT.width : 390, margin: "0 auto" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, padding: 8 }}>
        <button type="button" onClick={() => go(index - 1)} disabled={index <= 0}>
          Anterior
        </button>
        <span data-testid="dev-beat">
          Passo {index} de {total - 1}: {scene.kind}
          {scene.turn !== null ? ` · turno ${scene.turn}` : ""}
          {scene.round !== null ? ` · rodada ${scene.round}` : ""}
        </span>
        <button type="button" onClick={() => go(index + 1)} disabled={index >= total - 1}>
          Próximo
        </button>
        <button type="button" onClick={() => setDesktop((value) => !value)} aria-pressed={desktop}>
          Desktop
        </button>
      </div>
      {desktop ? (
        // Fora do .palco (cujas regras dependem da largura da janela): palco desktop em escala 1.
        <section
          aria-label="Palco"
          style={{
            position: "relative",
            height: DESKTOP_LAYOUT.height,
            overflow: "hidden",
            background: "var(--surface)",
          }}
        >
          {stage}
        </section>
      ) : (
        <section className="palco" aria-label="Palco">
          {stage}
        </section>
      )}
      {/* Faixa como no player: narração e cartões. */}
      <section className="faixa" aria-label="Narração">
        <p className="narracao">{scene.narration}</p>
        <FaixaCards scene={scene} />
      </section>
    </div>
  );
}
