import { readFileSync } from "node:fs";

// Leitor mínimo de CSS para os testes de acessibilidade (sem dependência nova): regras de topo e
// regras dentro de @media, com o texto da media query. @keyframes fica de fora.

export type CssRule = {
  file: string;
  selectors: string[];
  declarations: [property: string, value: string][];
  media: string | null;
};

// Lidos do disco: no Vitest, `import "x.css?raw"` volta vazio. Por isso este módulo só serve aos
// testes .ts (tsconfig.node.json, com tipos do Node); os testes com DOM usam touch-targets.ts.
const read = (file: string) => readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
const tokensCss = read("src/tokens.css");
export const CSS_FILES: Record<string, string> = {
  "src/tokens.css": tokensCss,
  "src/stage/stage.css": read("src/stage/stage.css"),
};

function parseBlock(file: string, css: string, media: string | null, out: CssRule[]): void {
  let i = 0;
  while (i < css.length) {
    const open = css.indexOf("{", i);
    if (open === -1) break;
    const prelude = css.slice(i, open).trim();
    // Fecha o bloco contando chaves (regras aninhadas só aparecem dentro de @media/@keyframes).
    let depth = 1;
    let j = open + 1;
    while (j < css.length && depth > 0) {
      if (css[j] === "{") depth++;
      else if (css[j] === "}") depth--;
      j++;
    }
    const body = css.slice(open + 1, j - 1);
    if (prelude.startsWith("@media")) {
      parseBlock(file, body, prelude.slice("@media".length).trim(), out);
    } else if (!prelude.startsWith("@")) {
      out.push({
        file,
        selectors: prelude.split(",").map((s) => s.replace(/\s+/g, " ").trim()),
        declarations: body
          .split(";")
          .map((d) => d.trim())
          .filter((d) => d.includes(":"))
          .map((d) => {
            const colon = d.indexOf(":");
            return [d.slice(0, colon).trim(), d.slice(colon + 1).trim()] as [string, string];
          }),
        media,
      });
    }
    i = j;
  }
}

export function parseCss(file: string, css: string): CssRule[] {
  const out: CssRule[] = [];
  parseBlock(file, css.replace(/\/\*[\s\S]*?\*\//g, ""), null, out);
  return out;
}

export function allRules(): CssRule[] {
  return Object.entries(CSS_FILES).flatMap(([file, css]) => parseCss(file, css));
}

// Tokens de cor `--nome: #rrggbb` de tokens.css.
export function colorTokens(): Map<string, string> {
  const tokens = new Map<string, string>();
  for (const match of tokensCss.matchAll(/--([a-z-]+):\s*(#[0-9a-f]{6});/gi)) {
    tokens.set(match[1] as string, (match[2] as string).toLowerCase());
  }
  return tokens;
}

// Contraste WCAG 2.x entre duas cores #rrggbb.
function channel(value: number): number {
  const c = value / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

export function rgb(hex: string): [number, number, number] {
  const n = Number.parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function luminance(hex: string): number {
  const [r, g, b] = rgb(hex).map(channel) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

// `color-mix(in srgb, A p%, B)`: mistura canal a canal dos valores sRGB.
export function mix(a: string, b: string, weightA: number): string {
  const [ca, cb] = [rgb(a), rgb(b)];
  const out = ca.map((v, i) => Math.round(v * weightA + (cb[i] as number) * (1 - weightA)));
  return `#${out.map((v) => v.toString(16).padStart(2, "0")).join("")}`;
}
