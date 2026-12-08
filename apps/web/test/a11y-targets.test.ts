import { describe, expect, it } from "vitest";
import { allRules } from "./css-rules.ts";
import { TOUCH_TARGETS } from "./touch-targets.ts";

// Alvos de toque >= 44 x 44 px (AGENTS.md), pelas medidas declaradas no CSS. Quais elementos
// existem vem de touch-targets.ts, conferido no DOM por a11y-dom.test.tsx.

const MIN = 44;
const rules = allRules().filter((rule) => rule.media === null);

const px = (value: string | undefined): number => {
  const m = /^(\d+(?:\.\d+)?)px$/.exec((value ?? "").replace("var(--touch-min)", `${MIN}px`));
  return m ? Number(m[1]) : 0;
};

// Declarações das regras listadas, na ordem do arquivo (a última vence, como na cascata).
function declared(selectors: string[]): Map<string, string> {
  const out = new Map<string, string>();
  for (const selector of selectors)
    expect(
      rules.some((rule) => rule.selectors.includes(selector)),
      `regra ${selector}`,
    ).toBe(true);
  for (const rule of rules.filter((r) => r.selectors.some((s) => selectors.includes(s))))
    for (const [prop, value] of rule.declarations) out.set(prop, value);
  return out;
}

describe("alvos de toque >= 44 x 44", () => {
  it("--touch-min é 44 px", () => {
    const root = rules.find((rule) => rule.selectors.includes(":root"));
    expect(root?.declarations).toContainEqual(["--touch-min", "44px"]);
  });

  it.each(TOUCH_TARGETS.map((target) => [target.match, target] as const))("%s", (_, target) => {
    const css = declared(target.rules);
    const height = Math.max(
      px(css.get("min-height")),
      px(css.get("height")),
      px(css.get("line-height")),
    );
    expect(height, "altura").toBeGreaterThanOrEqual(MIN);
    const width = Math.max(px(css.get("min-width")), px(css.get("width")));
    if (target.widthByLayout === undefined) expect(width, "largura").toBeGreaterThanOrEqual(MIN);
  });
});
