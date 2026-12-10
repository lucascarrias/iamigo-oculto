import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { main, randomSeed, USAGE } from "../src/main.ts";
import { listSelections } from "../src/selection.ts";
import { createFakeProvider } from "./fake-provider.ts";
import { harness, SENTINEL_KEY, tempDir } from "./helpers.ts";

describe("iamigo", () => {
  for (const argv of [[], ["--help"], ["help"]]) {
    it(`"${argv.join(" ")}" mostra o uso e sai com 0`, async () => {
      const h = harness({});
      expect(await main(argv, h.deps)).toBe(0);
      expect(h.stdout()).toBe(`${USAGE}\n`);
    });
  }

  it("erro inesperado: sai com 1, sem rejeitar e sem vazar a chave", async () => {
    const h = harness({ provider: createFakeProvider() });
    h.deps.randomSeed = () => {
      throw new Error(`EACCES perto de ${SENTINEL_KEY}`);
    };
    expect(await main(["generate", "--participants", "3"], h.deps)).toBe(1);
    expect(h.stderr()).toBe("Erro inesperado: EACCES perto de [chave omitida]\n");
    expect(h.stdout()).toBe("");
    expect(h.files()).toEqual([]);
  });

  it("comando desconhecido sai com 2", async () => {
    const h = harness({});
    expect(await main(["publicar"], h.deps)).toBe(2);
    expect(h.stderr()).toContain("Comando desconhecido: publicar");
  });

  it("generate --help mostra as opções em português", async () => {
    const h = harness({ env: {} });
    expect(await main(["generate", "--help"], h.deps)).toBe(0);
    for (const flag of [
      "--selection",
      "--participants",
      "--seed",
      "--out",
      "--id",
      "--list-selections",
      "--quiet",
    ])
      expect(h.stdout()).toContain(flag);
    expect(h.stdout()).toContain("OPENCODE_API_KEY");
  });

  it("generate --list-selections lista as seleções sem pedir chave", async () => {
    const h = harness({ env: {} });
    expect(await main(["generate", "--list-selections"], h.deps)).toBe(0);
    expect(h.stdout()).toBe("classica-8\nclassica-8-lite\nfesta-12\nfesta-12-lite\n");
    expect(h.providerKeys).toEqual([]);
  });

  it("listSelections lê só os .yaml com id válido, em ordem", () => {
    const dir = tempDir();
    mkdirSync(join(dir, "selections"));
    for (const name of ["zeta.yaml", "alfa.yaml", "Ruim.yaml", "notas.txt"])
      writeFileSync(join(dir, "selections", name), "");
    expect(listSelections(dir)).toEqual(["alfa", "zeta"]);
    expect(listSelections(join(dir, "nao-existe"))).toEqual([]);
  });

  it("randomSeed devolve 8 caracteres hexadecimais", () => {
    expect(randomSeed()).toMatch(/^[0-9a-f]{8}$/);
    expect(randomSeed()).not.toBe(randomSeed());
  });
});
