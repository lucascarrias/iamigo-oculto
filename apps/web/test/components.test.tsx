// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import fixture from "../../../fixtures/matches/prototipo.json?raw";
import { App } from "../src/App.tsx";
import { MatchList } from "../src/components/MatchList.tsx";
import { MatchPage } from "../src/components/MatchPage.tsx";

afterEach(cleanup);

const json = (body: string, status = 200) => new Response(body, { status });
const index = {
  version: 1,
  matches: [
    {
      id: "partida-1",
      createdAt: "2026-12-24T21:00:00.000Z",
      participants: [
        { id: "a", name: "Alfa", color: "#F3CF63" },
        { id: "b", name: "Beta" },
      ],
    },
  ],
};

describe("MatchList", () => {
  it("mostra carregando e depois as partidas, com data em pt-BR e link", async () => {
    const fetchFn = vi.fn(async () => json(JSON.stringify(index)));
    render(<MatchList fetchFn={fetchFn} />);
    expect(screen.getByRole("status").textContent).toMatch(/Carregando/);
    const link = await screen.findByRole("link", { name: /Alfa/ });
    expect(link.getAttribute("href")).toBe("#/p/partida-1");
    expect(link.textContent).toContain("24 de dezembro de 2026");
    const chip = screen.getByText("Alfa");
    expect((chip as HTMLElement).style.backgroundColor).not.toBe("");
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("mostra o estado vazio", async () => {
    render(<MatchList fetchFn={async () => json('{"version":1,"matches":[]}')} />);
    expect(await screen.findByText(/Nenhuma partida publicada/)).toBeTruthy();
  });

  it("mostra erro em pt-BR e tenta de novo", async () => {
    const fetchFn = vi
      .fn<() => Promise<Response>>()
      .mockResolvedValueOnce(json("", 500))
      .mockResolvedValueOnce(json(JSON.stringify(index)));
    render(<MatchList fetchFn={fetchFn} />);
    expect((await screen.findByRole("alert")).textContent).toMatch(/erro 500/);
    fireEvent.click(screen.getByRole("button", { name: "Tentar de novo" }));
    expect(await screen.findByRole("link", { name: /Alfa/ })).toBeTruthy();
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });
});

describe("MatchPage", () => {
  it("carrega a partida e mostra o primeiro passo com link de volta", async () => {
    render(<MatchPage id="prototipo" fetchFn={async () => json(fixture)} />);
    await screen.findByRole("list", { name: "Assentos" });
    expect(document.querySelector(".stage")?.getAttribute("data-kind")).toBe("intro");
    expect(screen.getByRole("link", { name: "Voltar para a lista" }).getAttribute("href")).toBe(
      "#/",
    );
  });

  it("mostra erro em pt-BR quando a partida não existe", async () => {
    render(<MatchPage id="nada" fetchFn={async () => json("", 404)} />);
    expect((await screen.findByRole("alert")).textContent).toMatch(/Não encontramos a partida/);
    expect(screen.getByRole("button", { name: "Tentar de novo" })).toBeTruthy();
  });

  it("id inválido não chama fetch e mostra erro", async () => {
    const fetchFn = vi.fn(async () => json(fixture));
    render(<MatchPage id="../x" fetchFn={fetchFn} />);
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Tentar de novo" })).toBeNull();
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("trocar de partida não mostra o conteúdo da anterior", async () => {
    const other = fixture.replace('"id": "prototipo"', '"id": "outra"');
    vi.stubGlobal("fetch", async (url: string) =>
      json(url.endsWith("outra.json") ? other : fixture),
    );
    render(<App />);
    window.location.hash = "#/p/prototipo";
    fireEvent(window, new HashChangeEvent("hashchange"));
    expect(await screen.findByRole("list", { name: "Assentos" })).toBeTruthy();
    window.location.hash = "#/p/outra";
    fireEvent(window, new HashChangeEvent("hashchange"));
    expect(screen.queryByRole("list", { name: "Assentos" })).toBeNull();
    expect(screen.getByRole("status").textContent).toMatch(/Carregando/);
    vi.unstubAllGlobals();
  });
});
