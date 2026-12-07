/// <reference types="node" />
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { normalizeAlias } from "../src/index.ts";
import { checkDossiersDir, loadDossiers } from "../src/node.ts";

// Os 8 dossiês publicados no pacote (M2-02): validam, têm as cores do design e as dicas de
// nível obscuro e médio não entregam o próprio nome.

const packageDir = fileURLToPath(new URL("../", import.meta.url));
const designReadme = fileURLToPath(new URL("../../../docs/design/README.md", import.meta.url));

const EXPECTED_IDS = ["claude", "deepseek", "gemini", "glm", "gpt", "kimi", "mistral", "qwen"];

/** Lê a linha "Cores dos mascotes" do README do design: `Nome \`#RRGGBB\`` → id → cor. */
function designColors(): Map<string, string> {
  const readme = readFileSync(designReadme, "utf8");
  const start = readme.indexOf("Cores dos mascotes:");
  const section = readme.slice(start, readme.indexOf("\n\n", start));
  const colors = new Map<string, string>();
  for (const match of section.matchAll(/([A-Za-z]+) `(#[0-9A-Fa-f]{6})`/g)) {
    colors.set((match[1] ?? "").toLowerCase(), (match[2] ?? "").toUpperCase());
  }
  return colors;
}

/** O alias aparece no texto como palavra inteira, ignorando maiúsculas e acentos. */
function mentions(text: string, alias: string): boolean {
  const escaped = normalizeAlias(alias).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|[^\\p{L}\\p{N}])${escaped}($|[^\\p{L}\\p{N}])`, "u").test(
    normalizeAlias(text),
  );
}

// Carregado dentro de cada teste: um dossiê inválido reprova o teste, sem derrubar o arquivo.
const load = () => loadDossiers(packageDir);

describe("dossiês do pacote", () => {
  it("tem exatamente os 8 dossiês esperados, todos válidos", () => {
    expect(load().map((dossier) => dossier.id)).toEqual(EXPECTED_IDS);
  });

  it("passa no checkDossiersDir", () => {
    expect(checkDossiersDir(packageDir)).toMatchObject({ ok: true, dossiers: 8, problems: [] });
  });

  it("usa a cor de cada mascote da tabela do design", () => {
    const colors = designColors();
    expect([...colors.keys()].sort()).toEqual(EXPECTED_IDS);
    for (const dossier of load()) {
      expect(dossier.color.toUpperCase(), dossier.id).toBe(colors.get(dossier.id));
    }
  });

  it("dá uma cor diferente a cada dossiê", () => {
    const colors = load().map((dossier) => dossier.color.toUpperCase());
    expect(new Set(colors).size).toBe(colors.length);
  });

  it("não cita nenhum alias do próprio modelo nos fatos obscuros e médios", () => {
    const leaks: string[] = [];
    for (const dossier of load()) {
      for (const fact of dossier.facts) {
        if (fact.level === "easy") continue;
        for (const alias of dossier.aliases) {
          if (mentions(fact.text, alias)) leaks.push(`${dossier.id}: "${alias}" em "${fact.text}"`);
        }
      }
    }
    expect(leaks).toEqual([]);
  });
});

describe("mentions", () => {
  it("acha o alias como palavra, ignorando caixa e acentos, e não dentro de outra palavra", () => {
    expect(mentions("O GPT chegou", "gpt")).toBe(true);
    expect(mentions("Feito pela Z.ai.", "z.ai")).toBe(true);
    expect(mentions("Lê em Qwén-2", "qwen")).toBe(true);
    expect(mentions("A professora chegou", "sora")).toBe(false);
  });
});
