import type { CSSProperties } from "react";
import type { MainBalloon, Scene } from "../scene/scene.ts";
import { balloonFit, mainBalloonBox, placementOf } from "../stage/balloons.ts";
import { MOBILE_LAYOUT, type StageLayout } from "../stage/geometry.ts";

// Balão principal do palco: crachá de quem fala, rótulo do tipo, a fala e, às vezes, uma linha
// de baixo (a frase do presente ou o que vem depois do resultado). Tudo vem da `Scene`.
//
// Acessibilidade: o texto do balão é texto comum no DOM, sem `aria-live` (quem anuncia o passo é
// a narração da faixa; o balão não é anunciado duas vezes) e sem `role`.

const FALLBACK_COLOR = "var(--track)";

// Rótulo do balão em pt-BR, conforme o tipo e o passo da cena (telas mobile 1 a 5).
export function balloonLabel(scene: Scene, balloon: MainBalloon): string | null {
  switch (balloon.kind) {
    case "hint":
      return scene.round !== null ? `Dica ${scene.round} de 3` : "Dica";
    case "gift":
      return "O presente";
    case "thanks":
      return "agradece";
    case "announce":
      if (scene.kind === "guess" && scene.round !== null) return `Resultado da dica ${scene.round}`;
      if (scene.kind === "reveal") return "Revelação";
      return null;
  }
}

function GiftIcon() {
  return (
    <svg
      width="13"
      height="13"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="3" y="8" width="18" height="13" rx="2" />
      <path d="M2 8h20M12 8v13M12 8c-2-5-7-4-6-1 1 1 4 1 6 1zM12 8c2-5 7-4 6-1-1 1-4 1-6 1z" />
    </svg>
  );
}

export function Balloon({
  scene,
  balloon,
  layout = MOBILE_LAYOUT,
}: {
  scene: Scene;
  balloon: MainBalloon;
  layout?: StageLayout;
}) {
  const speaker = scene.seats.find((seat) => seat.id === balloon.speaker);
  const placement = placementOf(scene, balloon.speaker, layout);
  if (!speaker || !placement) return null;

  const { fit, fontSize, width } = balloonFit(balloon, layout);
  const box = mainBalloonBox(placement.point, width, layout);
  const label = balloonLabel(scene, balloon);
  const style = {
    left: `${box.left}px`,
    width: `${box.width}px`,
    bottom: `${box.bottom}px`,
    "--tail": `${box.tail}px`,
    "--balloon-font": `${fontSize}px`,
  } as CSSProperties;

  return (
    <div
      className={`balloon balloon--${balloon.kind}`}
      style={style}
      data-balloon={balloon.kind}
      data-speaker={balloon.speaker}
      data-fit={fit}
    >
      <div className="balloon__head">
        <span
          className="balloon__speaker"
          style={{ background: speaker.color ?? FALLBACK_COLOR }}
          data-part="speaker"
        >
          {speaker.name}
        </span>
        {balloon.kind === "gift" ? <GiftIcon /> : null}
        {label !== null ? (
          <span className="balloon__label" data-part="label">
            {label}
          </span>
        ) : null}
      </div>
      <div className="balloon__body">
        <p className="balloon__text" data-part="text">
          {balloon.text}
        </p>
        {balloon.line !== null ? (
          <p className="balloon__line" data-part="line">
            {balloon.line}
          </p>
        ) : null}
      </div>
      <span className="balloon__tail" aria-hidden="true" />
    </div>
  );
}
