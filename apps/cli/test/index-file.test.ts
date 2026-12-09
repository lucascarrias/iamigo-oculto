import { cpSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseMatchIndex } from "@iamigo/engine";
import { describe, expect, it } from "vitest";
import { buildDevIndex } from "../../web/scripts/matches-plugin.ts";
import { indexCommand } from "../src/commands/index.ts";
import { buildIndex, writeIndex } from "../src/index-file.ts";
import { main } from "../src/main.ts";
import { harness, tempDir } from "./helpers.ts";

const FIXTURES = join(import.meta.dirname, "..", "..", "..", "fixtures", "matches");
const base = JSON.parse(readFileSync(join(FIXTURES, "llm-test-3.json"), "utf8"));

function put(dir: string, name: string, patch: Record<string, unknown> = {}): void {
  const id = name.replace(/\.json$/, "");
  writeFileSync(join(dir, name), JSON.stringify({ ...base, id, ...patch }));
}

describe("buildIndex", () => {
  it("ordena da mais nova para a mais antiga e desempata por id", () => {
    const dir = tempDir();
    put(dir, "b.json", { createdAt: "2026-01-02T00:00:00.000Z" });
    put(dir, "a.json", { createdAt: "2026-01-02T00:00:00.000Z" });
    put(dir, "velha.json", { createdAt: "2025-01-01T00:00:00.000Z" });
    put(dir, "nova.json", { createdAt: "2026-06-01T00:00:00.000Z" });
    const { index, warnings } = buildIndex(dir);
    expect(index.matches.map((m) => m.id)).toEqual(["nova", "a", "b", "velha"]);
    expect(warnings).toEqual([]);
    expect(parseMatchIndex(index)).toEqual(index);
  });

  it("cor é opcional", () => {
    const dir = tempDir();
    const participants = base.participants.map(
      ({ color: _color, ...rest }: { color?: string }) => rest,
    );
    put(dir, "sem-cor.json", { participants });
    const entry = buildIndex(dir).index.matches[0];
    expect(entry?.participants.every((p) => !("color" in p))).toBe(true);
    expect(Object.keys(entry?.participants[0] ?? {})).toEqual(["id", "name"]);
  });

  it("cor fora de #RRGGBB: pula só essa partida, com aviso que nomeia o arquivo", () => {
    const dir = tempDir();
    put(dir, "ok.json");
    const participants = base.participants.map((p: object) => ({ ...p, color: "red" }));
    put(dir, "vermelha.json", { participants });
    const { index, warnings } = buildIndex(dir);
    expect(index.matches.map((m) => m.id)).toEqual(["ok"]);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain('"vermelha.json"');
  });

  it("datas com precisões diferentes ordenam pelo instante", () => {
    const dir = tempDir();
    put(dir, "a.json", { createdAt: "2026-01-01T00:00:00Z" });
    put(dir, "b.json", { createdAt: "2026-01-01T00:00:00.500Z" });
    expect(buildIndex(dir).index.matches.map((m) => m.id)).toEqual(["b", "a"]);
  });

  it("ignora index.json e avisa de arquivos inválidos, sem lançar", () => {
    const dir = tempDir();
    put(dir, "ok.json");
    writeFileSync(join(dir, "index.json"), "lixo");
    writeFileSync(join(dir, "quebrado.json"), "{ nao e json");
    writeFileSync(join(dir, "schema.json"), JSON.stringify({ id: "schema" }));
    writeFileSync(join(dir, "outro.json"), JSON.stringify({ ...base, id: "diferente" }));
    writeFileSync(join(dir, "nota.txt"), "x");
    const { index, warnings } = buildIndex(dir);
    expect(index.matches.map((m) => m.id)).toEqual(["ok"]);
    expect(warnings).toHaveLength(3);
    expect(warnings.join("\n")).toContain("quebrado.json");
    expect(warnings.join("\n")).toContain("schema.json");
    expect(warnings.join("\n")).toContain("outro.json");
    expect(warnings.join("\n")).toContain("não bate com o id");
    expect(warnings.join("\n")).not.toContain("index.json");
  });

  it("pasta vazia ou inexistente: índice vazio, sem criar a pasta", () => {
    const dir = tempDir();
    expect(buildIndex(dir).index).toEqual({ version: 1, matches: [] });
    const missing = join(dir, "nao-existe");
    expect(buildIndex(missing).index).toEqual({ version: 1, matches: [] });
    expect(readdirSync(dir)).toEqual([]);
  });

  it("é idempotente e não deixa .tmp", () => {
    const dir = tempDir();
    put(dir, "a.json");
    writeIndex(dir);
    const first = readFileSync(join(dir, "index.json"), "utf8");
    writeIndex(dir);
    expect(readFileSync(join(dir, "index.json"), "utf8")).toBe(first);
    expect(first.endsWith("}\n")).toBe(true);
    expect(readdirSync(dir).filter((f) => f.endsWith(".tmp"))).toEqual([]);
  });

  it("writeIndex cria a pasta ausente", () => {
    const dir = join(tempDir(), "novo");
    writeIndex(dir);
    expect(JSON.parse(readFileSync(join(dir, "index.json"), "utf8"))).toEqual({
      version: 1,
      matches: [],
    });
  });

  it("iguala o buildDevIndex do web sobre as três fixtures", () => {
    const dir = tempDir();
    cpSync(FIXTURES, dir, { recursive: true });
    expect(`${JSON.stringify(buildIndex(dir).index, null, 2)}\n`).toBe(buildDevIndex(dir));
    expect(buildIndex(dir).index.matches).toHaveLength(3);
  });
});

