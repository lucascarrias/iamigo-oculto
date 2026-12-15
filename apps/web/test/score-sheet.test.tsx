// @vitest-environment happy-dom
import { type Match, parseMatch } from "@iamigo/engine";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import classica8 from "../../../fixtures/matches/llm-classica-8.json?raw";
import test3 from "../../../fixtures/matches/llm-test-3.json?raw";
import fixture from "../../../fixtures/matches/prototipo.json?raw";
import { MatchPage } from "../src/components/MatchPage.tsx";
import {
  detectives,
  partyOrderItems,
  ranking,
  ScoreSheet,
  ScoreSheetHost,
} from "../src/components/ScoreSheet.tsx";
import { DESKTOP_QUERY } from "../src/layout/breakpoint.ts";
import { buildBeats } from "../src/scene/beats.ts";
import { type Scene, sceneAt } from "../src/scene/scene.ts";

// Fixtures via ?raw: no happy-dom, `new URL(import.meta.url)` não é file:.
const FIXTURES = { prototipo: fixture, "llm-classica-8": classica8, "llm-test-3": test3 } as const;
type FixtureName = keyof typeof FIXTURES;
const FIXTURE_NAMES = Object.keys(FIXTURES) as FixtureName[];
const loadFixture = (name: FixtureName): Match => parseMatch(JSON.parse(FIXTURES[name]));

afterEach(() => {
  cleanup();
  document.body.style.overflow = "";
});

const lastIndex = (match: Match) => buildBeats(match).length - 1;
const endScene = (name: FixtureName) => {
  const match = loadFixture(name);
  return sceneAt(match, lastIndex(match));
};
// Índice do primeiro passo do tipo pedido no turno pedido.
const beatOf = (match: Match, turn: number, kind: string) =>
  buildBeats(match).findIndex((beat) => beat.turn === turn && beat.kind === kind);

const labels = (scene: Scene) => partyOrderItems(scene).map((i) => `${i.label}|${i.status}`);
const rows = (scene: Scene) => ranking(scene).map((r) => `${r.position}:${r.name}:${r.points}`);

describe("ranking", () => {
  it("ordena por pontos, empate mantém a ordem dos assentos e divide a posição", () => {
    const match = loadFixture("prototipo");
    const scene = sceneAt(match, beatOf(match, 3, "reveal"));
    expect(rows(scene)).toEqual([
      "1:Kimi:9",
      "1:GLM:9",
      "3:Qwen:8",
      "4:DeepSeek:7",
      "4:Gemini:7",
      "6:Claude:6",
      "7:Mistral:5",
      "8:GPT:4",
    ]);
  });

  it("no começo todos empatam em 1º com 0, na ordem dos assentos", () => {
    const scene = sceneAt(loadFixture("prototipo"), 0);
    expect(rows(scene)).toEqual(scene.seats.map((seat) => `1:${seat.name}:0`));
  });

  it("no fim do protótipo", () => {
    expect(rows(endScene("prototipo"))).toEqual([
      "1:Claude:21",
      "2:Kimi:20",
      "2:GLM:20",
      "2:Mistral:20",
      "2:Qwen:20",
      "6:DeepSeek:19",
      "6:Gemini:19",
      "8:GPT:17",
    ]);
  });
});

describe("ordem da festa", () => {
  const match = loadFixture("prototipo");
  const before = [
    "GPT → Mistral|done",
    "Mistral → Claude|done",
    "Claude → ?|now",
    ...Array.from({ length: 5 }, () => "? → ?|pending"),
  ];
  const after = [
    "GPT → Mistral|done",
    "Mistral → Claude|done",
    "Claude → Kimi|now",
    "Kimi → ?|pending",
    ...Array.from({ length: 4 }, () => "? → ?|pending"),
  ];

  it("golden: todos os passos do turno 3 do protótipo", () => {
    const beats = buildBeats(match);
    const turn3 = beats.flatMap((beat, index) => (beat.turn === 3 ? [index] : []));
    expect(turn3.map((index) => beats[index]?.kind)).toEqual([
      "walk",
      "hint",
      "guess",
      "hint",
      "guess",
      "hint",
      "guess",
      "reveal",
      "gift",
      "thanks",
    ]);
    for (const index of turn3) {
      const scene = sceneAt(match, index);
      expect(labels(scene)).toEqual(scene.target === null ? before : after);
    }
    expect(labels(sceneAt(match, beatOf(match, 3, "guess")))).toEqual(before);
    expect(labels(sceneAt(match, beatOf(match, 3, "gift")))).toEqual(after);
  });

  it("golden: fim do protótipo, todos revelados e nenhum atual", () => {
    expect(labels(endScene("prototipo"))).toEqual([
      "GPT → Mistral|done",
      "Mistral → Claude|done",
      "Claude → Kimi|done",
      "Kimi → Gemini|done",
      "Gemini → GLM|done",
      "GLM → DeepSeek|done",
      "DeepSeek → Qwen|done",
      "Qwen → GPT|done",
    ]);
  });

  it("renderiza os itens com o atual marcado (aria-current)", () => {
    const scene = sceneAt(match, beatOf(match, 3, "gift"));
    render(<ScoreSheet scene={scene} participants={match.participants} variant="section" />);
    const list = screen.getByRole("list", { name: "Ordem da festa" });
    const items = within(list).getAllByRole("listitem");
    expect(items.map((item) => item.textContent)).toEqual(after.map((l) => l.split("|")[0]));
    expect(items[2]?.getAttribute("aria-current")).toBe("step");
    expect(items.filter((item) => item.hasAttribute("aria-current"))).toHaveLength(1);
  });
});

