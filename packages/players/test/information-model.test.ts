import {
  giftView,
  guessView,
  hintView,
  type PlayerView,
  type Round,
  thanksView,
  type ViewSource,
} from "@iamigo/engine";
import { describe, expect, it } from "vitest";
import {
  giftPrompt,
  guessPrompt,
  HINT_LADDER,
  hintPrompt,
  type PlayerProfile,
  type Prompt,
  thanksPrompt,
} from "../src/index.ts";

// Modelo de informação (SPEC §5, AGENTS.md): cada campo de perfil e cada presente carrega uma
// sentinela única; um prompt só pode conter sentinelas de dados que a sua view contém.

const IDS = ["p-ana", "p-bia", "p-caio", "p-duda", "p-edu", "p-fabi"] as const;
const LEVELS = ["obscure", "medium", "easy"] as const;

const mark = (id: string, field: string): string => `«${id}.${field}»`;

function sentinelProfile(id: string): PlayerProfile {
  return {
    name: mark(id, "name"),
    lab: mark(id, "lab"),
    persona: mark(id, "persona"),
    aliases: [mark(id, "alias0"), mark(id, "alias1")],
    giveaways: [mark(id, "giveaway0")],
    facts: LEVELS.flatMap((level) => [
      { level, text: mark(id, `${level}0`) },
      { level, text: mark(id, `${level}1`) },
    ]),
    roast: [mark(id, "roast0"), mark(id, "roast1")],
  };
}

// Ciclo: ana → bia → caio → duda → edu → fabi → ana.
function source(
  presenter: string | null,
  revealedTargets: string[],
  hintsGiven: number,
): ViewSource<PlayerProfile> {
  return {
    participants: IDS.map((id) => ({ id, profile: sentinelProfile(id) })),
    cycle: [...IDS],
    gifts: Object.fromEntries(
      IDS.map((id) => [id, { name: mark(`gift-${id}`, "name"), line: mark(`gift-${id}`, "line") }]),
    ),
    revealedTargets,
    turn:
      presenter === null
        ? null
        : {
            presenter,
            hints: Array.from({ length: hintsGiven }, (_, index) =>
              mark(`hint-${presenter}`, String(index + 1)),
            ),
            guesses: [],
            roundHits: Array.from({ length: Math.max(hintsGiven - 1, 0) }, () => ({
              hits: 1,
              total: IDS.length - 1,
            })),
          },
  };
}

type Case = { label: string; view: PlayerView<PlayerProfile>; prompt: Prompt };

function promptFor(view: PlayerView<PlayerProfile>): Prompt {
  switch (view.action) {
    case "chooseGift":
      return giftPrompt(view);
    case "giveHint":
      return hintPrompt(view);
    case "guess":
      return guessPrompt(view);
    case "thank":
      return thanksPrompt(view);
  }
}

// Turno 1 (ana apresenta, ninguém revelado) e turno 3 (caio apresenta; bia e caio revelados).
const TURNS = [
  { presenter: "p-ana", target: "p-bia", revealed: [] as string[] },
  { presenter: "p-caio", target: "p-duda", revealed: ["p-bia", "p-caio"] },
];

function allCases(): Case[] {
  const views: { label: string; view: PlayerView<PlayerProfile> }[] = [];
  for (const id of IDS)
    views.push({ label: `presente ${id}`, view: giftView(source(null, [], 0), id) });
  for (const turn of TURNS) {
    for (const round of [1, 2, 3] as Round[]) {
      views.push({
        label: `dica ${turn.presenter} r${round}`,
        view: hintView(source(turn.presenter, turn.revealed, round - 1), turn.presenter),
      });
      for (const id of IDS.filter((entry) => entry !== turn.presenter)) {
        views.push({
          label: `palpite ${id} (apresenta ${turn.presenter}) r${round}`,
          view: guessView(source(turn.presenter, turn.revealed, round), id),
        });
      }
    }
    views.push({
      label: `agradecimento ${turn.target}`,
      view: thanksView(source(turn.presenter, turn.revealed, 3), turn.target),
    });
  }
  return views.map(({ label, view }) => ({ label, view, prompt: promptFor(view) }));
}

/** Participantes cujo perfil a view contém. */
function profilesInView(view: PlayerView<PlayerProfile>): Set<string> {
  const ids = [view.self.id];
  switch (view.action) {
    case "chooseGift":
    case "giveHint":
      ids.push(view.target.id);
      break;
    case "guess":
      ids.push(view.presenter.id, view.ownTarget.id, ...view.candidates.map((entry) => entry.id));
      break;
    case "thank":
      ids.push(view.presenter.id);
      break;
  }
  return new Set(ids);
}

const text = (prompt: Prompt): string =>
  `${prompt.system}\n${prompt.user}\n${JSON.stringify(prompt.schema)}`;

const cases = allCases();

