import { lazy, Suspense, useEffect, useState } from "react";
import { MatchList } from "./components/MatchList.tsx";
import { MatchPage } from "./components/MatchPage.tsx";
import { SkipLink } from "./components/SkipLink.tsx";
import { documentTitle, parseHash } from "./route.ts";

// Galeria do palco: só em desenvolvimento. Em produção `import.meta.env.DEV` é `false` e o
// import dinâmico some do bundle.
const StageGallery = import.meta.env.DEV ? lazy(() => import("./dev/StageGallery.tsx")) : null;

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
  useEffect(() => {
    document.title = documentTitle(route);
  }, [route]);
  // Em produção `StageGallery` é null, parseHash nunca gera "dev-stage" e este ramo some do bundle.
  if (StageGallery && route.kind === "dev-stage")
    return (
      <Suspense fallback={null}>
        <StageGallery key={route.id} id={route.id} beat={route.beat} />
      </Suspense>
    );
  return (
    <>
      <SkipLink />
      {route.kind === "list" ? <MatchList /> : <MatchPage key={route.id} id={route.id} />}
    </>
  );
}
