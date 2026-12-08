import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { BALLOON_MAX_HEIGHT, MINI_MAX_WIDTH } from "../src/stage/balloons.ts";

const css = readFileSync(new URL("../src/stage/stage.css", import.meta.url), "utf8");

describe("stage.css", () => {
  it("anima a troca de lugar pelo transform em ~0,8 s", () => {
    expect(css).toMatch(/\.stage\s*\{[^}]*--seat-move:\s*0\.8s;/);
    expect(css).toMatch(/\.seat\s*\{[^}]*transition:\s*transform var\(--seat-move\)/);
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

  it("o CSS não corta o texto: teto de altura com rolagem interna, sem line-clamp nem reticências", () => {
    expect(css).toMatch(/\.balloon\s*\{[^}]*max-height:\s*220px;/);
    expect(css).toMatch(/\.balloon__body\s*\{[^}]*overflow-y:\s*auto;/);
    expect(css).not.toMatch(/line-clamp/);
    expect(css).not.toMatch(/\.balloon__text\s*\{[^}]*text-overflow/);
  });

  it("os tetos do CSS são os mesmos da geometria (balloons.ts)", () => {
    expect(css).toMatch(
      new RegExp(`\\.balloon\\s*\\{[^}]*max-height:\\s*${BALLOON_MAX_HEIGHT}px;`),
    );
    expect(css).toMatch(
      new RegExp(`\\.mini-balloon\\s*\\{[^}]*max-width:\\s*${MINI_MAX_WIDTH}px;`),
    );
  });
});

describe("stage.css: balões", () => {
  it("pop curto (~150 ms) em balões e mini-balões", () => {
    expect(css).toMatch(/\.balloon\s*\{[^}]*animation:\s*balloon-pop 150ms/);
    expect(css).toMatch(/\.mini-balloon\s*\{[^}]*animation:\s*balloon-pop 150ms/);
    expect(css).toMatch(/@keyframes balloon-pop\s*\{\s*from\s*\{\s*scale:\s*0\.6;/);
  });

  it("sem pop com prefers-reduced-motion e no palco parado", () => {
    const reduced = css.slice(css.indexOf("@media (prefers-reduced-motion: reduce)"));
    expect(reduced).toMatch(
      /\.balloon,\s*\.mini-balloon,\s*\.stage__balloons--after-move \.balloon,\s*\.stage__balloons--after-move \.mini-balloon\s*\{\s*animation:\s*none;\s*animation-delay:\s*0s;/,
    );
    expect(reduced).toMatch(/\.mini-balloon__dots span\s*\{\s*animation:\s*none;/);
    expect(css).toMatch(
      /\.stage--still \.balloon,\s*\.stage--still \.mini-balloon\s*\{\s*animation:\s*none;/,
    );
  });
});

describe("stage.css: balões esperam os assentos", () => {
  it("a espera do pop é a mesma variável da transição dos assentos", () => {
    const delay = css.match(
      /\.stage__balloons--after-move \.balloon,\s*\.stage__balloons--after-move \.mini-balloon\s*\{\s*animation-delay:\s*([^;]+);/,
    );
    const transition = css.match(/\.seat\s*\{[^}]*transition:\s*transform ([^ ;]+)/);
    expect(delay?.[1]).toBe("var(--seat-move)");
    expect(transition?.[1]).toBe(delay?.[1]);
    // Uma única definição da duração.
    expect(css.match(/--seat-move:/g)).toHaveLength(1);
  });

  it("invisível durante a espera: o pop preenche para trás (fill-mode both, from com opacidade 0)", () => {
    expect(css).toMatch(/\.balloon\s*\{[^}]*animation:\s*balloon-pop 150ms ease-out both;/);
    expect(css).toMatch(/\.mini-balloon\s*\{[^}]*animation:\s*balloon-pop 150ms ease-out both;/);
    expect(css).toMatch(/@keyframes balloon-pop\s*\{\s*from\s*\{[^}]*opacity:\s*0;/);
  });
});
