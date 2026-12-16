// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fixture from "../../../fixtures/matches/prototipo.json?raw";
import indexHtml from "../index.html?raw";
import { App } from "../src/App.tsx";
import { Controls, SHORTCUTS_HELP } from "../src/components/Controls.tsx";
import { TOUCH_TARGETS } from "./touch-targets.ts";

// Acessibilidade no DOM (M5-09): ordem de tabulação, atalhos, marcos, títulos, nomes acessíveis,
// ids únicos, cobertura dos alvos de toque. Sem dependência nova: asserções diretas no DOM (happy-dom).

const index = {
  version: 1,
  matches: [
    {
      id: "prototipo",
      createdAt: "2026-12-24T21:00:00.000Z",
      participants: [
        { id: "a", name: "Alfa", color: "#F3CF63" },
        { id: "b", name: "Beta" },
      ],
    },
  ],
};

beforeEach(() => {
  // Viewport mobile: o painel do placar só existe abaixo do breakpoint do desktop.
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
  vi.stubGlobal(
    "fetch",
    async (url: string) =>
      new Response(url.endsWith("index.json") ? JSON.stringify(index) : fixture),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.location.hash = "";
  document.title = "";
});

// Depois que a lista aparece, ainda espera os efeitos (o atalho de teclado é ligado num
// useEffect): sem isso, com a máquina carregada, a tecla chegava antes do ouvinte.
const settle = () => act(async () => {});

async function openPlayer() {
  window.location.hash = "#/p/prototipo";
  render(<App />);
  await screen.findByRole("list", { name: "Assentos" });
  await settle();
}

async function openList() {
  window.location.hash = "#/";
  render(<App />);
  await screen.findByRole("link", { name: /Alfa/ });
  await settle();
}

const key = (target: EventTarget, init: KeyboardEventInit) => {
  const event = new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init });
  act(() => {
    target.dispatchEvent(event);
  });
  return event;
};

// Nome acessível simplificado: aria-label, aria-labelledby ou o texto.
function nameOf(el: Element): string {
  const label = el.getAttribute("aria-label");
  if (label) return label;
  const by = el.getAttribute("aria-labelledby");
  if (by) return document.getElementById(by)?.textContent?.trim() ?? "";
  return el.textContent?.replace(/\s+/g, " ").trim() ?? "";
}

// Sem tabindex positivo, a ordem do Tab é a ordem do DOM.
function tabbables(root: ParentNode = document): HTMLElement[] {
  return Array.from(
    root.querySelectorAll<HTMLElement>(
      "a[href], button:not([disabled]), input, select, textarea, [tabindex]",
    ),
  ).filter((el) => el.tabIndex >= 0 && !el.closest("[aria-hidden='true']"));
}

const progress = () => screen.getByRole("progressbar").getAttribute("aria-valuenow");

