import type { CSSProperties } from "react";
import type { SceneSeat } from "../scene/scene.ts";
import type { Point } from "./geometry.ts";
import { mascotUrl } from "./mascots.ts";

// Cor neutra (token --track) quando o participante não tem cor.
const FALLBACK_COLOR = "var(--track)";

const STATE_LABEL: Record<SceneSeat["state"], string | null> = {
  idle: null,
  presenter: "apresentador",
  target: "amigo oculto revelado",
  thinking: "pensando",
  guessing: "dando palpite",
};

// Nome acessível do assento em pt-BR, ex.: "Claude, apresentador".
export function seatLabel(seat: SceneSeat): string {
  const parts = [seat.name];
  const state = STATE_LABEL[seat.state];
  if (state) parts.push(state);
  if (seat.revealed && seat.state !== "target") parts.push("já revelado");
  return parts.join(", ");
}

export function Avatar({
  seat,
  dossier,
  highlight,
}: {
  seat: SceneSeat;
  dossier: string | null;
  highlight: boolean;
}) {
  const thinking = seat.state === "thinking" || seat.state === "guessing";
  const url = mascotUrl(dossier, thinking);
  const color = seat.color ?? FALLBACK_COLOR;
  const className = `avatar${highlight ? " avatar--target" : ""}`;
  const style: CSSProperties = {
    background: url ? `color-mix(in srgb, ${color} 40%, #fff)` : color,
  };
  return (
    <div
      className={className}
      style={style}
      data-mascot={url ? (thinking ? "thinking" : "happy") : "fallback"}
    >
      {seat.state === "presenter" ? <PartyHat /> : null}
      {url ? (
        <img className="avatar__mascot" src={url} alt="" draggable={false} />
      ) : (
        <span className="avatar__initial" aria-hidden="true">
          {initial(seat.name)}
        </span>
      )}
    </div>
  );
}

function initial(name: string): string {
  return (Array.from(name.trim())[0] ?? "?").toLocaleUpperCase("pt-BR");
}

function PartyHat() {
  return (
    <svg
      className="avatar__hat"
      data-hat="presenter"
      width="24"
      height="26"
      viewBox="0 0 34 36"
      aria-hidden="true"
    >
      <path
        d="M4 32L17 3l13 29z"
        fill="var(--coral)"
        stroke="var(--ink)"
        strokeWidth="2.5"
        strokeLinejoin="round"
      />
      <path d="M9 21h14M7 27h20" stroke="#fff" strokeWidth="2.5" />
      <circle cx="17" cy="4" r="4" fill="#F3CF63" stroke="var(--ink)" strokeWidth="2" />
    </svg>
  );
}

function RevealedMark() {
  return (
    <svg
      data-mark="revealed"
      width="12"
      height="12"
      viewBox="0 0 24 24"
      fill="none"
      stroke="var(--blue)"
      strokeWidth="2.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="3" y="8" width="18" height="13" rx="2" />
      <path d="M2 8h20M12 8v13" />
    </svg>
  );
}

export function Seat({
  seat,
  dossier,
  position,
  scale,
  center,
  highlight,
}: {
  seat: SceneSeat;
  dossier: string | null;
  position: Point;
  scale: number;
  center: boolean;
  highlight: boolean;
}) {
  const style = {
    "--x": `${position.x}px`,
    "--y": `${position.y}px`,
    "--s": String(scale),
  } as CSSProperties;
  return (
    <li
      className={`seat${center ? " seat--center" : ""}`}
      style={style}
      aria-label={seatLabel(seat)}
      data-seat={seat.id}
      data-state={seat.state}
    >
      <Avatar seat={seat} dossier={dossier} highlight={highlight} />
      <div className="seat__name">
        {seat.name}
        {seat.revealed ? <RevealedMark /> : null}
      </div>
    </li>
  );
}
