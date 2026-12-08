import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync(new URL("../src/stage/stage.css", import.meta.url), "utf8");

describe("stage.css", () => {
  it("anima a troca de lugar pelo transform em ~0,8 s", () => {
    expect(css).toMatch(/\.seat\s*\{[^}]*transition:\s*transform 0\.8s/);
  });

  it("sem transição com prefers-reduced-motion", () => {
    expect(css).toMatch(
      /@media \(prefers-reduced-motion: reduce\)\s*\{\s*\.seat\s*\{\s*transition:\s*none;/,
    );
  });

  it("nome dos assentos com pelo menos 11 px", () => {
    expect(css).toMatch(/\.seat__name\s*\{[^}]*font-size:\s*var\(--font-size-min, 11px\)/);
  });

  it("palco parado (saltos) não tem transição", () => {
    expect(css).toMatch(/\.stage--still \.seat\s*\{\s*transition:\s*none;/);
  });

  it("altura fixa de 470 px, a mesma da geometria", () => {
    expect(css).toMatch(/\.stage\s*\{[^}]*height:\s*470px;/);
  });
});
