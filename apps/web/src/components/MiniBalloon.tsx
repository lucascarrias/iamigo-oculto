import type { CSSProperties } from "react";
import type { MiniBalloon as MiniBalloonData, Scene } from "../scene/scene.ts";
import { balloonLayout, miniBalloonBox, miniBalloonWidth, placementOf } from "../stage/balloons.ts";
import { MOBILE_LAYOUT, type StageLayout } from "../stage/geometry.ts";

// Mini-balão sobre um assento: uma palavra ou número (o palpite, "+3", "…").
//
// Cor de acerto (azul) ou erro (laranja) só quando o assento está em `scene.guessResults`, que a
// cena só preenche da revelação em diante (SPEC 4.4): o componente nunca calcula acerto sozinho.
// A cor vem com um ícone (✓ ou ✗) com nome acessível, para não depender só da cor.

export type GuessResult = Scene["guessResults"][number]["result"];

export function resultOf(scene: Scene, seat: string): GuessResult | null {
  return scene.guessResults.find((entry) => entry.seat === seat)?.result ?? null;
}

function ResultIcon({ result }: { result: GuessResult }) {
  return (
    <svg
      className="mini-balloon__icon"
      width="11"
      height="11"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="3.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      role="img"
      aria-label={result === "hit" ? "acertou" : "errou"}
    >
      <path d={result === "hit" ? "M4 12l5 5L20 6" : "M6 6l12 12M18 6L6 18"} />
    </svg>
  );
}

function ThinkingDots() {
  // Escondido de leitores de tela: o rótulo do assento já diz "pensando".
  return (
    <span className="mini-balloon__dots" aria-hidden="true">
      <span />
      <span />
      <span />
    </span>
  );
}

export function MiniBalloon({
  scene,
  balloon,
  layout = MOBILE_LAYOUT,
}: {
  scene: Scene;
  balloon: MiniBalloonData;
  layout?: StageLayout;
}) {
  const placement = placementOf(scene, balloon.seat, layout);
  if (!placement) return null;
  // Os outros participantes no palco: o mini-balão desktop desvia dos crachás vizinhos.
  const others = scene.seats.flatMap((seat) => {
    if (seat.id === balloon.seat) return [];
    const other = placementOf(scene, seat.id, layout);
    return other ? [other] : [];
  });
  const box = miniBalloonBox(placement, layout, others);
  const result = resultOf(scene, balloon.seat);

  const style: Record<string, string> = { bottom: `${box.bottom}px` };
  if (box.align === "center") style.left = `${box.anchor}px`;
  if (box.align === "start") {
    style.left = `${box.edge}px`;
    style["--tail"] = `${box.tail}px`;
  }
  if (box.align === "end") {
    style.right = `${layout.width - box.edge}px`;
    style["--tail"] = `${box.tail}px`;
  }
  // Desktop com 11-12 assentos: o mini-balão encolhe com o assento (balloons.ts).
  const width = miniBalloonWidth(placement, layout);
  if (width !== balloonLayout(layout).miniMaxWidth) style.maxWidth = `${width}px`;

  const className = [
    "mini-balloon",
    `mini-balloon--${box.align}`,
    result ? `mini-balloon--${result}` : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div
      className={className}
      style={style as CSSProperties}
      data-mini={balloon.kind}
      data-seat-balloon={balloon.seat}
      data-result={result ?? undefined}
      aria-hidden={balloon.kind === "thinking" ? true : undefined}
    >
      {result ? <ResultIcon result={result} /> : null}
      {balloon.kind === "thinking" ? (
        <ThinkingDots />
      ) : (
        <span className="mini-balloon__text">{balloon.text}</span>
      )}
    </div>
  );
}