describe("Detetive da festa", () => {
  it("só aparece no fim", () => {
    const match = loadFixture("prototipo");
    const scene = sceneAt(match, lastIndex(match) - 1);
    expect(scene.finished).toBe(false);
    expect(detectives(scene)).toEqual([]);
    render(<ScoreSheet scene={scene} participants={match.participants} variant="section" />);
    expect(screen.queryByTestId("detetive")).toBeNull();
  });

  it("um vencedor (fim do protótipo)", () => {
    const scene = endScene("prototipo");
    render(<ScoreSheet scene={scene} participants={[]} variant="section" />);
    expect(screen.getByTestId("detetive").textContent).toBe(
      "Detetive da festa: ClaudeClaude fez 21 pontos adivinhando os amigos ocultos dos outros.",
    );
  });

  it("empate geral em 21 (llm-classica-8): mostra todos", () => {
    const scene = endScene("llm-classica-8");
    expect(detectives(scene).map((row) => row.name)).toEqual(scene.seats.map((s) => s.name));
    render(<ScoreSheet scene={scene} participants={[]} variant="section" />);
    const card = screen.getByTestId("detetive");
    expect(within(card).getByRole("heading").textContent).toBe(
      "Detetives da festa: Kimi, GPT, GLM, Claude, DeepSeek, Mistral, Qwen e Gemini",
    );
    expect(card.textContent).toContain("Empate com 21 pontos cada");
  });

  it("empate parcial: só os líderes são detetives", () => {
    const base = endScene("prototipo");
    const [a, b, ...rest] = base.seats;
    const scene: Scene = {
      ...base,
      scores: Object.fromEntries(
        base.seats.map((seat) => [seat.id, seat === a || seat === b ? 5 : 1]),
      ),
    };
    expect(rest.length).toBeGreaterThan(0);
    expect(detectives(scene).map((row) => row.name)).toEqual([a?.name, b?.name]);
  });

  it("ninguém pontuou: sem detetive, com uma linha neutra", () => {
    const base = endScene("prototipo");
    const scene: Scene = {
      ...base,
      scores: Object.fromEntries(base.seats.map((seat) => [seat.id, 0])),
    };
    expect(detectives(scene)).toEqual([]);
    render(<ScoreSheet scene={scene} participants={[]} variant="section" />);
    expect(screen.getByTestId("detetive").textContent).toBe("Ninguém pontuou desta vez.");
    expect(screen.queryByText(/Detetive|Empate/)).toBeNull();
  });

  it("um detetive (llm-test-3)", () => {
    const scene = endScene("llm-test-3");
    expect(detectives(scene).map((row) => row.name)).toEqual(["GLM"]);
  });
});

describe("todos os passos de todas as fixtures", () => {
  it.each(FIXTURE_NAMES)("%s: renderiza sem erro e só com o que a cena sabe", (name) => {
    const match = loadFixture(name);
    const reveals = match.events.flatMap((event) =>
      event.type === "friend_revealed" ? [event] : [],
    );
    buildBeats(match).forEach((beat, index) => {
      const scene = sceneAt(match, index);
      const { unmount } = render(
        <ScoreSheet scene={scene} participants={match.participants} variant="section" />,
      );
      const items = within(screen.getByRole("list", { name: "Ordem da festa" }))
        .getAllByRole("listitem")
        .map((item) => item.textContent ?? "");
      reveals.forEach((reveal) => {
        const label = items[reveal.turn - 1] ?? "";
        // Par ainda não revelado: o alvo é "?" (nunca o nome do sorteio).
        if (reveal.seq > beat.toSeq) expect(label).toMatch(/ → \?$/);
        else
          expect(
            label.endsWith(` → ${scene.seats.find((s) => s.id === reveal.target)?.name}`),
          ).toBe(true);
      });
      // Pontos da tela = pontos da cena.
      const points = Array.from(document.querySelectorAll(".placar__linha")).map((li) => [
        li.getAttribute("data-id"),
        Number.parseInt(li.querySelector(".placar__pts")?.textContent ?? "", 10),
      ]);
      expect(Object.fromEntries(points)).toEqual(scene.scores);
      unmount();
    });
  });
});

