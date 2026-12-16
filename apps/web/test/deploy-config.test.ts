import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import config from "../cloudflare.config.ts";

const root = new URL("../", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root), "utf8");

// Regras do `_headers`: padrão de URL -> cabeçalhos (formato do Cloudflare).
function parseHeaders(text: string): Map<string, string[]> {
  const rules = new Map<string, string[]>();
  let current: string[] | undefined;
  for (const line of text.split("\n")) {
    if (line.trim() === "" || line.trimStart().startsWith("#")) continue;
    if (/^\s/.test(line)) current?.push(line.trim());
    else {
      current = [];
      rules.set(line.trim(), current);
    }
  }
  return rules;
}

describe("deploy no Cloudflare", () => {
  it("publica um Worker só de assets no domínio do projeto", () => {
    expect(config.worker.name).toBe("iamigo-oculto");
    expect(config.worker.domains).toEqual(["iamigo.lucascarrias.com"]);
    expect(config.worker).not.toHaveProperty("entrypoint");
    expect(config.worker.compatibilityDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it("guarda em cache longo só os assets com hash; partidas têm cache curto", () => {
    const rules = parseHeaders(read("public/_headers"));
    expect([...rules.keys()]).toEqual(["/assets/*", "/matches/*"]);
    expect(rules.get("/assets/*")).toEqual(["Cache-Control: public, max-age=31536000, immutable"]);
    const matches = rules.get("/matches/*") ?? [];
    expect(matches).toHaveLength(1);
    const maxAge = Number(/max-age=(\d+)/.exec(matches[0] ?? "")?.[1]);
    expect(maxAge).toBeLessThanOrEqual(300);
    expect(matches[0]).not.toMatch(/immutable/);
  });

  it("o workflow de deploy roda só na main, nunca em pull_request", () => {
    const workflow = readFileSync(new URL("../../.github/workflows/deploy.yml", root), "utf8");
    expect(workflow).not.toMatch(/^\s*pull_request(_target)?:/m);
    expect(workflow).toMatch(/push:\n\s+branches: \[main\]/);
    expect(workflow).toMatch(/if: needs\.secrets\.outputs\.available == 'true'/);
  });
});
