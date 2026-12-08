// Plugin do Vite que serve `matches/index.json` e `matches/<id>.json` (SPEC §7).
//
// - `vite dev`: usa a pasta `matches/` da raiz do repositório quando ela tem um `index.json`;
//   senão serve `fixtures/matches/`, gerando o índice em memória (mais nova primeiro).
//   Assim o app funciona antes de existir qualquer partida publicada.
// - `vite build`: copia `matches/` da raiz para `dist/matches/`. Sem a pasta, ou sem
//   `index.json`, emite um índice vazio porém válido (`{ version: 1, matches: [] }`).
//   As fixtures nunca entram no build.
//
// Código só de Node: fica fora de `src/`, que roda no navegador.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Plugin } from "vite";

const ID = /^[a-z0-9][a-z0-9-]*$/;
const EMPTY_INDEX = `${JSON.stringify({ version: 1, matches: [] }, null, 2)}\n`;

type RawMatch = {
  id: string;
  createdAt: string;
  participants: { id: string; name: string; color?: string }[];
};

// Índice a partir de uma pasta de partidas completas, da mais nova para a mais antiga.
export function buildDevIndex(dir: string): string {
  const entries = readdirSync(dir)
    .filter((file) => file.endsWith(".json") && file !== "index.json")
    .map((file) => JSON.parse(readFileSync(join(dir, file), "utf8")) as RawMatch)
    .map((match) => ({
      id: match.id,
      createdAt: match.createdAt,
      participants: match.participants.map(({ id, name, color }) =>
        color === undefined ? { id, name } : { id, name, color },
      ),
    }))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id));
  return `${JSON.stringify({ version: 1, matches: entries }, null, 2)}\n`;
}

export function matchesPlugin(repoRoot: string): Plugin {
  const published = join(repoRoot, "matches");
  const fixtures = join(repoRoot, "fixtures", "matches");
  const hasPublished = () => existsSync(join(published, "index.json"));
  let base = "/";

  return {
    name: "iamigo-matches",
    configResolved(config) {
      base = config.base.endsWith("/") ? config.base : `${config.base}/`;
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const path = (req.url ?? "").split("?")[0] ?? "";
        const prefix = `${base}matches/`;
        if (!path.startsWith(prefix)) return next();
        const name = path.slice(prefix.length);
        const send = (body: string) => {
          res.setHeader("Content-Type", "application/json; charset=utf-8");
          res.setHeader("Cache-Control", "no-store");
          res.end(body);
        };
        const notFound = () => {
          res.statusCode = 404;
          res.end("Not found");
        };
        const match = /^([a-z0-9][a-z0-9-]*)\.json$/.exec(name);
        const id = match?.[1];
        if (!id || !ID.test(id)) return notFound();
        const dir = hasPublished() ? published : fixtures;
        if (id === "index") {
          if (dir === published) return send(readFileSync(join(published, "index.json"), "utf8"));
          return existsSync(fixtures) ? send(buildDevIndex(fixtures)) : send(EMPTY_INDEX);
        }
        const file = join(dir, `${id}.json`);
        return existsSync(file) ? send(readFileSync(file, "utf8")) : notFound();
      });
    },
    generateBundle() {
      if (!hasPublished()) {
        this.emitFile({ type: "asset", fileName: "matches/index.json", source: EMPTY_INDEX });
        return;
      }
      for (const file of readdirSync(published)) {
        if (!file.endsWith(".json")) continue;
        this.emitFile({
          type: "asset",
          fileName: `matches/${file}`,
          source: readFileSync(join(published, file)),
        });
      }
    },
  };
}
