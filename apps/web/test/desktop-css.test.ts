import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { BALLOON_LAYOUTS } from "../src/stage/balloons.ts";
import { DESKTOP_LAYOUT } from "../src/stage/geometry.ts";
import { MIN_STAGE_SCALE } from "../src/stage/stageScale.ts";

// M5-08: CSS do layout desktop (o palco troca pela classe .stage--desktop; a página, dentro do
// único @media de largura de tokens.css).
const stageCss = readFileSync(new URL("../src/stage/stage.css", import.meta.url), "utf8");
const tokensCss = readFileSync(new URL("../src/tokens.css", import.meta.url), "utf8");
const L = DESKTOP_LAYOUT;
const B = BALLOON_LAYOUTS.desktop;

describe("stage.css: palco desktop", () => {
  it("os tetos do CSS desktop são os mesmos da geometria", () => {
    expect(stageCss).toMatch(
      new RegExp(`\\.stage--desktop \\.mini-balloon\\s*\\{[^}]*max-width:\\s*${B.miniMaxWidth}px;`),
    );
    expect(stageCss).toMatch(/\.stage--desktop\s*\{[^}]*width:\s*1200px;\s*height:\s*720px;/);
    expect(stageCss).toMatch(
      /\.stage--desktop\s*\{[^}]*transform:\s*scale\(var\(--stage-scale, 1\)\)/,
    );
    // Coluna do assento: avatar 72 + 6 + crachá 26 = 2 × seatHalfHeight.
    expect(stageCss).toMatch(/\.stage--desktop \.avatar\s*\{[^}]*width:\s*72px;\s*height:\s*72px;/);
    expect(stageCss).toMatch(/\.stage--desktop \.seat\s*\{[^}]*gap:\s*6px;/);
    expect(stageCss).toMatch(/\.stage--desktop \.seat__name\s*\{[^}]*height:\s*26px;/);
    expect(72 + 6 + 26).toBe(2 * L.seatHalfHeight);
    // Sem media query de largura no stage.css: a troca é pela classe (layout escolhido no JS).
    expect(stageCss).not.toMatch(/@media \([a-z]+-width/);
  });

  it("texto do palco desktop >= 16 px, para ficar >= 11 px na menor escala", () => {
    const desktopBlocks = stageCss.match(/\.stage--desktop[^{]*\{[^}]*\}/g) ?? [];
    const sizes = desktopBlocks.flatMap((block) =>
      [...block.matchAll(/font-size:\s*(\d+)px/g)].map((m) => Number(m[1])),
    );
    expect(sizes.length).toBeGreaterThan(0);
    for (const size of sizes) expect(size * MIN_STAGE_SCALE).toBeGreaterThanOrEqual(11);
    expect(Math.round(13 * B.fontScale) * MIN_STAGE_SCALE).toBeGreaterThanOrEqual(11);
  });
});

describe("tokens.css: desktop dentro do único @media de largura", () => {
  const start = tokensCss.indexOf("@media (min-width: 900px)");
  const desktop = tokensCss.slice(start);

  it("um só @media de largura, no fim do arquivo", () => {
    expect(tokensCss.match(/@media \([a-z]+-width/g)).toEqual(["@media (min-width"]);
    expect(start).toBeGreaterThan(0);
  });

  it("grade: topo, palco, narração com controles ao lado, placar embaixo", () => {
    expect(desktop).toMatch(
      /\.shell\s*\{[^}]*grid-template-areas:\s*"topo topo"\s*"palco palco"\s*"faixa controles"\s*"placar placar";/,
    );
    expect(desktop).toMatch(/\.shell\s*\{[^}]*max-width:\s*1280px;/);
    expect(desktop).toMatch(/\.controles\s*\{[^}]*position:\s*static;/);
    expect(desktop).toMatch(/\.palco\s*\{[^}]*height:\s*calc\(720px \* var\(--stage-scale, 1\)\);/);
    expect(desktop).toMatch(/\.placar-secao\s*\{\s*grid-area:\s*placar;/);
    // O <main> continua um elemento de verdade (marco focável), não display: contents: cobre as
    // linhas do palco e da narração e repassa a grade com subgrid.
    expect(desktop).toMatch(
      /\.shell > main\s*\{[^}]*grid-template-columns:\s*subgrid;[^}]*grid-template-rows:\s*subgrid;[^}]*grid-row:\s*2 \/ 4;/,
    );
    expect(tokensCss).not.toMatch(/display:\s*contents/);
    // Nada do layout desktop fora do @media.
    const mobile = tokensCss.slice(0, start).replace(/\/\*[\s\S]*?\*\//g, "");
    expect(mobile).not.toMatch(/grid-template-areas/);
    expect(mobile).not.toMatch(/--stage-scale/);
  });
});
