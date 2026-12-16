// @vitest-environment happy-dom
import { type Match, parseMatch } from "@iamigo/engine";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import classica8 from "../../../fixtures/matches/llm-classica-8.json?raw";
import test3 from "../../../fixtures/matches/llm-test-3.json?raw";
import prototipo from "../../../fixtures/matches/prototipo.json?raw";
import StageGallery from "../src/dev/StageGallery.tsx";
import { buildBeats } from "../src/scene/beats.ts";
import { type Scene, sceneAt } from "../src/scene/scene.ts";
import { CENTER_ALONE, CENTER_PAIR, seatPositions } from "../src/stage/geometry.ts";
import { knownMascots, mascotUrl } from "../src/stage/mascots.ts";
import { seatLabel } from "../src/stage/Seat.tsx";
import { Stage, type StageProps, stageParticipants } from "../src/stage/Stage.tsx";

// Fixtures via ?raw: no happy-dom, `new URL(import.meta.url)` não é file:.
const FIXTURES = { prototipo, "llm-classica-8": classica8, "llm-test-3": test3 } as const;
const FIXTURE_NAMES = Object.keys(FIXTURES) as (keyof typeof FIXTURES)[];
const loadFixture = (name: keyof typeof FIXTURES): Match => parseMatch(JSON.parse(FIXTURES[name]));

afterEach(cleanup);

const match = loadFixture("prototipo");
const beats = buildBeats(match);
const firstBeat = (kind: string, from = 0) =>
  beats.findIndex((b, i) => i >= from && b.kind === kind);

function renderStage(m: Match, index: number, participants = stageParticipants(m.participants)) {
  const scene = sceneAt(m, index);
  const view = render(<Stage scene={scene} participants={participants} />);
  return { scene, ...view };
}

const seatEl = (container: HTMLElement, id: string) =>
  container.querySelector(`[data-seat="${id}"]`) as HTMLElement;
// O Vite embute SVGs pequenos como data URI; nos dois casos dá para saber qual é o arquivo.
const isThinking = (url: string | null) =>
  url !== null && (/-thinking\.svg/.test(url) || decodeURIComponent(url).includes(", pensando<"));
const isHappy = (url: string | null) =>
  url !== null &&
  !isThinking(url) &&
  (/\.svg$/.test(url) || decodeURIComponent(url).includes(", feliz<"));
const styleVar = (el: HTMLElement, name: string) => el.style.getPropertyValue(name);

