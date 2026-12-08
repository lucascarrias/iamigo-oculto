import { readFileSync } from "node:fs";
import { type Match, parseMatch } from "@iamigo/engine";

// Partidas de teste de fixtures/matches, validadas pela engine.
export const FIXTURE_NAMES = ["prototipo", "llm-classica-8", "llm-test-3"] as const;
export type FixtureName = (typeof FIXTURE_NAMES)[number];

const root = new URL("../../../fixtures/matches/", import.meta.url);

export function loadFixture(name: FixtureName): Match {
  return parseMatch(JSON.parse(readFileSync(new URL(`${name}.json`, root), "utf8")));
}
