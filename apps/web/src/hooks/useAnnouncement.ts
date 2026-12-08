import { useEffect, useRef, useState } from "react";

// Intervalo mínimo entre dois anúncios da narração (ms). Os passos da reprodução automática
// duram de 2,2 s a 4,2 s (timing.ts), então ela nunca é segurada: só a navegação manual rápida
// (setas seguradas, cliques em sequência) cai na espera.
export const ANNOUNCE_GAP_MS = 500;

// Texto da região `aria-live` da narração. Política:
// - mudança depois de um intervalo >= ANNOUNCE_GAP_MS desde a anterior: anuncia na hora (passo
//   manual isolado e cada passo da reprodução automática);
// - mudanças em sequência mais rápida: só o último texto é anunciado, ANNOUNCE_GAP_MS depois da
//   última mudança. Textos intermediários nunca entram na fila do leitor de tela.
// O texto inicial já está na região ao montar (lido na leitura normal, não anunciado).
export function useAnnouncement(text: string, gapMs: number = ANNOUNCE_GAP_MS): string {
  const [announced, setAnnounced] = useState(text);
  const lastChange = useRef<number | null>(null);

  useEffect(() => {
    const now = Date.now();
    const previous = lastChange.current;
    lastChange.current = now;
    // Primeira execução: o texto inicial já está no estado.
    if (previous === null) return;
    if (now - previous >= gapMs) {
      setAnnounced(text);
      return;
    }
    const handle = window.setTimeout(() => setAnnounced(text), gapMs);
    return () => window.clearTimeout(handle);
  }, [text, gapMs]);

  return announced;
}
