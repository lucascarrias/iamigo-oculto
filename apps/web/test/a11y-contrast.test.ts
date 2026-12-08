import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { allRules, colorTokens, contrast, mix } from "./css-rules.ts";

// Contraste WCAG (M5-09): texto >= 4.5:1; componentes de interface e gráficos necessários para
// entender a tela >= 3:1 (WCAG 1.4.11). Cada par abaixo é um uso real do CSS ou dos componentes;
// o teste "cobertura" garante que nenhuma cor nova de texto ou fundo entre sem par aqui.

const tokens = colorTokens();
const t = (name: string): string => {
  const value = tokens.get(name);
  if (!value) throw new Error(`token --${name} não encontrado`);
  return value;
};

// Luz do chão do palco (stage.css, gradiente que vai a transparente sobre surface).
const STAGE_LIGHT = "#fff1da";

// Cores dos participantes: vêm dos dossiês e das partidas (nunca do código). Todas as que o
// repositório conhece hoje, mais a paleta do design.
const repo = new URL("../../../", import.meta.url);
function participantColors(): string[] {
  const found = new Set([
    "#7fd3ae",
    "#f59aa6",
    "#f5b27a",
    "#f3cf63",
    "#93b4f7",
    "#7fd0d8",
    "#b3bcf7",
    "#cdaef6",
  ]);
  const scan = (dir: string, ext: string) => {
    let files: string[] = [];
    try {
      files = readdirSync(new URL(dir, repo)).filter((f) => f.endsWith(ext));
    } catch {
      return;
    }
    for (const file of files) {
      const text = readFileSync(new URL(`${dir}${file}`, repo), "utf8");
      for (const m of text.matchAll(/"?color"?:\s*"(#[0-9a-fA-F]{6})"/g))
        found.add((m[1] as string).toLowerCase());
    }
  };
  scan("packages/dossiers/", ".yaml");
  scan("fixtures/matches/", ".json");
  scan("matches/", ".json");
  return [...found];
}

type Pair = { fg: string; bg: string; min: number; where: string };

const TEXT = 4.5;
const UI = 3;

function textPairs(): Pair[] {
  const pairs: Pair[] = [
    { fg: "ink", bg: "ground", min: TEXT, where: "corpo, narração, lista" },
    { fg: "ink", bg: "surface", min: TEXT, where: "palco, balões, cartões, botões" },
    { fg: "ink", bg: "stage-floor", min: TEXT, where: "crachá da lista sem cor" },
    { fg: "ink", bg: STAGE_LIGHT, min: TEXT, where: "nomes dos assentos na luz do chão" },
    { fg: "ink", bg: "track", min: TEXT, where: "crachá/avatar sem cor (reserva --track)" },
    { fg: "muted", bg: "ground", min: TEXT, where: "estados da lista, placeholder" },
    { fg: "muted", bg: "surface", min: TEXT, where: "rótulos, progresso, regras do placar" },
    { fg: "surface", bg: "coral", min: TEXT, where: "turno atual na ordem da festa" },
    { fg: "blue-dark", bg: "surface", min: TEXT, where: "detetive, festa feita, acerto" },
    { fg: "blue", bg: "surface", min: TEXT, where: "azul como texto (reserva)" },
  ];
  // Crachá de quem fala, crachás da lista e avatar de reserva: texto ink sobre a cor do
  // participante; avatar com mascote: color-mix(cor 40%, branco).
  for (const color of participantColors()) {
    pairs.push({ fg: "ink", bg: color, min: TEXT, where: `crachá/avatar ${color}` });
    pairs.push({ fg: "ink", bg: mix(color, "#ffffff", 0.4), min: TEXT, where: `mistura ${color}` });
  }
  return pairs;
}

const uiPairs: Pair[] = [
  { fg: "ink", bg: "ground", min: UI, where: "contorno dos botões e cartões sobre o fundo" },
  { fg: "ink", bg: "surface", min: UI, where: "contorno dos botões sobre o palco e controles" },
  { fg: "coral", bg: "surface", min: UI, where: "botão de play sobre a barra" },
  { fg: "coral-border", bg: "surface", min: UI, where: "borda do play" },
  { fg: "surface", bg: "coral", min: UI, where: "ícone do play" },
  { fg: "coral", bg: "track", min: UI, where: "preenchimento do progresso sobre o trilho" },
  { fg: "blue", bg: "surface", min: UI, where: "anel de foco, anel do alvo, marca revelado" },
  { fg: "blue", bg: "ground", min: UI, where: "anel de foco sobre o fundo da página" },
  { fg: "orange", bg: "surface", min: UI, where: "ícone e borda de erro" },
  { fg: "muted", bg: "surface", min: UI, where: "pontos de 'pensando'" },
];

const resolve = (c: string) => (c.startsWith("#") ? c : t(c));

describe("contraste WCAG dos tokens", () => {
  it.each(textPairs().map((p) => [`${p.fg} sobre ${p.bg} (${p.where})`, p] as const))(
    "texto: %s >= 4.5:1",
    (_, pair) => {
      expect(contrast(resolve(pair.fg), resolve(pair.bg))).toBeGreaterThanOrEqual(pair.min);
    },
  );

  it.each(uiPairs.map((p) => [`${p.fg} sobre ${p.bg} (${p.where})`, p] as const))(
    "interface: %s >= 3:1",
    (_, pair) => {
      expect(contrast(resolve(pair.fg), resolve(pair.bg))).toBeGreaterThanOrEqual(pair.min);
    },
  );

  it("calcula o contraste como a WCAG (valores conhecidos)", () => {
    expect(contrast("#000000", "#ffffff")).toBeCloseTo(21, 5);
    expect(contrast("#ffffff", "#ffffff")).toBeCloseTo(1, 5);
    expect(contrast("#767676", "#ffffff")).toBeCloseTo(4.54, 2);
  });

  it("laranja não passa 4.5:1 como texto: só aparece em ícone, borda e ponto", () => {
    expect(contrast(t("orange"), t("surface"))).toBeLessThan(TEXT);
    const asText = allRules().filter((rule) =>
      rule.declarations.some(([prop, value]) => prop === "color" && value === "var(--orange)"),
    );
    // A única regra é a do ícone ✗ (svg com currentColor), um gráfico: vale 3:1.
    expect(asText.flatMap((rule) => rule.selectors)).toEqual([
      ".mini-balloon--miss .mini-balloon__icon",
    ]);
  });
});

describe("cobertura: toda cor de texto e de fundo do CSS tem par testado", () => {
  const rules = allRules();
  const used = (props: RegExp) =>
    new Set(
      rules.flatMap((rule) =>
        rule.declarations
          .filter(([prop]) => props.test(prop))
          .flatMap(([, value]) =>
            [...value.matchAll(/var\(--([a-z-]+)\)/g)].map((m) => m[1] as string),
          ),
      ),
    );

  it("cores de texto (color)", () => {
    const tested = new Set([...textPairs().map((p) => p.fg), "orange"]);
    for (const token of used(/^color$/)) expect(tested, `--${token}`).toContain(token);
  });

  it("fundos (background)", () => {
    const tested = new Set([...textPairs(), ...uiPairs].map((p) => p.bg));
    // Fundos sem texto por cima: alça do painel (decorativa) e pontos de "pensando" (par na lista
    // de interface, como cor de frente sobre surface).
    const noText = new Set(["grip", "muted"]);
    for (const token of used(/^background(-color)?$/))
      expect(tested.has(token) || noText.has(token), `--${token}`).toBe(true);
  });
});
