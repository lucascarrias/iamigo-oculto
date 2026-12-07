import { createScriptedPlayer } from "@iamigo/engine/testing";
import { describe, expect, it } from "vitest";
import { type Match, type MatchEvent, parseMatch, runMatch } from "../src/index.ts";
import {
  PROTOTYPE_CYCLE,
  PROTOTYPE_PARTICIPANTS,
  PROTOTYPE_TURNS,
  prototypeScripts,
} from "./prototype-script.ts";

// Semente encontrada uma única vez por busca (prototipo-0, prototipo-1, …): com os assentos na
// ordem de `SEATS`, é a primeira que sorteia o ciclo do protótipo.
const SEED = "prototipo-10717";
const START = Date.UTC(2026, 11, 24, 21, 0, 0);

// Placar final mostrado no fim do protótipo. O protótipo não traz números fixos: a tela final
// calcula o placar a partir de `TURNS` (bloco `// placar`: 3/2/1 no primeiro acerto do turno,
// o apresentador não pontua), a mesma regra do SPEC §4.6. Valores obtidos rodando esse código.
const PROTOTYPE_SCORES = {
  kimi: 20,
  gpt: 17,
  glm: 20,
  claude: 21,
  deepseek: 19,
  mistral: 20,
  qwen: 20,
  gemini: 19,
};

async function playPrototype(): Promise<Match> {
  let reads = 0;
  const scripts = prototypeScripts();
  return runMatch({
    id: "prototipo",
    seed: SEED,
    participants: PROTOTYPE_PARTICIPANTS,
    // Relógio fixo: começa na noite de Natal e anda 1 s a cada leitura.
    clock: () => {
      const date = new Date(START + reads * 1000);
      reads += 1;
      return date;
    },
    players: PROTOTYPE_PARTICIPANTS.map(({ id }) => createScriptedPlayer(id, scripts[id])),
  });
}

const ofType = <T extends MatchEvent["type"]>(events: readonly MatchEvent[], type: T) =>
  events.filter((event): event is Extract<MatchEvent, { type: T }> => event.type === type);

describe("partida do protótipo", () => {
  it("sorteia o ciclo do protótipo, começando pelo GPT", async () => {
    const match = await playPrototype();
    const [draw] = ofType(match.events, "draw_completed");
    const [started] = ofType(match.events, "match_started");
    expect(draw?.cycle).toEqual(PROTOTYPE_CYCLE);
    expect(started?.firstPresenter).toBe("gpt");
  });

  it("joga os 8 turnos do protótipo, cada um terminando na mesma dica", async () => {
    const match = await playPrototype();
    const turns = ofType(match.events, "turn_started");
    const reveals = ofType(match.events, "friend_revealed");
    expect(turns).toHaveLength(8);
    expect(reveals).toHaveLength(8);
    PROTOTYPE_TURNS.forEach((turn, index) => {
      const number = index + 1;
      expect(turns[index]).toMatchObject({ turn: number, presenter: turn.presenter });
      expect(reveals[index]).toMatchObject({
        turn: number,
        presenter: turn.presenter,
        target: turn.target,
      });
      const scored = ofType(match.events, "round_scored").filter((event) => event.turn === number);
      expect(scored.map((event) => event.round)).toEqual(turn.rounds.map((_, i) => i + 1));
      // Acertos por rodada iguais aos do protótipo.
      expect(scored.map((event) => event.hits)).toEqual(
        turn.rounds.map(
          (round) => Object.values(round.guesses).filter((target) => target === turn.target).length,
        ),
      );
    });
    expect(ofType(match.events, "round_scored")).toHaveLength(15);
  });

  it("usa todas as respostas do roteiro, sem `meta` e sem palpite trocado", async () => {
    const match = await playPrototype();
    expect(match.events.filter((event) => "meta" in event)).toEqual([]);
    const expected = PROTOTYPE_TURNS.flatMap((turn, index) =>
      turn.rounds.flatMap((round, r) =>
        Object.entries(round.guesses).map(([by, target]) => ({
          turn: index + 1,
          round: r + 1,
          by,
          target,
          quip: round.quips[by as keyof typeof round.quips],
        })),
      ),
    );
    const sortKey = (g: { turn: number; round: number; by: string }) =>
      `${g.turn}-${g.round}-${g.by}`;
    const made = ofType(match.events, "guess_made")
      .map(({ turn, round, by, target, quip }) => ({ turn, round, by, target, quip }))
      .sort((a, b) => sortKey(a).localeCompare(sortKey(b)));
    expect(made).toEqual(expected.sort((a, b) => sortKey(a).localeCompare(sortKey(b))));
  });

  it("termina em 15 rodadas com o placar final do protótipo", async () => {
    const match = await playPrototype();
    const [finished] = ofType(match.events, "match_finished");
    expect(finished?.scores).toEqual(PROTOTYPE_SCORES);
  });

  it("gera a fixture canônica, aceita por parseMatch", async () => {
    const match = await playPrototype();
    expect(parseMatch(match)).toEqual(match);
    await expect(`${JSON.stringify(match, null, 2)}\n`).toMatchFileSnapshot(
      "../../../fixtures/matches/prototipo.json",
    );
  });
});
