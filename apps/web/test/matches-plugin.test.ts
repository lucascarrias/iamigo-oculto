import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseMatchIndex } from "@iamigo/engine";
import { describe, expect, it } from "vitest";
import { buildDevIndex } from "../scripts/matches-plugin.ts";

const fixtures = new URL("../../../fixtures/matches", import.meta.url).pathname;

describe("buildDevIndex", () => {
  it("gera um índice válido a partir das fixtures reais", () => {
    const index = parseMatchIndex(JSON.parse(buildDevIndex(fixtures)));
    expect(index.matches.map((m) => m.id).sort()).toEqual([
      "llm-classica-8",
      "llm-test-3",
      "prototipo",
    ]);
    const dates = index.matches.map((m) => m.createdAt);
    expect(dates).toEqual([...dates].sort().reverse());
  });

  it("ordena da mais nova para a mais antiga e ignora index.json", () => {
    const dir = mkdtempSync(join(tmpdir(), "matches-"));
    mkdirSync(dir, { recursive: true });
    const write = (id: string, createdAt: string) =>
      writeFileSync(
        join(dir, `${id}.json`),
        JSON.stringify({ id, createdAt, participants: [{ id: "a", name: "A", extra: 1 }] }),
      );
    write("velha", "2026-01-01T00:00:00.000Z");
    write("nova", "2026-06-01T00:00:00.000Z");
    writeFileSync(join(dir, "index.json"), "{}");
    const index = parseMatchIndex(JSON.parse(buildDevIndex(dir)));
    expect(index.matches.map((m) => m.id)).toEqual(["nova", "velha"]);
  });
});
