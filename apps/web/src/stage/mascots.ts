// Mascotes dos dossiês (plano M5, Q5): os SVGs de packages/dossiers/mascots entram no build como
// URLs de assets, indexados pelo id do dossiê. Sem mascote, o avatar usa o círculo de reserva.

const files = import.meta.glob<string>("../../../../packages/dossiers/mascots/*.svg", {
  eager: true,
  query: "?url",
  import: "default",
});

export type MascotUrls = { happy: string; thinking: string | null };

function indexMascots(entries: Record<string, string>): Map<string, MascotUrls> {
  const byName = new Map<string, string>();
  for (const [path, url] of Object.entries(entries)) {
    const name = /([^/]+)\.svg$/.exec(path)?.[1];
    if (name) byName.set(name, url);
  }
  const mascots = new Map<string, MascotUrls>();
  for (const [name, url] of byName) {
    if (name.endsWith("-thinking")) continue;
    mascots.set(name, { happy: url, thinking: byName.get(`${name}-thinking`) ?? null });
  }
  return mascots;
}

const MASCOTS = indexMascots(files);

// URL do mascote do dossiê no estado pedido; null quando o dossiê não tem mascote.
// Sem a versão "pensando", usa a feliz.
export function mascotUrl(dossier: string | null | undefined, thinking: boolean): string | null {
  if (!dossier) return null;
  const mascot = MASCOTS.get(dossier);
  if (!mascot) return null;
  return thinking ? (mascot.thinking ?? mascot.happy) : mascot.happy;
}

export function knownMascots(): string[] {
  return [...MASCOTS.keys()].sort();
}