describe("Stage", () => {
  it("mostra um assento por participante, com nome acessível em pt-BR", () => {
    renderStage(match, 0);
    const list = screen.getByRole("list", { name: "Assentos" });
    const items = within(list).getAllByRole("listitem");
    expect(items).toHaveLength(8);
    expect(items.map((item) => item.getAttribute("aria-label"))).toEqual(
      match.participants.map((p) => p.name),
    );
  });

  it("apresentador vai à frente, sozinho, com chapéu e escala 1,15; assento dele fica vazio", () => {
    const walk = firstBeat("walk");
    const { scene, container } = renderStage(match, walk);
    const presenter = scene.presenter as string;
    const name = scene.seats.find((s) => s.id === presenter)?.name;
    const item = screen.getByRole("listitem", { name: `${name}, apresentador` });
    expect(styleVar(item, "--x")).toBe("195px");
    expect(styleVar(item, "--y")).toBe("420px");
    expect(styleVar(item, "--s")).toBe("1.15");
    expect(item.querySelectorAll("[data-hat]")).toHaveLength(1);
    expect(container.querySelectorAll("[data-hat]")).toHaveLength(1);
    const empty = container.querySelectorAll("[data-empty-seat]");
    expect([...empty].map((e) => e.getAttribute("data-empty-seat"))).toEqual([presenter]);
    const home = match.participants.findIndex((p) => p.id === presenter);
    const reference = [45, 38, 78, 152, 238, 312, 352, 345][home];
    expect(styleVar(empty[0] as HTMLElement, "--x")).toBe(`${reference}px`);
    expect(container.querySelectorAll(".avatar--target")).toHaveLength(0);
  });

  it("na revelação, apresentador e alvo lado a lado; dois assentos vazios; destaque no alvo", () => {
    const reveal = firstBeat("reveal");
    const { scene, container } = renderStage(match, reveal);
    const [presenter, target] = scene.center as [string, string];
    expect(scene.target).toBe(target);
    expect(styleVar(seatEl(container, presenter), "--x")).toBe("135px");
    expect(styleVar(seatEl(container, target), "--x")).toBe("255px");
    expect(styleVar(seatEl(container, target), "--y")).toBe("420px");
    expect(styleVar(seatEl(container, presenter), "--s")).toBe("1.15");
    expect(styleVar(seatEl(container, target), "--s")).toBe("1");
    const empty = [...container.querySelectorAll("[data-empty-seat]")].map((e) =>
      e.getAttribute("data-empty-seat"),
    );
    expect(empty.sort()).toEqual([presenter, target].sort());
    const highlighted = container.querySelectorAll(".avatar--target");
    expect(highlighted).toHaveLength(1);
    expect(seatEl(container, target).contains(highlighted[0] as Node)).toBe(true);
    const targetName = scene.seats.find((s) => s.id === target)?.name;
    expect(
      screen.getByRole("listitem", { name: `${targetName}, amigo oculto revelado` }),
    ).toBeTruthy();
  });

  it("destaque do alvo só quando scene.target existe, em todos os passos", () => {
    for (let i = 0; i < beats.length; i++) {
      const { scene, container, unmount } = renderStage(match, i);
      const highlighted = container.querySelectorAll(".avatar--target");
      expect(highlighted).toHaveLength(scene.target === null ? 0 : 1);
      expect(container.querySelectorAll("[data-empty-seat]")).toHaveLength(scene.center.length);
      unmount();
    }
  });

  it("nome acessível do apresentador, ex.: 'Claude, apresentador'", () => {
    const turn = beats.find(
      (b, i) => b.kind === "walk" && sceneAt(match, i).presenter === "claude",
    );
    expect(turn).toBeDefined();
    renderStage(match, beats.indexOf(turn as (typeof beats)[number]));
    // Claude já foi revelado quando apresenta: "Claude, apresentador, já revelado".
    expect(screen.getByRole("listitem", { name: /^Claude, apresentador\b/ })).toBeTruthy();
  });

  it("troca para o mascote pensando nos passos de dica e palpite", () => {
    const hint = firstBeat("hint");
    const { scene, container } = renderStage(match, hint);
    for (const seat of scene.seats) {
      const el = seatEl(container, seat.id);
      const img = el.querySelector("img") as HTMLImageElement;
      if (seat.id === scene.presenter) {
        expect(el.querySelector("[data-mascot]")?.getAttribute("data-mascot")).toBe("happy");
        expect(isHappy(img.getAttribute("src"))).toBe(true);
      } else {
        expect(seat.state).toBe("thinking");
        expect(el.querySelector("[data-mascot]")?.getAttribute("data-mascot")).toBe("thinking");
        expect(isThinking(img.getAttribute("src"))).toBe(true);
        expect(el.getAttribute("aria-label")).toMatch(/, pensando/);
      }
    }
    cleanup();
    const guess = renderStage(match, firstBeat("guess"));
    const guessers = guess.scene.seats.filter((s) => s.state === "guessing");
    expect(guessers.length).toBeGreaterThan(0);
    for (const seat of guessers)
      expect(
        seatEl(guess.container, seat.id)
          .querySelector("[data-mascot]")
          ?.getAttribute("data-mascot"),
      ).toBe("thinking");
  });

  it("sem mascote no dossiê: círculo na cor do participante com a inicial", () => {
    const participants = match.participants.map((p) => ({ id: p.id, dossier: `sem-${p.id}` }));
    const { container } = renderStage(match, 0, participants);
    expect(container.querySelectorAll("img")).toHaveLength(0);
    const kimi = seatEl(container, "kimi").querySelector(".avatar") as HTMLElement;
    expect(kimi.getAttribute("data-mascot")).toBe("fallback");
    expect(kimi.textContent).toBe("K");
    expect(kimi.style.background).not.toBe("");
  });

  it("marca quem já foi revelado", () => {
    const end = beats.length - 1;
    const { container } = renderStage(match, end);
    expect(container.querySelectorAll("[data-mark='revealed']")).toHaveLength(8);
    cleanup();
    const intro = renderStage(match, 0);
    expect(intro.container.querySelectorAll("[data-mark='revealed']")).toHaveLength(0);
  });

  it("a camada dos balões tem um mini-balão por item da cena e o balão principal", () => {
    const { scene, container } = renderStage(match, firstBeat("hint"));
    const layer = container.querySelector("[data-layer='balloons']");
    expect(layer).not.toBeNull();
    expect(layer?.querySelectorAll("[data-mini]")).toHaveLength(scene.miniBalloons.length);
    expect(layer?.querySelectorAll("[data-balloon]")).toHaveLength(1);
    cleanup();
    const intro = renderStage(match, 0);
    expect(intro.container.querySelector("[data-layer='balloons']")?.childElementCount).toBe(0);
  });

  it.each(FIXTURE_NAMES)("renderiza todos os passos de %s sem erro", (name) => {
    const m = loadFixture(name);
    const total = buildBeats(m).length;
    for (let i = 0; i < total; i++) {
      const { container, unmount } = renderStage(m, i);
      expect(container.querySelectorAll("[data-seat]")).toHaveLength(m.participants.length);
      unmount();
    }
  });
});

