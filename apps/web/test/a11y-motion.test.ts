import { describe, expect, it } from "vitest";
import { allRules, type CssRule, colorTokens, contrast } from "./css-rules.ts";

// prefers-reduced-motion (M5-09): toda animação e transição do CSS tem uma regra explícita que a
// desliga dentro de `@media (prefers-reduced-motion: reduce)`, além do reset global de tokens.css.

const REDUCED = "(prefers-reduced-motion: reduce)";
const rules = allRules();
const reduced = rules.filter((rule) => rule.media === REDUCED);

const moving = (rule: CssRule, prop: "animation" | "transition") =>
  rule.declarations.some(([p, value]) => (p === prop || p === `${prop}-name`) && value !== "none");

const disabledIn = (selector: string, prop: "animation" | "transition") =>
  reduced.some(
    (rule) =>
      rule.selectors.includes(selector) &&
      rule.declarations.some(([p, value]) => p === prop && value === "none"),
  );

describe("prefers-reduced-motion", () => {
  const animated = rules.filter(
    (rule) => rule.media !== REDUCED && (moving(rule, "animation") || moving(rule, "transition")),
  );

  it("encontra as animações conhecidas (o leitor de CSS funciona)", () => {
    const selectors = animated.flatMap((rule) => rule.selectors);
    for (const known of [
      ".seat",
      ".balloon",
      ".mini-balloon",
      ".mini-balloon__dots span",
      ".placar--sheet",
      ".progress-fill",
    ])
      expect(selectors).toContain(known);
  });

  it.each(
    animated.flatMap((rule) =>
      rule.selectors.flatMap((selector) =>
        (["animation", "transition"] as const)
          .filter((prop) => moving(rule, prop))
          .map((prop) => [`${rule.file} ${selector} (${prop})`, selector, prop] as const),
      ),
    ),
  )("%s é desligada", (_, selector, prop) => {
    expect(disabledIn(selector, prop)).toBe(true);
  });

  it("atrasos de animação também são zerados", () => {
    const delayed = rules.filter(
      (rule) => rule.media !== REDUCED && rule.declarations.some(([p]) => p === "animation-delay"),
    );
    for (const rule of delayed)
      for (const selector of rule.selectors) {
        // Os pontos de "pensando" ficam sem animação (o atraso não tem efeito).
        if (selector.startsWith(".mini-balloon__dots")) continue;
        const reset = reduced.some(
          (r) =>
            r.selectors.includes(selector) &&
            r.declarations.some(([p, v]) => p === "animation-delay" && v === "0s"),
        );
        expect(reset, selector).toBe(true);
      }
  });

  it("reset global como rede de segurança", () => {
    const global = reduced.find((rule) => rule.selectors.includes("*"));
    const props = global?.declarations.map(([p]) => p) ?? [];
    expect(props).toEqual(
      expect.arrayContaining(["animation-duration", "transition-duration", "scroll-behavior"]),
    );
  });
});

describe("foco visível", () => {
  it("regra global :focus-visible com anel de 3 px e contraste >= 3:1 no fundo e nas superfícies", () => {
    const rule = rules.find((r) => r.media === null && r.selectors.includes(":focus-visible"));
    const outline = rule?.declarations.find(([p]) => p === "outline")?.[1] ?? "";
    expect(outline).toMatch(/^3px solid var\(--([a-z-]+)\)$/);
    const token = /var\(--([a-z-]+)\)/.exec(outline)?.[1] as string;
    const tokens = colorTokens();
    for (const bg of ["ground", "surface"])
      expect(
        contrast(tokens.get(token) as string, tokens.get(bg) as string),
      ).toBeGreaterThanOrEqual(3);
  });

  it("nenhuma regra tira o contorno de um elemento interativo", () => {
    const removers = rules
      .filter((r) => r.declarations.some(([p, v]) => p === "outline" && /^(none|0)$/.test(v)))
      .flatMap((r) => r.selectors);
    // Só o <main> (alvo do "Ir para o conteúdo") e o painel do placar, ambos com tabIndex -1.
    expect(removers.sort()).toEqual([".placar--sheet:focus", "main:focus"]);
  });
});
