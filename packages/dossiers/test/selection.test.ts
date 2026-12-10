/// <reference types="node" />
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { checkDossiersDir, loadSelection } from "../src/node.ts";

const root = fileURLToPath(new URL("..", import.meta.url));
const file = join(root, "selections", "classica-8.yaml");
const liteFile = join(root, "selections", "classica-8-lite.yaml");
const fixturePath = fileURLToPath(
  new URL("../../../fixtures/matches/prototipo.json", import.meta.url),
);

type FixtureParticipant = { id: string; dossier: string; model: string; provider: string };
const fixture = (
  JSON.parse(readFileSync(fixturePath, "utf8")) as {
    participants: FixtureParticipant[];
  }
).participants;

const temps: string[] = [];
afterEach(() => {
  for (const dir of temps.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** Copia a pasta de dossiês para um diretório temporário, aplicando `edit` ao YAML da seleção. */
function copyWith(edit: ((text: string) => string) | null): string {
  const dir = mkdtempSync(join(tmpdir(), "classica-"));
  temps.push(dir);
  cpSync(root, dir, {
    recursive: true,
    filter: (src) => !src.includes("node_modules") && !src.endsWith("/selections"),
  });
  if (edit !== null) {
    const text = edit(readFileSync(file, "utf8"));
    cpSync(join(root, "selections"), join(dir, "selections"), { recursive: true });
    writeFileSync(join(dir, "selections", "classica-8.yaml"), text);
  }
  return dir;
}

describe("seleção Clássica 8", () => {
  it("carrega e valida contra os dossiês reais", () => {
    const selection = loadSelection(file);
    expect(selection.id).toBe("classica-8");
    expect(selection.name).toBe("Clássica 8");
    const result = checkDossiersDir(root);
    expect(result.problems).toEqual([]);
    expect(result.ok).toBe(true);
    expect(result.selections).toBe(2);
  });

  it("tem 8 participantes na ordem do protótipo, com ids e modelos do fixture", () => {
    const { participants } = loadSelection(file);
    expect(participants).toHaveLength(8);
    expect(participants.map((p) => p.id)).toEqual(fixture.map((p) => p.id));
    expect(participants.map((p) => p.dossier)).toEqual(fixture.map((p) => p.dossier));
    expect(participants.map((p) => p.model)).toEqual(fixture.map((p) => p.model));
    expect(participants.map((p) => p.provider)).toEqual(fixture.map((p) => p.provider));
  });

  it("não repete ids", () => {
    const ids = loadSelection(file).participants.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe("seleção Clássica 8 Lite", () => {
  it("carrega e cada participante resolve para um dossiê que lista o modelo", () => {
    const selection = loadSelection(liteFile);
    expect(selection.id).toBe("classica-8-lite");
    expect(selection.name).toBe("Clássica 8 Lite");
    expect(selection.participants).toHaveLength(8);
    expect(checkDossiersDir(root).problems).toEqual([]);
  });

  it("mantém ids, dossiês e ordem da Clássica 8, trocando só os modelos", () => {
    const lite = loadSelection(liteFile).participants;
    const full = loadSelection(file).participants;
    expect(lite.map((p) => p.id)).toEqual(full.map((p) => p.id));
    expect(lite.map((p) => p.dossier)).toEqual(full.map((p) => p.dossier));
    expect(lite.map((p) => p.provider)).toEqual(full.map((p) => p.provider));
  });

  it("usa o kimi-k3.1-pro no lugar do kimi-k3", () => {
    const kimi = loadSelection(liteFile).participants.find((p) => p.id === "kimi");
    expect(kimi?.model).toBe("kimi-k3.1-pro");
  });
});

describe("provas de mutação", () => {
  it("a cópia sem alteração passa", () => {
    expect(checkDossiersDir(copyWith((t) => t)).ok).toBe(true);
  });

  it("modelo errado falha", () => {
    const dir = copyWith((t) => t.replace("model: kimi-k3", "model: kimi-zzz"));
    const result = checkDossiersDir(dir);
    expect(result.ok).toBe(false);
    expect(JSON.stringify(result.problems)).toContain("kimi-zzz");
  });

  it("ordem trocada diverge do fixture", () => {
    const dir = copyWith((t) => {
      const [head, ...blocks] = t.split("  - id: ");
      return [head, ...[blocks[1], blocks[0], ...blocks.slice(2)]].join("  - id: ");
    });
    const ids = loadSelection(join(dir, "selections", "classica-8.yaml")).participants.map(
      (p) => p.id,
    );
    expect(ids).not.toEqual(fixture.map((p) => p.id));
  });

  it("dossiê desconhecido falha", () => {
    const dir = copyWith((t) => t.replace("dossier: kimi", "dossier: inexistente"));
    const result = checkDossiersDir(dir);
    expect(result.ok).toBe(false);
    expect(JSON.stringify(result.problems)).toContain("inexistente");
  });

  it("arquivo ausente falha ao carregar", () => {
    const dir = copyWith((t) => t);
    expect(() => loadSelection(join(dir, "selections", "nao-existe.yaml"))).toThrow();
  });
});
