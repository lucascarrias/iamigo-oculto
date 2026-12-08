import { fileURLToPath } from "node:url";
import { build, type Rolldown } from "vite";
import { describe, expect, it } from "vitest";

const root = fileURLToPath(new URL("../", import.meta.url));

// A galeria do palco é só de desenvolvimento: nada dela pode chegar ao bundle de produção.
describe("build de produção", () => {
  it("não contém a galeria do palco", async () => {
    // O Vitest roda com NODE_ENV=test, o que deixaria import.meta.env.DEV verdadeiro no build.
    const previous = process.env.NODE_ENV;
    process.env.NODE_ENV = "production";
    const result = await build({
      root,
      configFile: fileURLToPath(new URL("../vite.config.ts", import.meta.url)),
      logLevel: "silent",
      mode: "production",
      build: { write: false },
    }).finally(() => {
      process.env.NODE_ENV = previous;
    });
    const outputs = (Array.isArray(result) ? result : [result]) as Rolldown.RolldownOutput[];
    const code = outputs
      .flatMap((output) => output.output)
      .map((file) => (file.type === "chunk" ? file.code : ""))
      .join("\n");
    expect(code.length).toBeGreaterThan(1000);
    expect(code).toContain("Carregando partida");
    for (const marker of ["dev-beat", "dev/stage", "dev-stage", "StageGallery"])
      expect(code).not.toContain(marker);
  }, 60_000);
});
