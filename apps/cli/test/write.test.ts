import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  defaultMatchId,
  isValidMatchId,
  matchFilePath,
  nextFreeMatchId,
  writeFileAtomic,
  writeNewFileAtomic,
} from "../src/write.ts";
import { tempDir } from "./helpers.ts";

describe("ids de partida", () => {
  it("monta o id padrão em UTC", () => {
    expect(defaultMatchId("classica-8", new Date(Date.UTC(2026, 0, 5, 3, 7)))).toBe(
      "classica-8-20260105-0307",
    );
  });

  it("valida o formato e reserva index", () => {
    expect(isValidMatchId("partida-1")).toBe(true);
    for (const id of ["index", "", "-x", "A", "a/b", "../x", "a.b"])
      expect(isValidMatchId(id)).toBe(false);
    expect(() => matchFilePath("/tmp", "../fora")).toThrow();
  });

  it("acha o próximo id livre", () => {
    const dir = tempDir();
    expect(nextFreeMatchId(dir, "p")).toBe("p");
    writeFileSync(join(dir, "p.json"), "");
    expect(nextFreeMatchId(dir, "p")).toBe("p-2");
    writeFileSync(join(dir, "p-2.json"), "");
    expect(nextFreeMatchId(dir, "p")).toBe("p-3");
  });
});

describe("writeFileAtomic", () => {
  it("cria a pasta e grava sem deixar temporários", () => {
    const dir = join(tempDir(), "a", "b");
    writeFileAtomic(join(dir, "x.json"), "conteúdo\n");
    expect(readFileSync(join(dir, "x.json"), "utf8")).toBe("conteúdo\n");
    expect(readdirSync(dir)).toEqual(["x.json"]);
  });

  it("apaga o temporário quando o rename falha", () => {
    const dir = tempDir();
    // Uma pasta no lugar do destino faz o rename falhar.
    mkdirSync(join(dir, "x.json"));
    writeFileSync(join(dir, "x.json", "dentro"), "");
    expect(() => writeFileAtomic(join(dir, "x.json"), "novo")).toThrow();
    expect(readdirSync(dir)).toEqual(["x.json"]);
    expect(existsSync(join(dir, "x.json", "dentro"))).toBe(true);
  });
});

describe("writeNewFileAtomic", () => {
  it("cria a pasta e grava sem deixar temporários", () => {
    const dir = join(tempDir(), "a");
    writeNewFileAtomic(join(dir, "x.json"), "conteúdo\n");
    expect(readFileSync(join(dir, "x.json"), "utf8")).toBe("conteúdo\n");
    expect(readdirSync(dir)).toEqual(["x.json"]);
  });

  it("nunca substitui um destino existente e apaga o temporário", () => {
    const dir = tempDir();
    writeFileSync(join(dir, "x.json"), "original");
    expect(() => writeNewFileAtomic(join(dir, "x.json"), "novo")).toThrow(
      expect.objectContaining({ code: "EEXIST" }),
    );
    expect(readFileSync(join(dir, "x.json"), "utf8")).toBe("original");
    expect(readdirSync(dir)).toEqual(["x.json"]);
  });
});
