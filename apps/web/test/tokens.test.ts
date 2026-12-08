import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const root = new URL("../", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root), "utf8");

// Nomes dos tokens de docs/design/README.md
const tokenNames = [
  "ink",
  "muted",
  "ground",
  "surface",
  "coral",
  "blue",
  "orange",
  "stage-floor",
  "stage-floor-border",
  "shadow-chapada",
];

describe("tokens.css", () => {
  const css = read("src/tokens.css");

  it.each(tokenNames)("define --%s", (name) => {
    expect(css).toMatch(new RegExp(`--${name}:`));
  });

  it("usa os valores do design", () => {
    expect(css).toMatch(/--ink:\s*#1f2433/i);
    expect(css).toMatch(/--stage-floor-border:\s*#e6c79c/i);
    expect(css).toMatch(/--shadow-chapada:\s*0 3px 0 rgba\(31,\s*36,\s*51,\s*0\.18\)/);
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
    "build não referencia host externo",
    () => {
      expect(read("dist/index.html")).not.toMatch(external);
    },
  );
});
