export type Route = { kind: "list" } | { kind: "player"; id: string };

// Roteamento por hash: "#/" lista as partidas, "#/p/<id>" abre o player.
// Nunca lança: qualquer hash inválido cai na lista.
export function parseHash(hash: string): Route {
  const match = /^#\/p\/([^/?#]+)/.exec(hash);
  if (match?.[1]) {
    try {
      return { kind: "player", id: decodeURIComponent(match[1]) };
    } catch {
      return { kind: "list" };
    }
  }
  return { kind: "list" };
}
