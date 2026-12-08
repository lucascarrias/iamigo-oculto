// @vitest-environment happy-dom
import { parseMatch } from "@iamigo/engine";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import prototipo from "../../../fixtures/matches/prototipo.json?raw";
import { MatchPage } from "../src/components/MatchPage.tsx";
import { buildBeats } from "../src/scene/beats.ts";
import { sceneAt } from "../src/scene/scene.ts";

// Integração: a página da partida mostra o palco de verdade (M5-04 + M5-05), passo a passo.
afterEach(cleanup);

const match = parseMatch(JSON.parse(prototipo));
const beats = buildBeats(match);

async function open() {
  render(<MatchPage id="prototipo" fetchFn={async () => new Response(prototipo)} />);
  return screen.findByRole("list", { name: "Assentos" });
}

const next = () => fireEvent.click(screen.getByRole("button", { name: "Avançar" }));

// Presentes (nome e linha) entregues depois do passo: segredo naquele passo.
function giftSecretsAt(index: number): string[] {
  const toSeq = beats[index]?.toSeq ?? -1;
  const deliveredAt = new Map(
    match.events.flatMap((e) => (e.type === "gift_delivered" ? [[e.from, e.seq] as const] : [])),
  );
  return match.events.flatMap((e) =>
    e.type === "gift_chosen" && (deliveredAt.get(e.by) ?? Number.POSITIVE_INFINITY) > toSeq
      ? [e.gift.name, e.gift.line]
      : [],
  );
}

describe("MatchPage com o palco", () => {
  it("mostra o palco com os 8 assentos e o link de volta", async () => {
    const seats = await open();
    expect(within(seats).getAllByRole("listitem")).toHaveLength(8);
    expect(document.querySelector("[data-slot='palco'] .stage")).not.toBeNull();
    const back = screen.getByRole("link", { name: "Voltar para a lista" });
    expect(back.getAttribute("href")).toBe("#/");
    // No topo, antes do logo, e nada sobre o palco além do próprio palco.
    expect(back.closest(".topo")).not.toBeNull();
    expect(back.classList.contains("voltar")).toBe(true);
    expect(back.compareDocumentPosition(document.querySelector(".logo") as Node)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
    const palco = document.querySelector("[data-slot='palco']") as HTMLElement;
    expect(palco.children).toHaveLength(1);
    expect(palco.firstElementChild?.classList.contains("stage")).toBe(true);
    expect(within(palco).queryByRole("link")).toBeNull();
  });

  it("no passo 0: sem destaque de alvo, sem balões, sem acerto/erro", async () => {
    await open();
    expect(document.querySelector(".stage")?.getAttribute("data-kind")).toBe("intro");
    expect(document.querySelectorAll(".avatar--target")).toHaveLength(0);
    expect(document.querySelector("[data-balloon]")).toBeNull();
    expect(document.querySelectorAll("[data-mini]")).toHaveLength(0);
    expect(document.querySelectorAll("[data-result]")).toHaveLength(0);
  });

  it("na revelação o alvo fica em destaque, e só a partir dela", async () => {
    await open();
    const reveal = beats.findIndex((beat) => beat.kind === "reveal");
    for (let i = 0; i < reveal; i++) {
      expect(document.querySelectorAll(".avatar--target"), `passo ${i}`).toHaveLength(0);
      next();
    }
    const target = sceneAt(match, reveal).target as string;
    const highlighted = document.querySelectorAll(".avatar--target");
    expect(highlighted).toHaveLength(1);
    expect(highlighted[0]?.closest("[data-seat]")?.getAttribute("data-seat")).toBe(target);
  });

  it("o texto de um presente nunca aparece antes do passo em que é entregue", async () => {
    await open();
    for (let i = 0; i < beats.length; i++) {
      const text = document.body.textContent ?? "";
      for (const secret of giftSecretsAt(i))
        expect(text.includes(secret), `passo ${i}: "${secret}"`).toBe(false);
      if (beats[i]?.kind === "gift") {
        const balloon = sceneAt(match, i).mainBalloon;
        expect(balloon?.kind).toBe("gift");
        expect(text).toContain(balloon?.text);
      }
      if (i < beats.length - 1) next();
    }
  });
});