describe("Stage só mostra a cena", () => {
  it("as props são só a cena e id + dossiê de cada participante", () => {
    const participants = stageParticipants(match.participants);
    for (const p of participants) expect(Object.keys(p).sort()).toEqual(["dossier", "id"]);
    const props: StageProps = { scene: sceneAt(match, 0), participants };
    expect(Object.keys(props).sort()).toEqual(["participants", "scene"]);
  });

  it("o texto dos assentos é só o nome deles, em todos os passos (balões: balloons.test.tsx)", () => {
    const names = match.participants.map((p) => p.name);
    for (let i = 0; i < beats.length; i++) {
      const { container, unmount } = renderStage(match, i);
      expect(container.querySelector(".stage__seats")?.textContent).toBe(names.join(""));
      unmount();
    }
  });

  it("a mesma cena dá o mesmo palco, com ou sem os eventos da partida por perto", () => {
    const i = firstBeat("reveal");
    const scene: Scene = sceneAt(match, i);
    const a = render(<Stage scene={scene} participants={stageParticipants(match.participants)} />);
    const html = a.container.innerHTML;
    a.unmount();
    // Participantes completos (com modelo, provedor…) não mudam nada.
    const b = render(<Stage scene={scene} participants={match.participants} />);
    expect(b.container.innerHTML).toBe(html);
  });

  it("estados do assento em pt-BR", () => {
    const base = sceneAt(match, 0).seats[0] as Scene["seats"][number];
    expect(seatLabel({ ...base, state: "guessing" })).toBe(`${base.name}, dando palpite`);
    expect(seatLabel({ ...base, state: "idle", revealed: true })).toBe(`${base.name}, já revelado`);
  });
});

describe("mascotes", () => {
  it("todos os dossiês das fixtures têm mascote feliz e pensando", () => {
    expect(knownMascots()).toEqual([
      "amazon",
      "claude",
      "deepseek",
      "gemini",
      "glm",
      "gpt",
      "grok",
      "kimi",
      "meta",
      "minimax",
      "mistral",
      "qwen",
    ]);
    for (const id of knownMascots()) {
      expect(isHappy(mascotUrl(id, false))).toBe(true);
      expect(isThinking(mascotUrl(id, true))).toBe(true);
    }
    // Grok, MiniMax, Muse (id meta) e Ergo (id amazon) têm mascote feliz e pensando distintos.
    for (const id of ["grok", "minimax", "meta", "amazon"]) {
      expect(isHappy(mascotUrl(id, false))).toBe(true);
      expect(isThinking(mascotUrl(id, true))).toBe(true);
      expect(mascotUrl(id, true)).not.toBe(mascotUrl(id, false));
    }
    expect(mascotUrl("nada", false)).toBeNull();
    expect(mascotUrl(null, true)).toBeNull();
  });
});

describe("posições no palco", () => {
  it.each(["prototipo", "llm-classica-8"] as const)(
    "%s: em todo passo, só scene.center está na frente; os outros no próprio assento",
    (name) => {
      const m = loadFixture(name);
      const home = seatPositions(m.participants.length);
      const total = buildBeats(m).length;
      for (let i = 0; i < total; i++) {
        const { scene, container, unmount } = renderStage(m, i);
        const front = scene.center.length === 1 ? [CENTER_ALONE] : CENTER_PAIR;
        const atFront: string[] = [];
        scene.seats.forEach((seat, index) => {
          const el = seatEl(container, seat.id);
          const at = { x: styleVar(el, "--x"), y: styleVar(el, "--y") };
          const spot = front.findIndex((p) => at.x === `${p.x}px` && at.y === `${p.y}px`);
          if (spot >= 0 && scene.center.length > 0) {
            atFront[spot] = seat.id;
            // Apresentador (primeiro da frente) em 1,15; o alvo fica em 1.
            expect(styleVar(el, "--s")).toBe(spot === 0 ? "1.15" : "1");
          } else {
            const point = home[index] as { x: number; y: number };
            expect(at, `passo ${i}, ${seat.id}`).toEqual({ x: `${point.x}px`, y: `${point.y}px` });
            expect(styleVar(el, "--s")).toBe("1");
          }
        });
        expect(atFront, `passo ${i}`).toEqual(scene.center);
        const empty = [...container.querySelectorAll("[data-empty-seat]")].map((e) =>
          e.getAttribute("data-empty-seat"),
        );
        expect(empty.sort()).toEqual([...scene.center].sort());
        unmount();
      }
    },
  );

  it("animate={false} desliga a transição do palco", () => {
    const scene = sceneAt(match, 0);
    const participants = stageParticipants(match.participants);
    const still = render(<Stage scene={scene} participants={participants} animate={false} />);
    expect(still.container.querySelector(".stage")?.classList.contains("stage--still")).toBe(true);
    still.unmount();
    const moving = render(<Stage scene={scene} participants={participants} />);
    expect(moving.container.querySelector(".stage")?.classList.contains("stage--still")).toBe(
      false,
    );
  });
});

