/// <reference types="node" />
// Varre os cassetes do repositório (`fixtures/cassettes/*.json`) atrás de algo com cara de chave.
// A pasta só passa a existir no M3-07; até lá o teste passa com a pasta ausente ou vazia.
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { assertNoSecrets } from "../src/index.ts";

const cassettesDir = fileURLToPath(new URL("../../../fixtures/cassettes/", import.meta.url));

/** Devolve os problemas por arquivo (vazio = tudo limpo). */
function scanCassetteDir(dir: string): string[] {
  if (!existsSync(dir)) return [];
  const problems: string[] = [];
  for (const name of readdirSync(dir)
    .filter((file) => file.endsWith(".json"))
    .sort()) {
    try {
      assertNoSecrets(readFileSync(join(dir, name), "utf8"));
    } catch (error) {
      problems.push(`${name}: ${(error as Error).message}`);
    }
  }
  return problems;
}

describe("cassetes do repositório", () => {
  const temporary: string[] = [];
  const tempDir = () => {
    const dir = mkdtempSync(join(tmpdir(), "iamigo-cassetes-"));
    temporary.push(dir);
    return dir;
  };
  afterEach(() => {
    for (const dir of temporary.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  it("nenhum cassete em fixtures/cassettes contém algo com cara de chave", () => {
    expect(scanCassetteDir(cassettesDir)).toEqual([]);
  });

  it("pasta vazia ou ausente passa", () => {
    expect(scanCassetteDir(tempDir())).toEqual([]);
    expect(scanCassetteDir(join(tempDir(), "nao-existe"))).toEqual([]);
  });

  it("acusa o arquivo com segredo", () => {
    const dir = tempDir();
    writeFileSync(join(dir, "limpo.json"), JSON.stringify({ version: 1, interactions: [] }));
    writeFileSync(join(dir, "sujo.json"), JSON.stringify({ headers: { authorization: "x" } }));
    writeFileSync(join(dir, "ignorado.txt"), "sk-abcdEFGH1234ijkl");
    const problems = scanCassetteDir(dir);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(/^sujo\.json: .*headers\.authorization/);
  });
});
