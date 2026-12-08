export type Route =
  | { kind: "list" }
  | { kind: "player"; id: string }
  | { kind: "dev-stage"; id: string; beat: number };

// Roteamento por hash: "#/" lista as partidas, "#/p/<id>" abre o player.
// Só em desenvolvimento: "#/dev/stage/<id>/<passo>" abre a galeria do palco.
// Nunca lança: qualquer hash inválido cai na lista.
export function parseHash(hash: string, dev: boolean = import.meta.env.DEV): Route {
  // `import.meta.env.DEV` repetido para o build de produção eliminar este ramo.
  const devStage =
    import.meta.env.DEV && dev ? /^#\/dev\/stage\/([^/?#]+)(?:\/(\d+))?\/?$/.exec(hash) : null;
  if (devStage?.[1]) {
    const id = decode(devStage[1]);
    if (id !== null) return { kind: "dev-stage", id, beat: Number(devStage[2] ?? 0) };
  }
  const match = /^#\/p\/([^/?#]+)/.exec(hash);
  if (match?.[1]) {
    const id = decode(match[1]);
    if (id !== null) return { kind: "player", id };
  }
  return { kind: "list" };
}

function decode(segment: string): string | null {
  try {
    return decodeURIComponent(segment);
  } catch {
    return null;
  }
}

// Título do documento por rota. O player (e a galeria do palco, só em desenvolvimento) leva o id
// da partida. Sem citar "dev-stage" aqui: o nome não pode chegar ao bundle de produção.
export function documentTitle(route: Route): string {
  if (route.kind === "list") return "Partidas · IAmigo Oculto";
  return `${route.id} · IAmigo Oculto`;
}
