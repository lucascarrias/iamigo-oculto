import { describe, expect, it } from "vitest";
import { BEAT_KINDS, buildBeats, EVENT_BEAT } from "../src/scene/beats.ts";
import { BEAT_DELAY_MS, delayFor } from "../src/scene/timing.ts";
import { FIXTURE_NAMES, loadFixture } from "./scene-fixtures.ts";

// Letra por tipo de passo, para conferir a ordem com uma expressão regular.
const LETTER = {
  intro: "I",
  gifts: "G",
  walk: "W",
  hint: "h",
  guess: "g",
  reveal: "R",
  gift: "P",
  thanks: "T",
  end: "E",
} as const;

describe("buildBeats", () => {
  it.each([
    // 2 (intro, gifts) + por turno: walk + 2 por rodada + reveal, gift, thanks + end
    ["prototipo", 65],
    ["llm-classica-8", 51], // 8 turnos de 1 rodada (todos acertaram de primeira)
    ["llm-test-3", 29], // rodadas 3, 3 e 1
  ] as const)("%s tem %i passos", (name, count) => {
    expect(buildBeats(loadFixture(name))).toHaveLength(count);
  });

  it.each(FIXTURE_NAMES)("%s: ordem dos passos segue o turno do SPEC §4.4", (name) => {
    const match = loadFixture(name);
    const beats = buildBeats(match);
    const word = beats.map((beat) => LETTER[beat.kind]).join("");
    expect(word).toMatch(/^IG(W(hg){1,3}RPT)+E$/);
    expect(word.match(/W/g)).toHaveLength(match.participants.length);

    let turn = 0;
    let round = 0;
    for (const beat of beats) {
      if (beat.kind === "walk") {
        turn += 1;
        round = 0;
      }
      if (beat.kind === "hint") round += 1;
      if (["intro", "gifts", "end"].includes(beat.kind)) {
        expect(beat.turn).toBeUndefined();
      } else {
        expect(beat.turn).toBe(turn);
      }
      if (beat.kind === "hint" || beat.kind === "guess") expect(beat.round).toBe(round);
      else expect(beat.round).toBeUndefined();
      expect(beat.fromSeq).toBeLessThanOrEqual(beat.toSeq);
    }
  });

  it.each(FIXTURE_NAMES)(
    "%s: todo evento está em exatamente um passo, menos draw_completed",
    (name) => {
      const match = loadFixture(name);
      const beats = buildBeats(match);
      const owner = new Map<number, number>();
      beats.forEach((beat, index) => {
        for (let seq = beat.fromSeq; seq <= beat.toSeq; seq++) {
          expect(owner.has(seq), `seq ${seq} em dois passos`).toBe(false);
          owner.set(seq, index);
        }
      });
      for (const event of match.events) {
        if (event.type === "draw_completed") {
          expect(owner.has(event.seq)).toBe(false);
          continue;
        }
        const index = owner.get(event.seq);
        expect(index, `${event.type} #${event.seq} sem passo`).toBeDefined();
        const beat = beats[index ?? -1];
        expect(beat?.kind).toBe(EVENT_BEAT[event.type]);
        if ("turn" in event) expect(beat?.turn).toBe(event.turn);
        if ("round" in event) expect(beat?.round).toBe(event.round);
      }
      expect(owner.size).toBe(match.events.length - 1);
    },
  );

  it("passo de palpites = todos os guess_made da rodada + round_scored", () => {
    const match = loadFixture("prototipo");
    for (const beat of buildBeats(match).filter((b) => b.kind === "guess")) {
      const events = match.events.filter((e) => e.seq >= beat.fromSeq && e.seq <= beat.toSeq);
      expect(events.map((e) => e.type)).toEqual([...Array(7).fill("guess_made"), "round_scored"]);
    }
  });

  it.each(FIXTURE_NAMES)("%s: determinístico e não altera a partida", (name) => {
    const match = loadFixture(name);
    const copy = structuredClone(match);
    expect(buildBeats(match)).toEqual(buildBeats(copy));
    expect(match).toEqual(copy);
  });

  it("mapeamento cobre todos os tipos de evento e só usa tipos de passo conhecidos", () => {
    for (const kind of Object.values(EVENT_BEAT)) {
      if (kind !== null) expect(BEAT_KINDS).toContain(kind);
    }
    expect(EVENT_BEAT.draw_completed).toBeNull();
  });
});

describe("delayFor", () => {
  it("usa o DELAY do protótipo", () => {
    expect(BEAT_DELAY_MS).toEqual({
      intro: 2600,
      gifts: 2600,
      walk: 2200,
      hint: 3800,
      guess: 4200,
      reveal: 3000,
      gift: 3400,
      thanks: 4200,
      end: 0,
    });
    for (const kind of BEAT_KINDS) expect(delayFor(kind)).toBe(BEAT_DELAY_MS[kind]);
  });
});
