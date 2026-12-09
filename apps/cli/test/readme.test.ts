import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { main } from "../src/main.ts";
import { harness } from "./helpers.ts";

// O README documenta comandos e flags do CLI: cada `pnpm iamigo <cmd>` e cada `--flag`
// citados nele precisam existir na ajuda do comando.
const readme = readFileSync(new URL("../../../README.md", import.meta.url), "utf8");

function mentions(): Map<string, Set<string>> {
  const result = new Map<string, Set<string>>();
  for (const [, command, rest = ""] of readme.matchAll(/pnpm iamigo (\w+)([^\n]*)/g)) {
    const flags = result.get(command as string) ?? new Set<string>();
    for (const [flag] of rest.matchAll(/--[a-z][a-z-]*/g)) flags.add(flag);
    result.set(command as string, flags);
  }
  // Flags da tabela de opções: só a do `generate` (a única tabela de flags do README).
  const table = result.get("generate") ?? new Set<string>();
  const generateSection = readme.split(/^### Gerar uma partida$/m)[1]?.split(/^### /m)[0] ?? "";
  for (const [, flag] of generateSection.matchAll(/^\| `(--[a-z][a-z-]*)/gm)) {
    table.add(flag as string);
  }
  result.set("generate", table);
  return result;
}

describe("README: comandos do CLI", () => {
  for (const [command, flags] of mentions()) {
    it(`"${command}" e suas flags existem na ajuda`, async () => {
      const h = harness({});
      expect(await main([command, "--help"], h.deps)).toBe(0);
      for (const flag of flags) expect(h.stdout()).toMatch(new RegExp(`${flag}(?![a-z-])`));
    });
  }
});
