// @vitest-environment happy-dom
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Narration } from "../src/components/Narration.tsx";
import { ANNOUNCE_GAP_MS } from "../src/hooks/useAnnouncement.ts";
import { BEAT_DELAY_MS } from "../src/scene/timing.ts";

// Política da região aria-live da narração (useAnnouncement.ts), com relógio falso.

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function setup(text: string) {
  const view = render(<Narration text={text} />);
  const live = () => document.querySelector("[aria-live]")?.textContent;
  const visible = () => document.querySelector(".narracao")?.textContent;
  // Cada mudança de texto da região (o que o leitor de tela anunciaria).
  const announced: string[] = [];
  const observer = new MutationObserver(() => announced.push(live() ?? ""));
  observer.observe(document.querySelector("[aria-live]") as Node, {
    childList: true,
    characterData: true,
    subtree: true,
  });
  const change = (next: string) => view.rerender(<Narration text={next} />);
  const wait = (ms: number) =>
    act(() => {
      vi.advanceTimersByTime(ms);
    });
  return { live, visible, announced, change, wait };
}

const flush = () => act(async () => {});

describe("região aria-live da narração", () => {
  it("texto inicial já está na região (lido na leitura normal, sem anúncio)", async () => {
    const page = setup("A");
    await flush();
    expect(page.live()).toBe("A");
    expect(page.announced).toEqual([]);
  });

  it("passo manual isolado: anuncia na hora", async () => {
    const page = setup("A");
    page.wait(2000);
    page.change("B");
    await flush();
    expect(page.live()).toBe("B");
    expect(page.visible()).toBe("B");
  });

  it("passos rápidos: a parte visível acompanha, a região anuncia só o último", async () => {
    const page = setup("A");
    page.wait(2000);
    page.change("B"); // isolado: na hora
    for (const [i, text] of ["C", "D", "E", "F"].entries()) {
      page.wait(100 + i * 10);
      page.change(text);
      expect(page.visible()).toBe(text);
    }
    await flush();
    expect(page.live()).toBe("B");
    page.wait(ANNOUNCE_GAP_MS - 1);
    expect(page.live()).toBe("B");
    page.wait(1);
    expect(page.live()).toBe("F");
    page.wait(5000);
    await flush();
    // B na hora, F no fim; C, D e E nunca entraram na região.
    expect(page.announced.filter((t, i, all) => t !== all[i - 1])).toEqual(["B", "F"]);
  });

  it("reprodução automática: cada passo é anunciado na hora (o passo mais curto dura mais que a espera)", async () => {
    const shortest = Math.min(...Object.values(BEAT_DELAY_MS).filter((ms) => ms > 0));
    expect(shortest).toBeGreaterThan(ANNOUNCE_GAP_MS);
    const page = setup("passo 0");
    for (let i = 1; i <= 6; i++) {
      page.wait(shortest);
      page.change(`passo ${i}`);
      await flush();
      expect(page.live()).toBe(`passo ${i}`);
    }
  });

  it("desmontar no meio da espera não anuncia nada depois", async () => {
    const page = setup("A");
    page.wait(2000);
    page.change("B");
    page.wait(50);
    page.change("C");
    cleanup();
    expect(() => page.wait(ANNOUNCE_GAP_MS * 2)).not.toThrow();
  });
});
