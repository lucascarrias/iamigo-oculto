/// <reference types="node" />
// Testes do script `pnpm cassettes:record` (scripts/record-cassette.ts), sempre numa pasta
// temporária, com o provedor falso e sem chave nem rede.
import {
  cpSync,
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cassettePath,
  DEFAULT_FIXTURES_DIR,
  type MainIo,
  main,
  matchPath,
} from "../../../scripts/record-cassette.ts";

const temporary: string[] = [];
const tempDir = (): string => {
  const dir = mkdtempSync(join(tmpdir(), "iamigo-record-"));
  temporary.push(dir);
  return dir;
};

function captureIo(env: MainIo["env"] = {}) {
  const out: string[] = [];
  const err: string[] = [];
  const io: MainIo = {
    env,
    stdout: (text) => out.push(text),
    stderr: (text) => err.push(text),
  };
  return { io, stdout: () => out.join(""), stderr: () => err.join("") };
}

let fetchCalls = 0;
beforeEach(() => {
  fetchCalls = 0;
  vi.stubGlobal("fetch", () => {
    fetchCalls += 1;
    throw new Error("Rede proibida no teste do script.");
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  expect(fetchCalls).toBe(0);
  for (const dir of temporary.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const allFiles = (dir: string): string[] =>
  readdirSync(dir, { recursive: true, encoding: "utf8" }).sort();

describe("pnpm cassettes:record", () => {
  // reativar em M4-04f, depois de regravar (o system prompt mudou)
  it.skip("--dry-run regenera exatamente os arquivos commitados do test-3", async () => {
    const dir = tempDir();
    const run = captureIo();
    const code = await main(
      ["--dry-run", "--name", "test-3", "--participants", "3", "--fixtures", dir],
      run.io,
    );
    expect(code, run.stderr()).toBe(0);
    for (const path of [cassettePath, matchPath]) {
      expect(readFileSync(path(dir, "test-3"), "utf8")).toBe(
        readFileSync(path(DEFAULT_FIXTURES_DIR, "test-3"), "utf8"),
      );
    }
    // Escrita atômica: nenhum temporário sobra.
    expect(allFiles(dir)).toEqual([
      "cassettes",
      join("cassettes", "test-3.json"),
      "matches",
      join("matches", "llm-test-3.json"),
    ]);
    expect(run.stdout()).toContain("Falas de emergência: 3");
    expect(run.stdout()).toContain("Revise o cassete antes de commitar");
  });

  it("--dry-run grava e --replay reproduz idêntico; uma resposta alterada vira diferença", async () => {
    const dir = tempDir();
    const record = captureIo();
    expect(await main(["--dry-run", "--participants", "4", "--fixtures", dir], record.io)).toBe(0);
    expect(existsSync(cassettePath(dir, "dry-run"))).toBe(true);

    const replay = captureIo();
    expect(await main(["--replay", "--name", "dry-run", "--fixtures", dir], replay.io)).toBe(0);
    expect(replay.stdout()).toContain("Reprodução idêntica");

    const file = cassettePath(dir, "dry-run");
    // Altera só o comentário de um palpite: a requisição e a chave continuam válidas, e o
    // comentário não entra em nenhum prompt seguinte, então a partida só muda nesse evento.
    const cassette = JSON.parse(readFileSync(file, "utf8"));
    const guess = cassette.interactions.find(
      (item: { response?: { json?: { quip?: string } } }) =>
        item.response?.json?.quip !== undefined,
    );
    guess.response.json.quip = "Comentário adulterado.";
    guess.response.text = JSON.stringify(guess.response.json);
    writeFileSync(file, `${JSON.stringify(cassette, null, 2)}\n`);
    const differs = captureIo();
    expect(await main(["--replay", "--name", "dry-run", "--fixtures", dir], differs.io)).toBe(1);
    expect(differs.stderr()).toMatch(/A reprodução difere da partida gravada .*linha \d+/);
  });

  it("--replay falha com o cassete sem a gravação pedida", async () => {
    const dir = tempDir();
    cpSync(DEFAULT_FIXTURES_DIR, dir, { recursive: true });
    // Outra semente na partida gravada: os prompts mudam e o cassete não tem as respostas.
    const file = matchPath(dir, "test-3");
    writeFileSync(file, readFileSync(file, "utf8").replace('"seed": "', '"seed": "outra-'));
    const run = captureIo();
    expect(await main(["--replay", "--name", "test-3", "--fixtures", dir], run.io)).toBe(1);
    expect(run.stderr()).toContain("Cassete sem gravação para a requisição");
  });

  it("sem OPENCODE_API_KEY, a gravação de verdade recusa em pt-BR e não escreve nada", async () => {
    const dir = tempDir();
    for (const env of [{}, { OPENCODE_API_KEY: "  " }]) {
      const run = captureIo(env);
      expect(await main(["--participants", "3", "--fixtures", dir], run.io)).toBe(1);
      expect(run.stderr()).toContain("Defina a variável de ambiente OPENCODE_API_KEY");
    }
    expect(allFiles(dir)).toEqual([]);
  });

  it("recusa opções inválidas", async () => {
    const cases = [
      ["--nao-existe"],
      ["--dry-run", "--name", "Com Espaço"],
      ["--replay", "--seed", "x"],
    ];
    for (const argv of cases) {
      const run = captureIo();
      expect(await main(argv, run.io), argv.join(" ")).toBe(2);
    }
    const tooMany = captureIo();
    expect(
      await main(["--dry-run", "--participants", "9", "--fixtures", tempDir()], tooMany.io),
    ).toBe(1);
    expect(tooMany.stderr()).toContain("--participants deve ser um inteiro de 3 a 8");
  });
});
