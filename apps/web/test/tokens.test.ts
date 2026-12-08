import { existsSync, readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const root = new URL("../", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root), "utf8");

// Tokens de docs/design/README.md (nome -> valor)
const tokens: [string, RegExp][] = [
  ["ink", /#1f2433/i],
  ["muted", /#4a5268/i],
  ["ground", /#eef2fa/i],
  ["surface", /#ffffff/i],
  ["coral", /#c8432f/i],
  ["blue", /#2456c9/i],
  ["orange", /#c2601b/i],
  ["stage-floor", /#f7e2c4/i],
  ["stage-floor-border", /#e6c79c/i],
  ["shadow-chapada", /0 3px 0 rgba\(31,\s*36,\s*51,\s*0\.18\)/],
  ["topo-height", /60px/],
  ["palco-height", /470px/],
];

describe("tokens.css", () => {
  const css = read("src/tokens.css");

  it.each(tokens)("define --%s com o valor do design", (name, value) => {
    const match = new RegExp(`--${name}:\\s*([^;]+);`).exec(css);
    expect(match?.[1]).toMatch(value);
  });

  it("respeita prefers-reduced-motion", () => {
    expect(css).toContain("prefers-reduced-motion");
  });
});

describe("sem hosts externos", () => {
  const external = /https?:\/\/(?!www\.w3\.org)/i;

  it("fontes e scripts não vêm de fora", () => {
    for (const file of ["index.html", "src/tokens.css", "src/main.tsx", "src/App.tsx"]) {
      expect(read(file), file).not.toMatch(external);
    }
  });

  it.runIf(existsSync(new URL("dist/index.html", root)))(
    "build (html e css) não referencia host externo",
    () => {
      expect(read("dist/index.html")).not.toMatch(external);
      for (const file of readdirSync(new URL("dist/assets/", root))) {
        if (file.endsWith(".css")) expect(read(`dist/assets/${file}`), file).not.toMatch(external);
      }
    },
  );
});