describe("variante section", () => {
  it("sem botão de abrir e sem diálogo", () => {
    const scene = endScene("prototipo");
    render(<ScoreSheet scene={scene} participants={[]} variant="section" />);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.getByRole("region", { name: "Placar de detetives" })).toBeTruthy();
  });
});

describe("bottom sheet", () => {
  // matchMedia falso, em largura de celular (o happy-dom responde como desktop).
  const listeners = new Set<() => void>();
  const calls: string[] = [];
  const media = {
    matches: false,
    addEventListener: (_: string, fn: () => void) => listeners.add(fn),
    removeEventListener: (_: string, fn: () => void) => listeners.delete(fn),
  };
  const original = window.matchMedia;
  beforeEach(() => {
    media.matches = false;
    listeners.clear();
    calls.length = 0;
    window.matchMedia = ((q: string) => {
      calls.push(q);
      return media;
    }) as unknown as typeof window.matchMedia;
  });
  afterEach(() => {
    window.matchMedia = original;
  });

  const match = loadFixture("prototipo");
  const scene = sceneAt(match, beatOf(match, 3, "gift"));
  const setup = () => {
    render(<ScoreSheetHost scene={scene} participants={match.participants} />);
    return screen.getByRole("button", { name: "Placar" });
  };

  it("botão Placar abre o diálogo modal rotulado, com foco no Fechar e rolagem travada", () => {
    const button = setup();
    expect(button.getAttribute("aria-haspopup")).toBe("dialog");
    expect(button.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.click(button);
    const dialog = screen.getByRole("dialog", { name: "Placar de detetives" });
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    expect(button.getAttribute("aria-expanded")).toBe("true");
    expect(button.getAttribute("aria-controls")).toBe(dialog.id);
    expect(document.activeElement).toBe(within(dialog).getByRole("button", { name: "Fechar" }));
    expect(document.body.style.overflow).toBe("hidden");
  });

  it("Fechar devolve o foco ao botão e destrava a rolagem", () => {
    document.body.style.overflow = "auto";
    const button = setup();
    fireEvent.click(button);
    expect(document.body.style.overflow).toBe("hidden");
    fireEvent.click(screen.getByRole("button", { name: "Fechar" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(button);
    expect(document.body.style.overflow).toBe("auto");
  });

  it("Esc fecha e devolve o foco", () => {
    const button = setup();
    fireEvent.click(button);
    fireEvent.keyDown(document.activeElement ?? document, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(button);
  });

  it("clique no fundo fecha", () => {
    const button = setup();
    fireEvent.click(button);
    const backdrop = document.querySelector(".sheet-fundo");
    expect(backdrop).toBeTruthy();
    if (backdrop) fireEvent.click(backdrop);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("foco preso: Tab e Shift+Tab ficam no diálogo", () => {
    fireEvent.click(setup());
    const dialog = screen.getByRole("dialog");
    const close = within(dialog).getByRole("button", { name: "Fechar" });
    const tab = fireEvent.keyDown(close, { key: "Tab" });
    expect(tab).toBe(false); // preventDefault
    expect(document.activeElement).toBe(close);
    const shiftTab = fireEvent.keyDown(close, { key: "Tab", shiftKey: true });
    expect(shiftTab).toBe(false);
    expect(document.activeElement).toBe(close);
  });

  it("foco no próprio diálogo (clique num texto): Tab e Shift+Tab voltam para dentro", () => {
    fireEvent.click(setup());
    const dialog = screen.getByRole("dialog");
    const close = within(dialog).getByRole("button", { name: "Fechar" });
    expect(dialog.getAttribute("tabindex")).toBe("-1");
    for (const shiftKey of [false, true]) {
      dialog.focus();
      expect(document.activeElement).toBe(dialog);
      expect(fireEvent.keyDown(dialog, { key: "Tab", shiftKey })).toBe(false);
      expect(document.activeElement).toBe(close);
    }
  });

  it("foco no <body>: Tab e Shift+Tab voltam para dentro", () => {
    fireEvent.click(setup());
    const close = screen.getByRole("button", { name: "Fechar" });
    for (const shiftKey of [false, true]) {
      close.blur();
      expect(document.activeElement).toBe(document.body);
      expect(fireEvent.keyDown(document.body, { key: "Tab", shiftKey })).toBe(false);
      expect(document.activeElement).toBe(close);
    }
  });

  it("foco que escapa para a página de trás volta para o diálogo", () => {
    render(<button type="button">Atrás</button>);
    fireEvent.click(setup());
    const close = screen.getByRole("button", { name: "Fechar" });
    screen.getByRole("button", { name: "Atrás" }).focus();
    expect(document.activeElement).toBe(close);
  });

  it("o JS usa o mesmo breakpoint do @media do CSS (ver score-sheet-css.test.ts)", () => {
    expect(DESKTOP_QUERY).toBe("(min-width: 900px)");
  });

  it("ao cruzar o breakpoint do desktop fecha, destrava a rolagem e devolve o foco", () => {
    const button = setup();
    fireEvent.click(button);
    expect(calls).toEqual([DESKTOP_QUERY]);
    expect(document.body.style.overflow).toBe("hidden");
    media.matches = true;
    act(() => {
      for (const fn of listeners) fn();
    });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.body.style.overflow).toBe("");
    expect(document.activeElement).toBe(button);
    expect(listeners.size).toBe(0);
  });

  it("desmontar com o painel aberto destrava a rolagem", () => {
    document.body.style.overflow = "";
    const { unmount } = render(<ScoreSheetHost scene={scene} participants={match.participants} />);
    fireEvent.click(screen.getAllByRole("button", { name: "Placar" })[0] as HTMLElement);
    expect(document.body.style.overflow).toBe("hidden");
    act(() => unmount());
    expect(document.body.style.overflow).toBe("");
  });

  it("mostra o mesmo conteúdo da seção", () => {
    fireEvent.click(setup());
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getAllByRole("listitem").length).toBe(16);
    expect(within(dialog).getByText("Claude → Kimi")).toBeTruthy();
  });
});

describe("MatchPage", () => {
  // matchMedia falso com largura fixa (o happy-dom responde como desktop).
  const original = window.matchMedia;
  const fakeWidth = (desktop: boolean) => {
    window.matchMedia = ((query: string) => ({
      matches: query === DESKTOP_QUERY && desktop,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    })) as unknown as typeof window.matchMedia;
  };
  afterEach(() => {
    window.matchMedia = original;
  });

  it("mobile: topo tem o botão Placar, sem a seção do desktop", async () => {
    fakeWidth(false);
    render(<MatchPage id="prototipo" fetchFn={async () => new Response(fixture)} />);
    const button = await screen.findByRole("button", { name: "Placar" });
    expect(button.closest('[data-slot="placar"]')).toBeTruthy();
    expect(document.querySelector('[data-slot="placar-secao"]')).toBeNull();
    expect(document.querySelector(".placar--secao")).toBeNull();
    expect(document.querySelector(".stage")?.getAttribute("data-layout")).toBe("mobile");
  });

  it("desktop: seção fixa depois da faixa e dos controles, sem botão Placar nem diálogo", async () => {
    fakeWidth(true);
    render(<MatchPage id="prototipo" fetchFn={async () => new Response(fixture)} />);
    await screen.findByRole("list", { name: "Assentos" });
    expect(screen.queryByRole("button", { name: "Placar" })).toBeNull();
    expect(screen.queryByRole("dialog")).toBeNull();
    const section = document.querySelector('[data-slot="placar-secao"]');
    expect(section?.querySelector(".placar--secao")).toBeTruthy();
    expect(screen.getByRole("region", { name: "Placar de detetives" })).toBeTruthy();
    // Ordem do DOM = ordem visual: faixa, controles (ao lado) e o placar embaixo.
    expect(section?.previousElementSibling?.getAttribute("data-slot")).toBe("controles");
    // A faixa é o último filho do <main>, logo antes do footer dos controles.
    const main = section?.previousElementSibling?.previousElementSibling;
    expect(main?.tagName).toBe("MAIN");
    expect(main?.lastElementChild?.getAttribute("data-slot")).toBe("faixa");
    // O placar fica fora do <main>, mas é uma região rotulada (marco próprio).
    expect(main?.contains(section as Node)).toBe(false);
    expect(document.querySelector(".stage")?.getAttribute("data-layout")).toBe("desktop");
  });
});
