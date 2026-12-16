// @vitest-environment happy-dom
import { parseMatch } from "@iamigo/engine";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import fixture from "../../../fixtures/matches/prototipo.json?raw";
import { Controls } from "../src/components/Controls.tsx";
import { MatchPage } from "../src/components/MatchPage.tsx";
import { SPEED_STORAGE_KEY } from "../src/player/speed.ts";
import { buildBeats } from "../src/scene/beats.ts";
import { sceneAt } from "../src/scene/scene.ts";

afterEach(cleanup);

function renderControls(props: Partial<Parameters<typeof Controls>[0]> = {}) {
  const handlers = { next: vi.fn(), prev: vi.fn(), toggle: vi.fn(), cycleSpeed: vi.fn() };
  const all = {
    index: 2,
    total: 10,
    playing: false,
    speed: 1 as const,
    atStart: false,
    atEnd: false,
    ...handlers,
    ...props,
  };
  render(<Controls {...all} />);
  return handlers;
}

const button = (name: string) => screen.getByRole("button", { name }) as HTMLButtonElement;
const key = (target: EventTarget, init: KeyboardEventInit) => {
  const event = new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init });
  act(() => {
    target.dispatchEvent(event);
  });
  return event;
};

describe("Controls", () => {
  it("tem nomes acessíveis em pt-BR e chama as ações", () => {
    const handlers = renderControls();
    fireEvent.click(button("Voltar"));
    fireEvent.click(button("Reproduzir"));
    fireEvent.click(button("Avançar"));
    expect(handlers.prev).toHaveBeenCalledOnce();
    expect(handlers.toggle).toHaveBeenCalledOnce();
    expect(handlers.next).toHaveBeenCalledOnce();
  });

  it("mostra Pausar enquanto reproduz", () => {
    renderControls({ playing: true });
    expect(button("Pausar")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Reproduzir" })).toBeNull();
  });

  it("desabilita voltar no início e avançar no fim", () => {
    renderControls({ index: 0, atStart: true });
    expect(button("Voltar").disabled).toBe(true);
    expect(button("Avançar").disabled).toBe(false);
    cleanup();
    renderControls({ index: 9, atEnd: true });
    expect(button("Voltar").disabled).toBe(false);
    expect(button("Avançar").disabled).toBe(true);
    // No fim o play continua ativo: recomeça a partida.
    expect(button("Reproduzir").disabled).toBe(false);
  });

  it("barra de progresso acessível com o passo atual", () => {
    renderControls({ index: 2, total: 10 });
    const bar = screen.getByRole("progressbar", { name: "Progresso da partida" });
    expect(bar.getAttribute("aria-valuenow")).toBe("3");
    expect(bar.getAttribute("aria-valuemin")).toBe("1");
    expect(bar.getAttribute("aria-valuemax")).toBe("10");
    expect(bar.getAttribute("aria-valuetext")).toBe("passo 3 de 10");
    expect((bar.firstElementChild as HTMLElement).style.width).toBe("30%");
  });

  it("teclado: Espaço alterna sem rolar, setas andam um passo", () => {
    const handlers = renderControls();
    const space = key(document.body, { key: " ", code: "Space" });
    expect(handlers.toggle).toHaveBeenCalledOnce();
    expect(space.defaultPrevented).toBe(true);
    key(document.body, { key: "ArrowRight" });
    key(document.body, { key: "ArrowLeft" });
    expect(handlers.next).toHaveBeenCalledOnce();
    expect(handlers.prev).toHaveBeenCalledOnce();
  });

  it("teclado: ignora atalhos com foco em campo de texto e com modificadores", () => {
    const handlers = renderControls();
    const input = document.createElement("input");
    document.body.append(input);
    const space = key(input, { key: " ", code: "Space" });
    key(input, { key: "ArrowRight" });
    key(document.body, { key: "ArrowLeft", altKey: true });
    expect(space.defaultPrevented).toBe(false);
    expect(handlers.toggle).not.toHaveBeenCalled();
    expect(handlers.next).not.toHaveBeenCalled();
    expect(handlers.prev).not.toHaveBeenCalled();
    input.remove();
  });

  it("Espaço num botão fica com o próprio botão (sem alternar duas vezes)", () => {
    const handlers = renderControls();
    key(button("Avançar"), { key: " ", code: "Space" });
    expect(handlers.toggle).not.toHaveBeenCalled();
  });

  it("botões usam as classes de tamanho (medidas checadas em tokens.test.ts)", () => {
    renderControls();
    expect(button("Voltar").classList.contains("ctrl-step")).toBe(true);
    expect(button("Avançar").classList.contains("ctrl-step")).toBe(true);
    expect(button("Reproduzir").classList.contains("ctrl-play")).toBe(true);
    expect(button("Velocidade: 1×").classList.contains("ctrl-speed")).toBe(true);
  });

  it("pílula da velocidade: texto visível dentro do nome acessível, clique alterna", () => {
    const handlers = renderControls({ speed: 1.5 });
    const speed = button("Velocidade: 1,5×");
    expect(speed.textContent).toBe("1,5×");
    expect(speed.disabled).toBe(false);
    fireEvent.click(speed);
    expect(handlers.cycleSpeed).toHaveBeenCalledOnce();
    expect(handlers.toggle).not.toHaveBeenCalled();
    cleanup();
    renderControls({ speed: 0.5 });
    expect(button("Velocidade: 0,5×").textContent).toBe("0,5×");
  });

  it("a velocidade vem depois de avançar na ordem do Tab", () => {
    renderControls();
    const names = screen.getAllByRole("button").map((b) => b.getAttribute("aria-label"));
    expect(names).toEqual(["Voltar", "Reproduzir", "Avançar", "Velocidade: 1×"]);
  });

  it("os atalhos de teclado continuam e não mexem na velocidade", () => {
    const handlers = renderControls();
    key(document.body, { key: " ", code: "Space" });
    key(document.body, { key: "ArrowRight" });
    expect(handlers.toggle).toHaveBeenCalledOnce();
    expect(handlers.next).toHaveBeenCalledOnce();
    expect(handlers.cycleSpeed).not.toHaveBeenCalled();
  });
});

describe("MatchPage com controles", () => {
  const match = parseMatch(JSON.parse(fixture));
  const beats = buildBeats(match);
  const narrationAt = (index: number) => sceneAt(match, index).narration;
  const json = (body: string) => new Response(body, { status: 200 });

  async function open() {
    render(<MatchPage id="prototipo" fetchFn={async () => json(fixture)} />);
    await screen.findByRole("list", { name: "Assentos" });
    return { live: () => document.querySelector("[aria-live='polite']") as HTMLElement };
  }

  it("mostra a narração do primeiro passo numa região aria-live, sem alvo nem turno", async () => {
    const page = await open();
    expect(page.live().textContent).toBe(narrationAt(0));
    expect(sceneAt(match, 0).target).toBeNull();
    // Nenhum nome aparece no primeiro passo fora dos assentos (que mostram todos os nomes):
    // nem alvo nem apresentador, nem balões.
    const palco = document.querySelector(".palco")?.cloneNode(true) as HTMLElement;
    palco.querySelector(".stage__seats")?.remove();
    const shown = `${palco.textContent}${page.live().textContent}`;
    for (const participant of match.participants) expect(shown).not.toContain(participant.name);
    expect(document.querySelector("[data-state='presenter']")).toBeNull();
    expect(document.querySelector(".turno")).toBeNull();
    expect(button("Voltar").disabled).toBe(true);
    expect(screen.getByRole("progressbar").getAttribute("aria-valuetext")).toBe(
      `passo 1 de ${beats.length}`,
    );
  });

  it("avançar e voltar trocam a narração, o passo e o turno do topo", async () => {
    const page = await open();
    const walk = beats.findIndex((beat) => beat.kind === "walk");
    for (let i = 0; i < walk; i++) fireEvent.click(button("Avançar"));
    // A narração visível muda na hora; a região aria-live anuncia só o último dos cliques
    // seguidos (política em useAnnouncement.ts, testada com relógio falso em a11y-live.test.tsx).
    expect(document.querySelector(".narracao")?.textContent).toBe(narrationAt(walk));
    await waitFor(() => expect(page.live().textContent).toBe(narrationAt(walk)));
    expect(document.querySelector(".stage")?.getAttribute("data-kind")).toBe("walk");
    expect(document.querySelector(".turno")?.textContent).toBe(
      `Turno 1/${match.participants.length}`,
    );
    key(document.body, { key: "ArrowLeft" });
    await waitFor(() => expect(page.live().textContent).toBe(narrationAt(walk - 1)));
  });

  it("a pílula da velocidade troca o rótulo e salva no localStorage", async () => {
    localStorage.removeItem(SPEED_STORAGE_KEY);
    try {
      await open();
      fireEvent.click(button("Velocidade: 1×"));
      expect(button("Velocidade: 1,5×")).toBeTruthy();
      expect(localStorage.getItem(SPEED_STORAGE_KEY)).toBe("1.5");
      cleanup();
      // Outra partida (ou recarregar) começa na velocidade salva.
      await open();
      expect(button("Velocidade: 1,5×")).toBeTruthy();
    } finally {
      localStorage.removeItem(SPEED_STORAGE_KEY);
    }
  });

  it("no último passo avançar fica desabilitado", async () => {
    await open();
    for (let i = 0; i < beats.length + 2; i++) key(document.body, { key: "ArrowRight" });
    expect(button("Avançar").disabled).toBe(true);
    expect(screen.getByRole("progressbar").getAttribute("aria-valuenow")).toBe(
      String(beats.length),
    );
  });
});
