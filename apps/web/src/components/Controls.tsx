import { useEffect, useId } from "react";
import type { Player } from "../hooks/usePlayer.ts";
import { formatSpeed } from "../player/speed.ts";

type ControlsProps = Pick<
  Player,
  | "index"
  | "total"
  | "playing"
  | "atStart"
  | "atEnd"
  | "next"
  | "prev"
  | "toggle"
  | "speed"
  | "cycleSpeed"
>;

// Elementos onde as teclas pertencem ao próprio campo (digitação, seleção).
const TEXT_FIELDS = "input, textarea, select, [contenteditable]:not([contenteditable='false'])";
// Elementos que já respondem ao Espaço sozinhos (o navegador "clica" neles).
const SPACE_NATIVE = `${TEXT_FIELDS}, button, a[href], summary, [role='button']`;

// Com um diálogo modal aberto (o placar), os atalhos não mexem no player atrás dele.
const MODAL_OPEN = "[role='dialog'][aria-modal='true']";

// Texto dos atalhos, ligado ao grupo dos controles por `aria-describedby` (além do
// `aria-keyshortcuts` de cada botão, que nem todo leitor de tela anuncia).
export const SHORTCUTS_HELP =
  "Atalhos de teclado: Espaço reproduz ou pausa; seta para a esquerda volta um passo; seta para a direita avança um passo.";

function closest(target: EventTarget | null, selector: string): boolean {
  return target instanceof Element && target.closest(selector) !== null;
}

// Barra fixa de controles (slot `controles`): progresso + voltar / play-pausa / avançar, e à
// direita a velocidade (pílula que alterna 0,5× → 1× → 1,5× → 2× → 0,5×).
// Teclado: Espaço alterna a reprodução (sem repetir com a tecla segurada), ← e → andam um passo.
export function Controls({
  index,
  total,
  playing,
  atStart,
  atEnd,
  next,
  prev,
  toggle,
  speed,
  cycleSpeed,
}: ControlsProps) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
      if (document.querySelector(MODAL_OPEN)) return;
      if (event.key === " " || event.code === "Space") {
        if (closest(event.target, SPACE_NATIVE)) return;
        event.preventDefault(); // sem rolar a página
        // Espaço segurado: só a primeira descida alterna (senão liga e desliga sem parar).
        if (!event.repeat) toggle();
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
  const helpId = useId();

  return (
    // biome-ignore lint/a11y/useSemanticElements: um <fieldset> é para campos de formulário e traria borda e margens próprias; aqui é um grupo de botões rotulado
    <div
      className="controls"
      role="group"
      aria-label="Controles da reprodução"
      aria-describedby={helpId}
    >
      <p id={helpId} className="sr-only">
        {SHORTCUTS_HELP}
      </p>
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
      <div className="controls-row">
        <div className="controls-buttons">
          <button
            type="button"
            className="ctrl ctrl-step"
            aria-label="Voltar"
            aria-keyshortcuts="ArrowLeft"
            onClick={prev}
            disabled={atStart}
          >
            <svg
              width="20"
              height="20"
              viewBox="0 0 24 24"
              aria-hidden="true"
              className="ctrl-arrow"
            >
              <path d="M15 5l-7 7 7 7" />
            </svg>
          </button>
          <button
            type="button"
            className="ctrl ctrl-play"
            aria-label={playing ? "Pausar" : "Reproduzir"}
            aria-keyshortcuts="Space"
            onClick={toggle}
            disabled={total === 0}
          >
            {playing ? (
              <svg
                width="24"
                height="24"
                viewBox="0 0 24 24"
                fill="currentColor"
                aria-hidden="true"
              >
                <rect x="6" y="5" width="4" height="14" rx="1" />
                <rect x="14" y="5" width="4" height="14" rx="1" />
              </svg>
            ) : (
              <svg
                width="24"
                height="24"
                viewBox="0 0 24 24"
                fill="currentColor"
                aria-hidden="true"
              >
                <path d="M7 4.5v15l12-7.5z" />
              </svg>
            )}
          </button>
          <button
            type="button"
            className="ctrl ctrl-step"
            aria-label="Avançar"
            aria-keyshortcuts="ArrowRight"
            onClick={next}
            disabled={atEnd}
          >
            <svg
              width="20"
              height="20"
              viewBox="0 0 24 24"
              aria-hidden="true"
              className="ctrl-arrow"
            >
              <path d="M9 5l7 7-7 7" />
            </svg>
          </button>
        </div>
        {/* O nome acessível contém o texto visível ("1×"); o title explica a pílula no mouse. */}
        <button
          type="button"
          className="ctrl ctrl-speed"
          aria-label={`Velocidade: ${formatSpeed(speed)}`}
          title="Velocidade da reprodução"
          onClick={cycleSpeed}
        >
          {formatSpeed(speed)}
        </button>
      </div>
    </div>
  );
}