describe("modelo de informação", () => {
  it.each(cases)("$label: nada de quem está fora da view", ({ view, prompt }) => {
    const allowed = profilesInView(view);
    const all = text(prompt);
    const excluded = IDS.filter((id) => !allowed.has(id));
    for (const id of excluded) {
      expect(all).not.toContain(`«${id}.`);
      expect(all).not.toContain(id);
    }
  });

  it("toda ação tem casos com participantes fora da view", () => {
    for (const action of ["chooseGift", "giveHint", "guess", "thank"]) {
      const withExcluded = cases.filter(
        ({ view }) => view.action === action && profilesInView(view).size < IDS.length,
      );
      expect(withExcluded.length).toBeGreaterThan(0);
    }
  });

  it.each(cases)("$label: só o presente que a view traz", ({ view, prompt }) => {
    const all = text(prompt);
    for (const id of IDS) {
      const allowed = view.action === "thank" && view.presenter.id === id;
      if (allowed) {
        expect(all).toContain(mark(`gift-${id}`, "name"));
        expect(all).toContain(mark(`gift-${id}`, "line"));
      } else {
        expect(all).not.toContain(`«gift-${id}.`);
      }
    }
  });

  it.each(cases)("$label: dicas só do turno em andamento", ({ view, prompt }) => {
    const all = text(prompt);
    const presenter =
      view.action === "giveHint"
        ? view.self.id
        : view.action === "guess"
          ? view.presenter.id
          : null;
    for (const id of IDS) {
      if (id !== presenter) expect(all).not.toContain(`«hint-${id}.`);
    }
    if (view.action === "giveHint")
      for (const hint of view.previousHints) expect(all).toContain(hint);
    if (view.action === "guess") for (const hint of view.hints) expect(all).toContain(hint);
  });

  // Sem estado entre chamadas: o prompt de uma view é o mesmo seja qual for a chamada anterior,
  // então nada de uma view vaza para o prompt de outra.
  it("o prompt não depende da chamada anterior", () => {
    for (const current of cases) {
      for (const previous of cases) {
        if (previous === current) continue;
        promptFor(previous.view);
        expect(promptFor(current.view)).toEqual(current.prompt);
      }
    }
  });

  it("o próprio jogador está no system prompt de toda ação", () => {
    for (const { view, prompt } of cases) {
      expect(prompt.system).toContain(view.self.profile.name);
      expect(prompt.system).toContain(view.self.profile.persona);
      // O system prompt é só identidade + personalidade: nada de fatos, apelidos ou provocações.
      expect(prompt.system).not.toContain(mark(view.self.id, "obscure0"));
      expect(prompt.system).not.toContain(mark(view.self.id, "alias0"));
      expect(prompt.system).not.toContain(mark(view.self.id, "roast0"));
      expect(prompt.system).not.toContain(mark(view.self.id, "giveaway0"));
    }
  });
});

describe("o que cada prompt usa da view", () => {
  it("presente: dossiê do alvo inteiro", () => {
    for (const { view, prompt } of cases) {
      if (view.action !== "chooseGift") continue;
      const id = view.target.id;
      for (const field of ["name", "lab", "persona", "roast0", "roast1"])
        expect(prompt.user).toContain(mark(id, field));
      for (const level of LEVELS) expect(prompt.user).toContain(mark(id, `${level}0`));
    }
  });

  it("dica: só os fatos do nível da rodada; nada dos fatos do próprio apresentador", () => {
    for (const { view, prompt } of cases) {
      if (view.action !== "giveHint") continue;
      const target = view.target.id;
      const all = text(prompt);
      for (const level of LEVELS) {
        for (const index of [0, 1]) {
          const fact = mark(target, `${level}${index}`);
          if (level === HINT_LADDER[view.round]) expect(all).toContain(fact);
          else expect(all).not.toContain(fact);
        }
      }
      expect(all).not.toContain(mark(target, "roast0"));
      expect(all.includes(mark(target, "persona"))).toBe(view.round >= 2);
      // Nome e apelidos do alvo aparecem uma vez cada, na lista de palavras proibidas.
      expect(all.split(mark(target, "alias0")).length).toBe(2);
      // Giveaways também, mas só nas rodadas 1 e 2 (na 3ª estão liberados e não são listados).
      expect(all.split(mark(target, "giveaway0")).length).toBe(view.round < 3 ? 2 : 1);
      for (const field of ["obscure0", "medium0", "easy0", "alias0", "giveaway0", "roast0"])
        expect(all).not.toContain(mark(view.self.id, field));
    }
  });

  it("palpite: candidatos, apresentador e o próprio alvo só com nome e laboratório, sem personalidade", () => {
    for (const { view, prompt } of cases) {
      if (view.action !== "guess") continue;
      const all = text(prompt);
      for (const candidate of view.candidates) {
        expect(prompt.user).toContain(`- ${candidate.id}: `);
        expect(prompt.user).toContain(mark(candidate.id, "name"));
        expect(prompt.user).toContain(mark(candidate.id, "lab"));
      }
      // Personalidade de candidato ou apresentador não entra no palpite; a do próprio
      // palpiteiro chega só pelo system prompt.
      expect(prompt.user).not.toContain("Personalidade:");
      for (const id of IDS) expect(prompt.user).not.toContain(mark(id, "persona"));
      expect(prompt.system).toContain(mark(view.self.id, "persona"));
      expect(prompt.user).toContain(mark(view.ownTarget.id, "name"));
      expect(prompt.user).toContain(`id ${view.ownTarget.id}`);
      // Fatos, apelidos, giveaways e provocações de ninguém chegam ao palpite (SPEC §5): o
      // palpite sai do que o modelo sabe, não de uma busca no texto da dica.
      for (const id of IDS) {
        for (const level of LEVELS)
          for (const index of [0, 1]) expect(all).not.toContain(mark(id, `${level}${index}`));
        for (const field of ["alias0", "alias1", "giveaway0", "roast0", "roast1"])
          expect(all).not.toContain(mark(id, field));
      }
    }
  });

  it("agradecimento: quem tirou, o presente e as provocações sobre quem apresenta", () => {
    for (const { view, prompt } of cases) {
      if (view.action !== "thank") continue;
      for (const field of ["name", "lab", "persona", "roast0", "roast1"])
        expect(prompt.user).toContain(mark(view.presenter.id, field));
    }
  });
});
