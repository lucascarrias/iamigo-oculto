import { describe, expect, it } from "vitest";
import { parseHash } from "../src/route.ts";

describe("parseHash", () => {
  it.each([
    ["", { kind: "list" }],
    ["#/", { kind: "list" }],
    ["#/p/abc", { kind: "player", id: "abc" }],
    ["#/p/a%20b", { kind: "player", id: "a b" }],
    ["#/p/%E0", { kind: "list" }],
    ["#/p/", { kind: "list" }],
  ])("%j", (hash, expected) => {
    expect(parseHash(hash)).toEqual(expected);
  });
});

describe("parseHash: galeria do palco (só em desenvolvimento)", () => {
  it.each([
    ["#/dev/stage/prototipo/5", { kind: "dev-stage", id: "prototipo", beat: 5 }],
    ["#/dev/stage/prototipo", { kind: "dev-stage", id: "prototipo", beat: 0 }],
    ["#/dev/stage/%E0/1", { kind: "list" }],
    ["#/dev/stage/x/abc", { kind: "list" }],
  ])("dev: %j", (hash, expected) => {
    expect(parseHash(hash, true)).toEqual(expected);
  });

  it("fora do desenvolvimento a rota não existe", () => {
    expect(parseHash("#/dev/stage/prototipo/5", false)).toEqual({ kind: "list" });
  });
});
