// Teste metamórfico de spoiler (plano M5, Q9). Para cada passo de cada fixture:
//
// 1. Mutação de segredos: troca, mantendo a partida válida no schema (`parseMatch`) e a mesma
//    sequência de tipos de evento (logo os mesmos passos), tudo o que ainda é segredo no passo:
//    - o ciclo de `draw_completed` (sempre);
//    - o conteúdo de todo presente ainda não entregue até o passo (mesmo que o `gift_chosen`
//      esteja no passado);
//    - em todo evento depois do passo: alvo revelado (o que inclui o alvo do turno atual antes da
//      revelação e, com ele, o acerto/erro dos palpites já feitos), quem recebe o presente, quem
//      apresenta os próximos turnos, palpites, comentários, dicas, acertos anunciados,
//      agradecimentos e placar final;
//    - `at` e `meta` de todos os eventos, que a tela nunca mostra.
//    A cena do passo tem de ser idêntica (deep-equal) à da partida original.
// 2. Truncamento: a partida cortada logo depois do passo (também válida no schema) tem de dar a
//    mesma cena, salvo `progress.total`, que conta os passos da partida inteira.
//
// Se a cena lesse o sorteio, um presente embrulhado, um alvo futuro ou colorisse palpites antes
// da revelação, a mutação mudaria a cena e o teste falharia.
import { type Match, type MatchEvent, parseMatch } from "@iamigo/engine";
import { describe, expect, it } from "vitest";
import { buildBeats } from "../src/scene/beats.ts";
import { sceneAt } from "../src/scene/scene.ts";
import { FIXTURE_NAMES, loadFixture } from "./scene-fixtures.ts";

const AT = "2001-01-01T00:00:00.000Z";

function mutateSecrets(match: Match, toSeq: number): Match {
  const ids = match.participants.map((participant) => participant.id);
  // Outro participante, diferente de `avoid` e de `id`, determinístico.
  const other = (id: string, avoid: string) =>
    ids.find((candidate) => candidate !== id && candidate !== avoid) ?? id;
  const next = (id: string) => ids[(ids.indexOf(id) + 1) % ids.length] ?? id;
  const delivered = new Set(
    match.events.flatMap((event) =>
      event.type === "gift_delivered" && event.seq <= toSeq ? [event.from] : [],
    ),
  );

  const events = match.events.map((original): MatchEvent => {
    const event = structuredClone(original);
    event.at = AT;
    if ("meta" in event && event.meta) {
      event.meta = { ...event.meta, fallback: !event.meta.fallback, latencyMs: 1, attempts: 4 };
    }
    if (event.type === "draw_completed") {
      const [first, ...rest] = event.cycle;
      return { ...event, cycle: [first ?? "", ...rest.reverse()] };
    }
    if (event.type === "gift_chosen" && !delivered.has(event.by)) {
      return {
        ...event,
        gift: { name: `Segredo de ${event.by}`, line: `Linha secreta de ${event.by}` },
      };
    }
    if (event.seq <= toSeq) return event;
    switch (event.type) {
      case "turn_started":
        return { ...event, presenter: next(event.presenter) };
      case "hint_given":
        return { ...event, text: `O meu amigo oculto é segredo ${event.seq}` };
      case "guess_made":
        return { ...event, target: next(event.target), quip: `Comentário futuro ${event.seq}` };
      case "round_scored":
        return { ...event, hits: (event.hits + 1) % (event.total + 1) };
      case "friend_revealed":
        return { ...event, target: other(event.target, event.presenter) };
      case "gift_delivered":
        return { ...event, to: other(event.to, event.from) };
      case "thanks_given":
        return { ...event, by: next(event.by), text: `Agradecimento futuro ${event.seq}` };
      case "match_finished":
        return {
          ...event,
          scores: Object.fromEntries(Object.entries(event.scores).map(([id, s]) => [id, s + 1])),
        };
      default:
        return event;
    }
  });
  return parseMatch({ ...match, events });
}

function truncate(match: Match, toSeq: number): Match {
  return parseMatch({ ...match, events: match.events.filter((event) => event.seq <= toSeq) });
}

describe.each(FIXTURE_NAMES)("spoiler: %s", (name) => {
  const match = loadFixture(name);
  const beats = buildBeats(match);
  const cases = beats.map((beat, index) => ({ index, label: `${beat.kind} #${index}`, beat }));

  it.each(cases)("$label: segredos trocados não mudam a cena", ({ index, beat }) => {
    const mutated = mutateSecrets(match, beat.toSeq);
    expect(buildBeats(mutated)).toEqual(beats);
    expect(sceneAt(mutated, index)).toEqual(sceneAt(match, index));
  });

  it.each(cases)("$label: partida cortada no passo dá a mesma cena", ({ index, beat }) => {
    const { progress, ...scene } = sceneAt(match, index);
    const { progress: cutProgress, ...cut } = sceneAt(truncate(match, beat.toSeq), index);
    expect(cut).toEqual(scene);
    expect(cutProgress.index).toBe(progress.index);
  });

  it("as mutações mudam de fato a partida e a cena final", () => {
    const first = beats[0];
    if (!first) throw new Error("sem passos");
    const mutated = mutateSecrets(match, first.toSeq);
    expect(mutated).not.toEqual(match);
    expect(sceneAt(mutated, beats.length - 1)).not.toEqual(sceneAt(match, beats.length - 1));
  });

  it("nenhum campo guarda o alvo do turno nem presentes embrulhados antes da hora", () => {
    const targets = new Map<number, string>();
    for (const event of match.events)
      if (event.type === "friend_revealed") targets.set(event.turn, event.target);

    beats.forEach((beat, index) => {
      const scene = sceneAt(match, index);
      const shown = JSON.stringify(scene);
      const deliveredFrom = new Set(
        match.events.flatMap((e) =>
          e.type === "gift_delivered" && e.seq <= beat.toSeq ? [e.from] : [],
        ),
      );
      const shownGifts = new Set(
        match.events.flatMap((e) =>
          e.type === "gift_chosen" && deliveredFrom.has(e.by) ? [e.gift.name, e.gift.line] : [],
        ),
      );
      for (const event of match.events) {
        if (event.type !== "gift_chosen" || deliveredFrom.has(event.by)) continue;
        // Um texto igual ao de um presente já entregue (em outras partidas pode haver repetidos) não conta.
        for (const text of [event.gift.name, event.gift.line])
          if (!shownGifts.has(text)) expect(shown, `presente de ${event.by}`).not.toContain(text);
      }

      const revealedNow = beat.kind === "reveal" || beat.kind === "gift" || beat.kind === "thanks";
      if (beat.turn === undefined || revealedNow) return;
      const target = targets.get(beat.turn);
      expect(scene.target).toBeNull();
      expect(scene.guessResults).toEqual([]);
      expect(scene.partyOrder[beat.turn - 1]?.to).toBeNull();
      expect(scene.partyOrder[beat.turn]?.from ?? null).toBeNull();
      expect(scene.partyOrder.some((item) => item.to === target)).toBe(false);
      expect(
        scene.seats.some((seat) => seat.state === "target" || seat.pointsGained !== null),
      ).toBe(false);
      expect(scene.center).toHaveLength(1);
    });
  });
});
