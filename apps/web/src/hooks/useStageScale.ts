import { useSyncExternalStore } from "react";
import { desktopStageScale } from "../stage/stageScale.ts";

function viewport(): { width: number; height: number } {
  // clientWidth não conta a barra de rolagem; innerWidth como reserva.
  const width = document.documentElement.clientWidth || window.innerWidth;
  return { width, height: window.innerHeight };
}

function currentScale(desktop: boolean): number {
  if (!desktop || typeof window === "undefined") return 1;
  const { width, height } = viewport();
  return desktopStageScale(width, height);
}

function subscribe(onChange: () => void): () => void {
  window.addEventListener("resize", onChange);
  return () => window.removeEventListener("resize", onChange);
}

// Escala atual do palco desktop (1 fora do desktop), acompanhando o tamanho da janela. Calculada
// na própria renderização: quando `desktop` vira true, a primeira pintura do palco desktop já
// sai na escala certa (sem um quadro no tamanho errado).
export function useStageScale(desktop: boolean): number {
  return useSyncExternalStore(
    subscribe,
    () => currentScale(desktop),
    () => 1,
  );
}
