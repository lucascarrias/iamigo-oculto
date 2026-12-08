import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { loadIndex, loadMatch } from "../src/data/load.ts";

const fixture = readFileSync(
  new URL("../../../fixtures/matches/prototipo.json", import.meta.url),
  "utf8",
);
const json = (body: string, status = 200) => new Response(body, { status });
const stub = (response: () => Promise<Response>) => vi.fn((_url: string) => response());

describe("loadIndex", () => {
  it("lê e valida o índice", async () => {
    const fetchFn = stub(async () => json('{"version":1,"matches":[]}'));
    const result = await loadIndex(fetchFn);
    expect(result).toEqual({ ok: true, value: { version: 1, matches: [] } });
    expect(fetchFn).toHaveBeenCalledWith("/matches/index.json");
  });

  it("404 vira erro http", async () => {
    const result = await loadIndex(stub(async () => json("", 404)));
    expect(result).toMatchObject({ ok: false, error: { kind: "http" } });
  });

  it("falha de rede vira erro network, sem lançar", async () => {
    const result = await loadIndex(
      stub(async () => {
        throw new TypeError("Failed to fetch");
      }),
    );
    expect(result).toMatchObject({ ok: false, error: { kind: "network" } });
  });

  it("JSON inválido vira erro parse", async () => {
    const result = await loadIndex(stub(async () => json("{não é json")));
    expect(result).toMatchObject({ ok: false, error: { kind: "parse" } });
  });

  it("fora do schema vira erro schema", async () => {
    const result = await loadIndex(stub(async () => json('{"version":2,"matches":[]}')));
    expect(result).toMatchObject({ ok: false, error: { kind: "schema" } });
  });

  it("mensagens de erro estão em pt-BR", async () => {
    const result = await loadIndex(stub(async () => json("", 500)));
    expect(!result.ok && result.error.message).toMatch(/erro 500/);
  });
});

describe("loadMatch", () => {
  it("lê e valida a partida", async () => {
    const fetchFn = stub(async () => json(fixture));
    const result = await loadMatch("prototipo", fetchFn);
    expect(result.ok && result.value.id).toBe("prototipo");
    expect(fetchFn).toHaveBeenCalledWith("/matches/prototipo.json");
  });

  it.each(["../x", "a/b", "A", "", "-a", "a?b", "a#b", "%2e%2e", "a b"])(
    "id %j é recusado sem chamar fetch",
    async (id) => {
      const fetchFn = stub(async () => json(fixture));
      const result = await loadMatch(id, fetchFn);
      expect(result).toMatchObject({ ok: false });
      expect(fetchFn).not.toHaveBeenCalled();
    },
  );

  it("404, rede, JSON e schema", async () => {
    expect(
      await loadMatch(
        "x",
        stub(async () => json("", 404)),
      ),
    ).toMatchObject({
      error: { kind: "http" },
    });
    expect(
      await loadMatch(
        "x",
        stub(async () => {
          throw new Error("offline");
        }),
      ),
    ).toMatchObject({ error: { kind: "network" } });
    expect(
      await loadMatch(
        "x",
        stub(async () => json("<html>")),
      ),
    ).toMatchObject({
      error: { kind: "parse" },
    });
    expect(
      await loadMatch(
        "x",
        stub(async () => json("{}")),
      ),
    ).toMatchObject({
      error: { kind: "schema" },
    });
  });
});
