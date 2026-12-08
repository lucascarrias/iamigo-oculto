import type { ParticipantId } from "@iamigo/engine";
import { type CSSProperties, useEffect, useRef } from "react";
import { Balloon } from "../components/Balloon.tsx";
import { MiniBalloon } from "../components/MiniBalloon.tsx";
import type { Scene } from "../scene/scene.ts";
import { CENTER_SCALE, centerPositions, seatPositions } from "./geometry.ts";
import { Seat } from "./Seat.tsx";
import "./stage.css";

// O palco só recebe a cena do passo e, de cada participante, o id e o dossiê (para o mascote).
// Nada de eventos da partida: tudo o que aparece vem da `Scene` (SPEC §7).
export type StageParticipant = { id: ParticipantId; dossier: string };
// `animate: false` troca de lugar sem a transição (saltos na reprodução, capturas de tela).
export type StageProps = {
  scene: Scene;
  participants: readonly StageParticipant[];
  animate?: boolean;
};

// Extrai só os campos que o palco usa (o chamador não precisa passar o participante inteiro).
export function stageParticipants(
  participants: readonly { id: ParticipantId; dossier: string }[],
): StageParticipant[] {
  return participants.map(({ id, dossier }) => ({ id, dossier }));
}

// Os balões só aparecem depois que os assentos terminam de andar: se quem está na frente mudou
// em relação ao passo anterior desenhado (e o palco anima), o "pop" espera a transição dos
// assentos (a mesma variável CSS --seat-move). Na primeira montagem, no palco parado e quando
// ninguém se mexeu, sem espera. Os balões ficam no DOM o tempo todo (só invisíveis na espera).
function useBalloonsAfterMove(scene: Scene, animate: boolean): boolean {
  const center = scene.center.join(" ");
  const index = scene.progress.index;
  const last = useRef<{ index: number; center: string; delayed: boolean } | null>(null);
  const previous = last.current;
  // Redesenho do mesmo passo: mantém a decisão (senão o balão apareceria no meio da espera).
  const delayed =
    previous !== null && previous.index === index
      ? previous.delayed
      : animate && previous !== null && previous.center !== center;
  useEffect(() => {
    last.current = { index, center, delayed };
  }, [index, center, delayed]);
  return delayed;
}

export function Stage({ scene, participants, animate = true }: StageProps) {
  const afterMove = useBalloonsAfterMove(scene, animate);
  const home = seatPositions(scene.seats.length);
  const front = centerPositions(scene.center.length);
  const dossierOf = new Map(participants.map((p) => [p.id, p.dossier]));

  return (
    <div className={animate ? "stage" : "stage stage--still"} data-kind={scene.kind}>
      <div className="stage__light" aria-hidden="true" />
      <div className="stage__floor" aria-hidden="true" />
      {scene.seats.map((seat, index) => {
        const point = home[index];
        if (!point || !scene.center.includes(seat.id)) return null;
        const style = { "--x": `${point.x}px`, "--y": `${point.y}px` } as CSSProperties;
        return (
          <div
            key={`empty-${seat.id}`}
            className="seat-empty"
            style={style}
            data-empty-seat={seat.id}
            aria-hidden="true"
          />
        );
      })}
      <ul className="stage__seats" aria-label="Assentos">
        {scene.seats.map((seat, index) => {
          const centerIndex = scene.center.indexOf(seat.id);
          const atCenter = centerIndex >= 0;
          const position = atCenter ? front[centerIndex] : home[index];
          if (!position) return null;
          return (
            <Seat
              key={seat.id}
              seat={seat}
              dossier={dossierOf.get(seat.id) ?? null}
              position={position}
              // Só o apresentador cresce na frente (tela 3); o alvo fica em 1 e é marcado pelo anel azul.
              scale={centerIndex === 0 ? CENTER_SCALE : 1}
              center={atCenter}
              highlight={scene.target !== null && scene.target === seat.id}
            />
          );
        })}
      </ul>
      {/* Camada dos balões: mini-balões sobre os assentos e o balão principal. A chave inclui o
          passo para o "pop" tocar a cada passo. Sem aria-live: quem anuncia é a narração. */}
      <div
        className={afterMove ? "stage__balloons stage__balloons--after-move" : "stage__balloons"}
        data-layer="balloons"
        data-after-move={afterMove ? "true" : undefined}
      >
        {scene.miniBalloons.map((balloon) => (
          <MiniBalloon
            key={`${scene.progress.index}-${balloon.seat}`}
            scene={scene}
            balloon={balloon}
          />
        ))}
        {scene.mainBalloon ? (
          <Balloon key={scene.progress.index} scene={scene} balloon={scene.mainBalloon} />
        ) : null}
      </div>
    </div>
  );
}
