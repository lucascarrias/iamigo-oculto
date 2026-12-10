/// <reference types="node" />
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { normalizeAlias } from "../src/index.ts";
import { checkDossiersDir, loadDossiers } from "../src/node.ts";

// Os 12 dossiês publicados no pacote (8 do M2-02 e 4 do M4-06a): validam, têm as cores e os mascotes do design e
// os fatos de nível obscuro e médio não citam nenhum alias, nem o próprio nem o de outro modelo.

const packageDir = fileURLToPath(new URL("../", import.meta.url));
const designReadme = fileURLToPath(new URL("../../../docs/design/README.md", import.meta.url));

const EXPECTED_IDS = [
  "amazon",
  "claude",
  "deepseek",
  "gemini",
  "glm",
  "gpt",
  "grok",
  "kimi",
  "meta",
  "minimax",
  "mistral",
  "qwen",
];

// IDs de modelo do protótipo (docs/design/desktop/prototipo-desktop.dc.html), best-effort até o
// M3-02.
const PROTOTYPE_MODELS: Record<string, string> = {
  claude: "claude-sonnet-5-5",
  deepseek: "deepseek-v4-pro",
  gemini: "gemini-3.5-flash",
  glm: "glm-5.3",
  gpt: "gpt-5.5",
  kimi: "kimi-k3",
  mistral: "mistral-large-4",
  qwen: "qwen3.8-max",
};

/** Lê a linha "Cores dos mascotes" do README do design: `Nome \`#RRGGBB\`` → id → cor. */
function designColors(): Map<string, string> {
  const readme = readFileSync(designReadme, "utf8");
  const start = readme.indexOf("Cores dos mascotes:");
  const section = readme.slice(start, readme.indexOf("\n\n", start));
  const colors = new Map<string, string>();
  for (const match of section.matchAll(/([A-Za-z]+)\s+`(#[0-9A-Fa-f]{6})`/g)) {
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
  it("tem exatamente os 12 dossiês esperados, todos válidos", () => {
    expect(load().map((dossier) => dossier.id)).toEqual(EXPECTED_IDS);
  });

  it("passa no checkDossiersDir", () => {
    expect(checkDossiersDir(packageDir)).toMatchObject({ ok: true, dossiers: 12, problems: [] });
  });

  it("usa a cor de cada mascote da tabela do design", () => {
    const colors = designColors();
    // A tabela cobre exatamente os mascotes do pacote, e cada mascote tem o seu dossiê.
    const mascotIds = readdirSync(new URL("../mascots/", import.meta.url))
      .filter((file) => file.endsWith(".svg") && !file.endsWith("-thinking.svg"))
      .map((file) => file.slice(0, -".svg".length))
      .sort();
    expect(mascotIds).toEqual(EXPECTED_IDS);
    expect([...colors.keys()].sort()).toEqual(mascotIds);
    expect(new Set(colors.values()).size).toBe(colors.size);
    for (const dossier of load()) {
      expect(dossier.color.toUpperCase(), dossier.id).toBe(colors.get(dossier.id));
    }
  });

  it("dá uma cor diferente a cada dossiê", () => {
    const colors = load().map((dossier) => dossier.color.toUpperCase());
    expect(new Set(colors).size).toBe(colors.length);
  });

  it("aponta para os mascotes do pacote: mascots/<id>.svg e mascots/<id>-thinking.svg", () => {
    for (const dossier of load()) {
      expect(dossier.avatar, dossier.id).toBe(`mascots/${dossier.id}.svg`);
      expect(dossier.avatarThinking, dossier.id).toBe(`mascots/${dossier.id}-thinking.svg`);
    }
  });

  it("aceita o modelo do protótipo", () => {
    const byId = new Map(load().map((dossier) => [dossier.id, dossier]));
    for (const [id, model] of Object.entries(PROTOTYPE_MODELS)) {
      expect(byId.get(id)?.models, id).toContain(model);
    }
  });

  it("os 4 novos aceitam o modelo completo e o lite do catálogo", () => {
    const byId = new Map(load().map((dossier) => [dossier.id, dossier.models]));
    expect(byId.get("grok")).toEqual(["grok-4.7", "grok-4.5"]);
    expect(byId.get("minimax")).toEqual(["minimax-m3"]);
    expect(byId.get("meta")).toEqual(["muse-spark-1.3", "muse-ember-1.0"]);
    expect(byId.get("amazon")).toEqual(["amazon-ergo-1.0"]);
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

  it("não cita alias de outro modelo nos fatos obscuros e médios", () => {
    const dossiers = load();
    const leaks: string[] = [];
    for (const dossier of dossiers) {
      for (const fact of dossier.facts) {
        if (fact.level === "easy") continue;
        for (const other of dossiers) {
          if (other.id === dossier.id) continue;
          for (const alias of other.aliases) {
            if (mentions(fact.text, alias)) {
              leaks.push(`${dossier.id}: "${alias}" (${other.id}) em "${fact.text}"`);
            }
          }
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