describe("teclado", () => {
  it("ordem de tabulação do player: pular, topo, controles; o palco não tem paradas", async () => {
    await openPlayer();
    expect(
      document.querySelectorAll("[tabindex]:not([tabindex='-1']):not([tabindex='0'])"),
    ).toHaveLength(0);
    expect(tabbables().map(nameOf)).toEqual([
      "Ir para o conteúdo",
      "Voltar para a lista",
      "IAmigo Oculto",
      "Placar",
      // "Voltar" começa desabilitado no primeiro passo.
      "Reproduzir",
      "Avançar",
      "Velocidade: 1×",
    ]);
    expect(tabbables(document.querySelector(".palco") as HTMLElement)).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "Avançar" }));
    expect(tabbables().map(nameOf).slice(-4)).toEqual([
      "Voltar",
      "Reproduzir",
      "Avançar",
      "Velocidade: 1×",
    ]);
  });

  it("ordem de tabulação da lista: pular, uma parada por partida", async () => {
    await openList();
    expect(tabbables().map(nameOf)).toEqual([
      "Ir para o conteúdo",
      "24 de dezembro de 2026: Alfa e Beta",
    ]);
  });

  it("'Ir para o conteúdo' leva o foco ao main sem trocar a rota", async () => {
    await openPlayer();
    const skip = screen.getByRole("link", { name: "Ir para o conteúdo" });
    expect(tabbables()[0]).toBe(skip);
    const click = new MouseEvent("click", { bubbles: true, cancelable: true });
    act(() => {
      skip.dispatchEvent(click);
    });
    expect(click.defaultPrevented).toBe(true);
    expect(window.location.hash).toBe("#/p/prototipo");
    expect(document.activeElement).toBe(screen.getByRole("main"));
  });

  it("Espaço segurado alterna uma vez só (event.repeat), sem rolar a página", () => {
    const toggle = vi.fn();
    render(
      <Controls
        index={1}
        total={5}
        playing={false}
        atStart={false}
        atEnd={false}
        speed={1}
        cycleSpeed={() => {}}
        next={() => {}}
        prev={() => {}}
        toggle={toggle}
      />,
    );
    key(document.body, { key: " ", code: "Space" });
    for (let i = 0; i < 5; i++) {
      const held = key(document.body, { key: " ", code: "Space", repeat: true });
      expect(held.defaultPrevented).toBe(true);
    }
    expect(toggle).toHaveBeenCalledOnce();
    key(document.body, { key: " ", code: "Space" });
    expect(toggle).toHaveBeenCalledTimes(2);
  });

  it("setas andam um passo no player", async () => {
    await openPlayer();
    key(document.body, { key: "ArrowRight" });
    key(document.body, { key: "ArrowRight" });
    expect(progress()).toBe("3");
    key(document.body, { key: "ArrowLeft" });
    expect(progress()).toBe("2");
  });

  it("com o placar aberto os atalhos não mexem no player; Esc fecha e devolve o foco", async () => {
    await openPlayer();
    const button = screen.getByRole("button", { name: "Placar" });
    fireEvent.click(button);
    const dialog = screen.getByRole("dialog", { name: "Placar de detetives" });
    key(dialog, { key: "ArrowRight" });
    key(dialog, { key: " ", code: "Space" });
    expect(progress()).toBe("1");
    expect(screen.queryByRole("button", { name: "Pausar" })).toBeNull();
    // Dentro do painel o Tab gira entre os focáveis dele (só o Fechar).
    expect(tabbables(dialog).map(nameOf)).toEqual(["Fechar"]);
    key(document.activeElement ?? document.body, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(button);
    key(document.body, { key: "ArrowRight" });
    expect(progress()).toBe("2");
  });

  it("atalhos documentados: aria-keyshortcuts nos botões e texto de ajuda no grupo", () => {
    render(
      <Controls
        index={1}
        total={5}
        playing={false}
        atStart={false}
        atEnd={false}
        speed={1}
        cycleSpeed={() => {}}
        next={() => {}}
        prev={() => {}}
        toggle={() => {}}
      />,
    );
    const group = screen.getByRole("group", { name: "Controles da reprodução" });
    const help = document.getElementById(group.getAttribute("aria-describedby") ?? "");
    expect(help?.textContent).toBe(SHORTCUTS_HELP);
    expect(help?.classList.contains("sr-only")).toBe(true);
    const shortcut = (name: string) =>
      within(group).getByRole("button", { name }).getAttribute("aria-keyshortcuts");
    expect(shortcut("Voltar")).toBe("ArrowLeft");
    expect(shortcut("Reproduzir")).toBe("Space");
    expect(shortcut("Avançar")).toBe("ArrowRight");
  });
});

describe("semântica", () => {
  it("player: marcos, um h1, título do documento", async () => {
    await openPlayer();
    expect(screen.getByRole("banner")).toBeTruthy();
    const main = screen.getByRole("main");
    expect(main.id).toBe("conteudo");
    expect(main.tabIndex).toBe(-1);
    expect(screen.getByRole("contentinfo")).toBeTruthy();
    expect(within(main).getByRole("region", { name: "Palco" })).toBeTruthy();
    expect(within(main).getByRole("region", { name: "Narração" })).toBeTruthy();
    expect(screen.getByRole("group", { name: "Controles da reprodução" })).toBeTruthy();
    const h1 = screen.getAllByRole("heading", { level: 1 });
    expect(h1.map((h) => h.textContent)).toEqual(["Partida prototipo"]);
    expect(main.firstElementChild).toBe(h1[0]);
    expect(document.title).toBe("prototipo · IAmigo Oculto");
  });

  it("player carregando: mesmo h1 e mesmos marcos", async () => {
    vi.stubGlobal("fetch", () => new Promise<Response>(() => {}));
    window.location.hash = "#/p/prototipo";
    render(<App />);
    expect(screen.getByRole("status").textContent).toMatch(/Carregando/);
    expect(screen.getAllByRole("heading", { level: 1 }).map((h) => h.textContent)).toEqual([
      "Partida prototipo",
    ]);
    expect(screen.getByRole("main").id).toBe("conteudo");
  });

  it("lista: um h1 visível, lista de partidas, título do documento", async () => {
    await openList();
    const h1 = screen.getAllByRole("heading", { level: 1 });
    expect(h1.map((h) => h.textContent)).toEqual(["IAmigo Oculto"]);
    expect(screen.getByRole("main").id).toBe("conteudo");
    expect(within(screen.getByRole("main")).getAllByRole("listitem")).toHaveLength(1);
    expect(document.title).toBe("Partidas · IAmigo Oculto");
  });

  it("trocar de rota troca o título", async () => {
    await openList();
    window.location.hash = "#/p/prototipo";
    fireEvent(window, new HashChangeEvent("hashchange"));
    await screen.findByRole("list", { name: "Assentos" });
    expect(document.title).toBe("prototipo · IAmigo Oculto");
  });

  it("index.html em pt-BR", () => {
    expect(indexHtml).toMatch(/<html lang="pt-BR">/);
  });

  it("em todos os passos: ids únicos, imagens com alt, svgs escondidos ou nomeados, todo controle com nome", async () => {
    await openPlayer();
    const total = Number(screen.getByRole("progressbar").getAttribute("aria-valuemax"));
    for (let step = 1; step <= total; step++) {
      // Com o painel aberto em alguns passos, para conferir os ids do diálogo também.
      if (step % 10 === 0) fireEvent.click(screen.getByRole("button", { name: "Placar" }));
      const ids = Array.from(document.querySelectorAll("[id]")).map((el) => el.id);
      expect(new Set(ids).size, `passo ${step}`).toBe(ids.length);
      for (const ref of document.querySelectorAll(
        "[aria-labelledby], [aria-describedby], [aria-controls]",
      ))
        for (const attr of ["aria-labelledby", "aria-describedby", "aria-controls"]) {
          const id = ref.getAttribute(attr);
          if (id) expect(document.getElementById(id), `${attr}=${id}`).not.toBeNull();
        }
      for (const img of document.querySelectorAll("img"))
        expect(img.getAttribute("alt"), "img sem alt").not.toBeNull();
      for (const svg of document.querySelectorAll("svg")) {
        const hidden = svg.closest("[aria-hidden='true']") !== null;
        const named = svg.getAttribute("role") === "img" && !!svg.getAttribute("aria-label");
        expect(hidden || named, svg.outerHTML.slice(0, 80)).toBe(true);
      }
      for (const el of document.querySelectorAll("a[href], button"))
        expect(nameOf(el), el.outerHTML.slice(0, 80)).not.toBe("");
      // Assentos: lista rotulada; cada assento com nome (e estado) acessível.
      for (const seat of document.querySelectorAll(".stage__seats > li"))
        expect(seat.getAttribute("aria-label")).toMatch(/\S/);
      if (screen.queryByRole("dialog"))
        fireEvent.click(screen.getByRole("button", { name: "Fechar" }));
      if (step < total) fireEvent.click(screen.getByRole("button", { name: "Avançar" }));
    }
    expect(screen.getByRole("progressbar", { name: "Progresso da partida" })).toBeTruthy();
  });
});

