import { useEffect, useState } from "react";
import { parseHash } from "./route.ts";

function useHashRoute() {
  const [route, setRoute] = useState(() => parseHash(window.location.hash));
  useEffect(() => {
    const onChange = () => setRoute(parseHash(window.location.hash));
    window.addEventListener("hashchange", onChange);
    return () => window.removeEventListener("hashchange", onChange);
  }, []);
  return route;
}

export function App() {
  const route = useHashRoute();

  if (route.kind === "list") {
    return (
      <main className="list-page">
        <h1 className="logo">IAmigo Oculto</h1>
        <p>Lista de partidas (em breve).</p>
      </main>
    );
  }

  return (
    <div className="shell">
      <header className="topo">
        <a className="logo" href="#/">
          IAmigo Oculto
        </a>
        <div className="slot slot-rodada" data-slot="rodada" />
        <div className="slot slot-placar" data-slot="placar" />
      </header>
      <section className="palco" data-slot="palco" aria-label="Palco">
        <p className="placeholder">Partida {route.id} (em breve).</p>
      </section>
      <section className="faixa" data-slot="faixa" aria-label="Narração" />
      <footer className="controles" data-slot="controles" />
    </div>
  );
}
