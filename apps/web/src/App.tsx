import { useEffect, useState } from "react";
import { MatchList } from "./components/MatchList.tsx";
import { MatchPage } from "./components/MatchPage.tsx";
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
  return route.kind === "list" ? <MatchList /> : <MatchPage key={route.id} id={route.id} />;
}