describe("narração e balões no DOM", () => {
  it("uma única região aria-live, atômica e educada; o texto visível não é lido duas vezes", async () => {
    await openPlayer();
    const live = document.querySelectorAll("[aria-live]");
    expect(live).toHaveLength(1);
    const region = live[0] as HTMLElement;
    expect(region.getAttribute("aria-live")).toBe("polite");
    expect(region.getAttribute("aria-atomic")).toBe("true");
    expect(region.classList.contains("sr-only")).toBe(true);
    const visible = document.querySelector(".narracao") as HTMLElement;
    expect(visible.getAttribute("aria-hidden")).toBe("true");
    expect(visible.textContent).toBe(region.textContent);
  });

  it("o balão fica no palco, depois dos assentos e antes da narração, fora da região aria-live", async () => {
    await openPlayer();
    // Primeiro passo com balão principal.
    while (!document.querySelector("[data-balloon]"))
      fireEvent.click(screen.getByRole("button", { name: "Avançar" }));
    const balloon = document.querySelector("[data-balloon]") as HTMLElement;
    const seats = screen.getByRole("list", { name: "Assentos" });
    const live = document.querySelector("[aria-live]") as HTMLElement;
    expect(seats.compareDocumentPosition(balloon) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(balloon.compareDocumentPosition(live) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(balloon.closest("[aria-live], [aria-hidden='true']")).toBeNull();
    expect(live.contains(balloon)).toBe(false);
  });
});

describe("alvos de toque: todo controle renderizado tem medida conferida no CSS", () => {
  // O tamanho de cada entrada é conferido em a11y-targets.test.ts (o happy-dom não aplica CSS).
  function check(el: Element) {
    const known = TOUCH_TARGETS.filter((target) => el.matches(target.match));
    expect(known.length, `${el.outerHTML.slice(0, 80)} sem entrada em touch-targets.ts`).toBe(1);
  }

  it("player (com o painel aberto) e lista", async () => {
    await openPlayer();
    fireEvent.click(screen.getByRole("button", { name: "Avançar" }));
    fireEvent.click(screen.getByRole("button", { name: "Placar" }));
    const player = Array.from(document.querySelectorAll("a[href], button"));
    expect(player.length).toBeGreaterThanOrEqual(7);
    for (const el of player) check(el);
    cleanup();
    await openList();
    for (const el of document.querySelectorAll("a[href], button")) check(el);
  });

  it("botão 'Tentar de novo' do estado de erro", async () => {
    vi.stubGlobal("fetch", async () => new Response("", { status: 500 }));
    window.location.hash = "#/";
    render(<App />);
    check(await screen.findByRole("button", { name: "Tentar de novo" }));
  });
});
