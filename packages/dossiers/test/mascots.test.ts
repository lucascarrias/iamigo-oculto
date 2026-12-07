import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// Os 8 mascotes da seleção "Clássica 8", na ordem dos assentos da fixture.
const MASCOTS = [
  { id: "kimi", name: "Kimi", color: "#F3CF63" },
  { id: "gpt", name: "GPT", color: "#7FD3AE" },
  { id: "glm", name: "GLM", color: "#7FD0D8" },
  { id: "claude", name: "Claude", color: "#F5B27A" },
  { id: "deepseek", name: "DeepSeek", color: "#B3BCF7" },
  { id: "mistral", name: "Mistral", color: "#F59AA6" },
  { id: "qwen", name: "Qwen", color: "#CDAEF6" },
  { id: "gemini", name: "Gemini", color: "#93B4F7" },
] as const;

const EXPRESSIONS = [
  { suffix: "", label: "feliz" },
  { suffix: "-thinking", label: "pensando" },
] as const;

const VIEW_BOX = "0 0 64 64";
const SVG_NAMESPACE = "http://www.w3.org/2000/svg";

// Tokens de docs/design/README.md (ink, muted, ground, surface, coral, blue, orange,
// stage-floor e sua borda). Branco é o `surface`.
const TOKEN_COLORS = [
  "#1F2433",
  "#4A5268",
  "#EEF2FA",
  "#FFFFFF",
  "#C8432F",
  "#2456C9",
  "#C2601B",
  "#F7E2C4",
  "#E6C79C",
];

const FORBIDDEN_ELEMENTS = ["image", "script", "style", "foreignObject", "iframe", "text", "a"];
const COLOR_ATTRIBUTES = ["fill", "stroke", "color", "stop-color", "flood-color", "lighting-color"];

const mascotsDir = new URL("../mascots/", import.meta.url);

type SvgElement = {
  name: string;
  attributes: Map<string, string>;
  children: SvgElement[];
  text: string;
};

class XmlError extends Error {}

/**
 * Leitor de XML mínimo e estrito para o subconjunto que os mascotes usam: declaração
 * `<?xml?>`, comentários, elementos com atributos entre aspas, elementos vazios (`/>`) e
 * texto. Recusa DOCTYPE, CDATA, atributos repetidos ou sem aspas e tags desbalanceadas.
 * É uma varredura caractere a caractere (sem regex), suficiente para garantir que o
 * arquivo é bem formado sem trazer dependência nova.
 */
function parseXml(source: string): SvgElement {
  let position = 0;
  const stack: SvgElement[] = [];
  let root: SvgElement | undefined;

  const fail = (message: string): never => {
    throw new XmlError(`${message} (posição ${position})`);
  };
  const isNameChar = (char: string) =>
    (char >= "a" && char <= "z") ||
    (char >= "A" && char <= "Z") ||
    (char >= "0" && char <= "9") ||
    char === "-" ||
    char === "_" ||
    char === ":" ||
    char === ".";
  const isSpace = (char: string) => char === " " || char === "\n" || char === "\t" || char === "\r";
  const skipSpaces = () => {
    while (position < source.length && isSpace(source.charAt(position))) position += 1;
  };
  const readName = () => {
    const start = position;
    while (position < source.length && isNameChar(source.charAt(position))) position += 1;
    if (position === start) fail("nome esperado");
    return source.slice(start, position);
  };

  while (position < source.length) {
    const char = source.charAt(position);
    if (char !== "<") {
      const end = source.indexOf("<", position);
      const text = source.slice(position, end === -1 ? source.length : end);
      const current = stack.at(-1);
      if (current) current.text += text;
      else if (text.trim() !== "") fail("texto fora do elemento raiz");
      position = end === -1 ? source.length : end;
      continue;
    }
    if (source.startsWith("<?", position)) {
      if (position !== 0 || !source.startsWith("<?xml ", position)) fail("instrução inesperada");
      const end = source.indexOf("?>", position);
      if (end === -1) fail("declaração XML sem fim");
      position = end + 2;
      continue;
    }
    if (source.startsWith("<!--", position)) {
      const end = source.indexOf("-->", position + 4);
      if (end === -1) fail("comentário sem fim");
      position = end + 3;
      continue;
    }
    if (source.startsWith("<!", position)) fail("DOCTYPE/CDATA não permitido");
    if (source.startsWith("</", position)) {
      position += 2;
      const name = readName();
      skipSpaces();
      if (source.charAt(position) !== ">") fail("'>' esperado");
      position += 1;
      const open = stack.pop();
      if (!open || open.name !== name) fail(`fechamento </${name}> sem abertura correspondente`);
      continue;
    }

    position += 1;
    const element: SvgElement = { name: readName(), attributes: new Map(), children: [], text: "" };
    let selfClosing = false;
    for (;;) {
      const before = position;
      skipSpaces();
      const next = source.charAt(position);
      if (next === ">") {
        position += 1;
        break;
      }
      if (source.startsWith("/>", position)) {
        position += 2;
        selfClosing = true;
        break;
      }
      if (position === before) fail("espaço esperado entre atributos");
      const attribute = readName();
      if (source.charAt(position) !== "=") fail(`'=' esperado após ${attribute}`);
      position += 1;
      const quote = source.charAt(position);
      if (quote !== '"' && quote !== "'") fail(`valor de ${attribute} sem aspas`);
      const end = source.indexOf(quote, position + 1);
      if (end === -1) fail(`valor de ${attribute} sem fim`);
      const value = source.slice(position + 1, end);
      if (value.includes("<")) fail(`'<' no valor de ${attribute}`);
      if (element.attributes.has(attribute)) fail(`atributo repetido: ${attribute}`);
      element.attributes.set(attribute, value);
      position = end + 1;
    }

    const parent = stack.at(-1);
    if (parent) parent.children.push(element);
    else if (root) fail("mais de um elemento raiz");
    else root = element;
    if (!selfClosing) stack.push(element);
  }

  if (stack.length > 0) fail(`<${stack.at(-1)?.name}> não foi fechado`);
  if (!root) return fail("documento vazio");
  return root;
}

