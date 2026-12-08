import { useEffect, useState } from "react";
import { DESKTOP_QUERY } from "../components/ScoreSheet.tsx";

// Largura de desktop (DESKTOP_QUERY, o mesmo 900 px do @media de tokens.css)?
// Sem `window` ou sem `matchMedia` (renderização no servidor, ambientes antigos): mobile.
function matchesDesktop(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  return window.matchMedia(DESKTOP_QUERY).matches;
}

// Layout atual do player. O valor inicial sai do matchMedia já na primeira renderização (sem
// piscar o layout mobile no desktop) e acompanha as mudanças de largura da janela.
export function useIsDesktop(): boolean {
  const [desktop, setDesktop] = useState(matchesDesktop);
  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const query = window.matchMedia(DESKTOP_QUERY);
    const onChange = () => setDesktop(query.matches);
    // A largura pode ter mudado entre a renderização e o efeito.
    onChange();
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, []);
  return desktop;
}