describe("balões esperam os assentos andarem", () => {
  const participants = stageParticipants(match.participants);
  const layer = (container: HTMLElement) =>
    container.querySelector("[data-layer='balloons']") as HTMLElement;
  const delayed = (container: HTMLElement) =>
    layer(container).classList.contains("stage__balloons--after-move");
  // Turno 3 de prototipo: 17 thanks (Mistral + Claude na frente) → 18 walk (Claude sozinho) →
  // 19 hint → 20 guess → … → 24 guess → 25 reveal (Claude + Kimi).
  const at = (index: number, animate = true) => (
    <Stage scene={sceneAt(match, index)} participants={participants} animate={animate} />
  );

  it("sem espera na primeira montagem", () => {
    const { container } = render(at(25));
    expect(delayed(container)).toBe(false);
    expect(layer(container).getAttribute("data-after-move")).toBeNull();
  });

  it("com espera quando quem está na frente mudou (walk, reveal, thanks → walk)", () => {
    const view = render(at(17));
    view.rerender(at(18));
    expect(delayed(view.container)).toBe(true);
    expect(layer(view.container).getAttribute("data-after-move")).toBe("true");
    // Balão já no DOM, com o texto, durante a espera.
    expect(view.container.querySelector("[data-balloon]")?.textContent).toContain("Minha vez!");
    view.rerender(at(24));
    expect(delayed(view.container)).toBe(false);
    view.rerender(at(25));
    expect(delayed(view.container)).toBe(true);
    expect(view.container.querySelectorAll("[data-mini='points']").length).toBeGreaterThan(0);
  });

  it("sem espera quando ninguém se mexeu (dica → palpite, presente → agradecimento)", () => {
    const view = render(at(18));
    for (const index of [19, 20, 21, 22, 23, 24]) {
      view.rerender(at(index));
      expect(delayed(view.container), `passo ${index}`).toBe(false);
    }
    view.rerender(at(25));
    view.rerender(at(26));
    expect(delayed(view.container)).toBe(false);
    view.rerender(at(27));
    expect(delayed(view.container)).toBe(false);
  });

  it("redesenhar o mesmo passo mantém a espera (não pula para o fim)", () => {
    const view = render(at(17));
    view.rerender(at(18));
    view.rerender(at(18));
    expect(delayed(view.container)).toBe(true);
  });

  it("sem espera no palco parado (saltos da galeria)", () => {
    const view = render(at(17, false));
    view.rerender(at(18, false));
    expect(delayed(view.container)).toBe(false);
    view.rerender(at(25, false));
    expect(delayed(view.container)).toBe(false);
  });
});

describe("galeria do palco", () => {
  const fetchFn = async () => new Response(FIXTURES.prototipo);
  const stage = (container: HTMLElement) => container.querySelector(".stage") as HTMLElement;

  it("salto de passos chega sem transição; anterior/próximo anima", async () => {
    const view = render(<StageGallery id="prototipo" beat={7} fetchFn={fetchFn} />);
    await waitFor(() => expect(stage(view.container)).not.toBeNull());
    // Carregou direto no passo 7: sem transição.
    expect(stage(view.container).classList.contains("stage--still")).toBe(true);
    view.rerender(<StageGallery id="prototipo" beat={19} fetchFn={fetchFn} />);
    expect(stage(view.container).classList.contains("stage--still")).toBe(true);
    expect(seatEl(view.container, "claude").style.getPropertyValue("--x")).toBe("195px");
    expect(seatEl(view.container, "gpt").style.getPropertyValue("--x")).toBe("38px");
    view.rerender(<StageGallery id="prototipo" beat={20} fetchFn={fetchFn} />);
    expect(stage(view.container).classList.contains("stage--still")).toBe(false);
    view.rerender(<StageGallery id="prototipo" beat={19} fetchFn={fetchFn} />);
    expect(stage(view.container).classList.contains("stage--still")).toBe(false);
  });
});
