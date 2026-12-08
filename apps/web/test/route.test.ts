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
