import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync(new URL("../src/tokens.css", import.meta.url), "utf8");

describe("CSS do placar", () => {
  const block = (selector: string) =>
    new RegExp(`${selector.replace(/[.]/g, "\\.")}\\s*\\{([^}]*)\\}`).exec(css)?.[1] ?? "";

  it("painel sobe em 0,3 s e tem no máximo ~600 px", () => {
    expect(css).toMatch(/--sheet-slide:\s*0\.3s;/);
    expect(css).toMatch(/--sheet-max-height:\s*600px;/);
    expect(block(".placar--sheet")).toMatch(/animation:\s*sheet-sobe var\(--sheet-slide\)/);
    expect(block(".placar--sheet")).toMatch(/max-height:\s*min\(var\(--sheet-max-height\)/);
  });

  it("sem animação com prefers-reduced-motion", () => {
    expect(css).toMatch(
      /@media \(prefers-reduced-motion: reduce\)\s*\{\s*\.placar--sheet\s*\{\s*animation:\s*none;/,
    );
  });

  it("alvos de toque >= 44 px", () => {
    expect(block(".placar-botao")).toMatch(/min-height:\s*var\(--touch-min\)/);
    expect(block(".placar__fechar")).toMatch(/width:\s*44px;[\s\S]*height:\s*44px;/);
  });

  it("um único breakpoint de desktop, 900 px, que troca o botão pela seção", () => {
    expect(css).toMatch(/--desktop-min:\s*900px;/);
    const widths = css.match(/@media \([a-z]+-width/g) ?? [];
    expect(widths).toEqual(["@media (min-width"]);
    expect(css).toMatch(
      /@media \(min-width: 900px\)\s*\{\s*\.placar-secao\s*\{\s*display:\s*block;\s*\}\s*\.slot-placar\s*\{\s*display:\s*none;/,
    );
    expect(block(".placar-secao")).toMatch(/display:\s*none/);
  });
});
