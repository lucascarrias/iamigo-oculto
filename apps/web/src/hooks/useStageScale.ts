import { useEffect, useState } from "react";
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

// Escala atual do palco desktop (1 fora do desktop), acompanhando o tamanho da janela.
export function useStageScale(desktop: boolean): number {
  const [scale, setScale] = useState(() => currentScale(desktop));
  useEffect(() => {
    const update = () => setScale(currentScale(desktop));
    update();
    if (!desktop) return;
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, [desktop]);
  return scale;
}