describe("iamigo index", () => {
  it("padrão: matches/ da pasta atual; conta e avisos", async () => {
    const h = harness({});
    mkdirSync(join(h.dir, "matches"));
    put(join(h.dir, "matches"), "a.json");
    writeFileSync(join(h.dir, "matches", "ruim.json"), "x");
    expect(await main(["index"], h.deps)).toBe(0);
    expect(h.stdout()).toBe("Índice atualizado: matches/index.json (1 partidas)\n");
    expect(h.stderr()).toContain("ruim.json");
    expect(h.files()).toEqual(["a.json", "index.json", "ruim.json"]);
  });

  it("--out e pasta vazia", async () => {
    const h = harness({});
    expect(await main(["index", "--out", "outra"], h.deps)).toBe(0);
    expect(JSON.parse(readFileSync(join(h.dir, "outra", "index.json"), "utf8"))).toEqual({
      version: 1,
      matches: [],
    });
    expect(h.stdout()).toContain("(0 partidas)");
    expect(h.stderr()).toContain("A pasta não existia");
  });

  it("flag desconhecida: uso, código 2, nada gravado", async () => {
    const h = harness({});
    expect(await main(["index", "--nada"], h.deps)).toBe(2);
    expect(h.stderr()).toContain("Opção desconhecida: --nada");
    expect(h.files()).toEqual([]);
  });

  it("--out sem valor: mesma mensagem do generate", async () => {
    const h = harness({});
    expect(await main(["index", "--out"], h.deps)).toBe(2);
    expect(h.stderr()).toContain("A opção --out está sem valor");
  });

  it("--help e --out apontando para arquivo", async () => {
    const h = harness({});
    expect(await indexCommand(["--help"], h.deps)).toBe(0);
    expect(h.stdout()).toContain("--out");
    writeFileSync(join(h.dir, "arq"), "x");
    expect(await main(["index", "--out", "arq"], h.deps)).toBe(2);
  });

  it("falha ao gravar: código 1 e sem .tmp", async () => {
    const h = harness({});
    mkdirSync(join(h.dir, "matches", "index.json"), { recursive: true });
    expect(await main(["index"], h.deps)).toBe(1);
    expect(h.stderr()).toContain("Não foi possível atualizar o índice");
    rmSync(join(h.dir, "matches", "index.json"), { recursive: true });
    expect(h.files().filter((f) => f.endsWith(".tmp"))).toEqual([]);
  });
});