function* walk(element: SvgElement): Generator<SvgElement> {
  yield element;
  for (const child of element.children) yield* walk(child);
}

function hexColors(value: string): string[] {
  const colors: string[] = [];
  let index = value.indexOf("#");
  while (index !== -1) {
    let end = index + 1;
    while (end < value.length && "0123456789abcdefABCDEF".includes(value.charAt(end))) end += 1;
    colors.push(value.slice(index, end).toUpperCase());
    index = value.indexOf("#", end);
  }
  return colors;
}

describe("parseXml", () => {
  it("aceita XML bem formado e recusa tags desbalanceadas", () => {
    expect(parseXml('<svg a="1"><g><path d="M0 0"/></g></svg>').children).toHaveLength(1);
    expect(() => parseXml("<svg><g></svg>")).toThrow(XmlError);
    expect(() => parseXml("<svg><g>")).toThrow(XmlError);
    expect(() => parseXml('<svg a="1" a="2"/>')).toThrow(XmlError);
    expect(() => parseXml("<svg a=1/>")).toThrow(XmlError);
  });
});

describe("mascotes", () => {
  for (const mascot of MASCOTS) {
    for (const expression of EXPRESSIONS) {
      const file = `${mascot.id}${expression.suffix}.svg`;

      describe(file, () => {
        const url = new URL(file, mascotsDir);

        it("existe e é XML bem formado", () => {
          expect(existsSync(url)).toBe(true);
          expect(() => parseXml(readFileSync(url, "utf8"))).not.toThrow();
        });

        it("tem raiz <svg> com namespace, viewBox comum, role e <title> em pt-BR", () => {
          const root = parseXml(readFileSync(url, "utf8"));
          expect(root.name).toBe("svg");
          expect(root.attributes.get("xmlns")).toBe(SVG_NAMESPACE);
          expect(root.attributes.get("viewBox")).toBe(VIEW_BOX);
          expect(root.attributes.get("role")).toBe("img");
          const title = root.children[0];
          expect(title?.name).toBe("title");
          expect(title?.text).toBe(`Mascote do ${mascot.name}, ${expression.label}`);
        });

        it("não tem construções proibidas", () => {
          const root = parseXml(readFileSync(url, "utf8"));
          for (const element of walk(root)) {
            expect(FORBIDDEN_ELEMENTS).not.toContain(element.name);
            for (const [attribute, value] of element.attributes) {
              expect(attribute.toLowerCase().startsWith("on"), attribute).toBe(false);
              expect(attribute).not.toBe("style");
              if (attribute === "href" || attribute === "xlink:href") {
                expect(value.startsWith("#"), value).toBe(true);
              }
              expect(value.includes("url("), value).toBe(false);
              expect(value.toLowerCase().includes("javascript:"), value).toBe(false);
            }
          }
        });

        it("usa só as cores da paleta e a cor do próprio mascote", () => {
          const root = parseXml(readFileSync(url, "utf8"));
          const allowed = new Set([...TOKEN_COLORS, mascot.color]);
          const used = new Set<string>();
          for (const element of walk(root)) {
            for (const [attribute, value] of element.attributes) {
              if (COLOR_ATTRIBUTES.includes(attribute) && value !== "none") {
                expect(value, `${attribute}="${value}"`).toMatch(/^#[0-9A-Fa-f]{6}$/);
              }
              for (const color of hexColors(value)) used.add(color);
            }
          }
          for (const color of used) expect(allowed.has(color), color).toBe(true);
          expect(used.has(mascot.color)).toBe(true);
        });
      });
    }
  }
});
