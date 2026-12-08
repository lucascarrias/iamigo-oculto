import { useEffect } from "react";
import type { Player } from "../hooks/usePlayer.ts";

type ControlsProps = Pick<
  Player,
  "index" | "total" | "playing" | "atStart" | "atEnd" | "next" | "prev" | "toggle"
>;

// Elementos onde as teclas pertencem ao próprio campo (digitação, seleção).
const TEXT_FIELDS = "input, textarea, select, [contenteditable]:not([contenteditable='false'])";
// Elementos que já respondem ao Espaço sozinhos (o navegador "clica" neles).
const SPACE_NATIVE = `${TEXT_FIELDS}, button, a[href], summary, [role='button']`;

function closest(target: EventTarget | null, selector: string): boolean {
  return target instanceof Element && target.closest(selector) !== null;
}

// Barra fixa de controles (slot `controles`): progresso + voltar / play-pausa / avançar.
// Teclado: Espaço alterna a reprodução, ← e → andam um passo.
export function Controls({
  index,
  total,
  playing,
  atStart,
  atEnd,
  next,
  prev,
  toggle,
}: ControlsProps) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
      if (event.key === " " || event.code === "Space") {
        if (closest(event.target, SPACE_NATIVE)) return;
        event.preventDefault(); // sem rolar a página
        toggle();
      } else if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
        if (closest(event.target, TEXT_FIELDS)) return;
        event.preventDefault();
        if (event.key === "ArrowLeft") prev();
        else next();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [next, prev, toggle]);

  const step = total > 0 ? index + 1 : 0;
  const percent = total > 0 ? (step / total) * 100 : 0;
  const stepText = `passo ${step} de ${total}`;

  return (
    <div className="controls">
      <div className="progress-row">
        <div
          className="progress"
          role="progressbar"
          aria-label="Progresso da partida"
          aria-valuemin={total > 0 ? 1 : 0}
          aria-valuemax={total}
          aria-valuenow={step}
          aria-valuetext={stepText}
        >
          <div className="progress-fill" style={{ width: `${percent}%` }} />
        </div>
        <span className="progress-label" aria-hidden="true">
          {stepText}
        </span>
      </div>
      <div className="controls-buttons">
        <button
          type="button"
          className="ctrl ctrl-step"
          aria-label="Voltar"
          onClick={prev}
          disabled={atStart}
        >
          <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true" className="ctrl-arrow">
            <path d="M15 5l-7 7 7 7" />
          </svg>
        </button>
        <button
          type="button"
          className="ctrl ctrl-play"
          aria-label={playing ? "Pausar" : "Reproduzir"}
          onClick={toggle}
          disabled={total === 0}
        >
          {playing ? (
            <svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <rect x="6" y="5" width="4" height="14" rx="1" />
              <rect x="14" y="5" width="4" height="14" rx="1" />
            </svg>
          ) : (
            <svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <path d="M7 4.5v15l12-7.5z" />
            </svg>
          )}
        </button>
        <button
          type="button"
          className="ctrl ctrl-step"
          aria-label="Avançar"
          onClick={next}
          disabled={atEnd}
        >
          <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true" className="ctrl-arrow">
            <path d="M9 5l7 7-7 7" />
          </svg>
        </button>
      </div>
    </div>
  );
}
