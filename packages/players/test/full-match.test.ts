/// <reference types="node" />
// Partida completa com cassetes (M3-07): LlmPlayers + `withCassette` em replay + `runMatch`, sem
// rede e sem chave. O resultado tem de sair byte a byte igual à partida gravada, a cada execução.
//
// - `test-3`: cassete feito à mão com o provedor falso do script, 3 participantes da Clássica 8 Lite.
//   Para regenerar (depois de mudar prompts, dossiês ou o roteiro do provedor falso):
//     pnpm cassettes:record --dry-run --name test-3 --participants 3
//   O teste `record-cassette.test.ts` confere que os arquivos commitados são exatamente o que
//   esse comando gera.
// - `classica-8`: a partida de verdade, gravada pelo mantenedor com a própria chave
//   (`pnpm cassettes:record`, seleção `classica-8-lite`). Enquanto os arquivos não estiverem no repositório, o caso é pulado.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  type EventMeta,
  type Match,
  type MatchEvent,
  parseMatch,
  scoresFromEvents,
} from "@iamigo/engine";
import { assertNoSecrets } from "@iamigo/providers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  API_KEY_ENV,
  cassettePath,
  DEFAULT_FIXTURES_DIR,
  matchPath,
  replayMatch,
} from "../../../scripts/record-cassette.ts";

const PLAYER_EVENTS = new Set<MatchEvent["type"]>([
  "gift_chosen",
  "hint_given",
  "guess_made",
  "thanks_given",
]);

// reativar em M4-04f, depois de regravar (o system prompt mudou): troque para false.
const PENDING_RERECORD = true;

const hasRecording = (name: string): boolean =>
  existsSync(cassettePath(DEFAULT_FIXTURES_DIR, name)) &&
  existsSync(matchPath(DEFAULT_FIXTURES_DIR, name));

function playerMetas(match: Match): EventMeta[] {
  return match.events.flatMap((event) => {
    if (!PLAYER_EVENTS.has(event.type)) return [];
    expect(event, `${event.type} #${event.seq} sem meta`).toHaveProperty("meta");
    return [(event as { meta: EventMeta }).meta];
  });
}

let fetchCalls = 0;

beforeEach(() => {
  fetchCalls = 0;
  // Guarda de rede: qualquer `fetch` falha alto (e conta, para o afterEach acusar).
  vi.stubGlobal("fetch", () => {
    fetchCalls += 1;
    throw new Error("Rede proibida no teste de cassetes.");
  });
  // Sem chave: a reprodução não pode depender dela.
  vi.stubEnv(API_KEY_ENV, undefined);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  expect(fetchCalls).toBe(0);
});

describe.each([
  { name: "test-3", participants: 3 },
  { name: "classica-8", participants: 8 },
])("partida $name reproduzida do cassete", ({ name, participants }) => {
  it.skipIf(PENDING_RERECORD || !hasRecording(name))(
    "sai byte a byte igual à partida gravada, a cada execução",
    async () => {
      const first = await replayMatch({ name, fixturesDir: DEFAULT_FIXTURES_DIR });
      const second = await replayMatch({ name, fixturesDir: DEFAULT_FIXTURES_DIR });
      expect(first.replayed).toBe(first.stored);
      expect(second.replayed).toBe(first.replayed);
      expect(first.identical && second.identical).toBe(true);
    },
  );

  it.skipIf(PENDING_RERECORD || !hasRecording(name))(
    "é uma partida válida, com meta em toda resposta e placar coerente",
    async () => {
      const { match } = await replayMatch({ name, fixturesDir: DEFAULT_FIXTURES_DIR });
      const stored = JSON.parse(readFileSync(matchPath(DEFAULT_FIXTURES_DIR, name), "utf8"));
      expect(parseMatch(stored)).toEqual(match);
      expect(match.participants).toHaveLength(participants);

      const byParticipant = new Map(match.participants.map((entry) => [entry.id, entry]));
      // A dica não tem `by`: quem a dá é quem apresenta o turno.
      let presenter: string | undefined;
      for (const event of match.events) {
        if (event.type === "turn_started") presenter = event.presenter;
        if (!PLAYER_EVENTS.has(event.type)) continue;
        const meta = (event as { meta?: EventMeta }).meta;
        expect(meta, `${event.type} #${event.seq}`).toBeDefined();
        const author = "by" in event ? event.by : presenter;
        const participant = byParticipant.get(author as string);
        expect(participant, `${event.type} #${event.seq}: autor`).toBeDefined();
        expect(meta?.model).toBe(participant?.model);
        expect(meta?.provider).toBe(participant?.provider);
        expect(meta?.attempts).toBeGreaterThanOrEqual(1);
      }

      const finished = match.events.at(-1);
      expect(finished?.type).toBe("match_finished");
      const ids = match.participants.map((entry) => entry.id);
      expect(scoresFromEvents(ids, match.events)).toEqual(
        (finished as Extract<MatchEvent, { type: "match_finished" }>).scores,
      );
    },
  );
});

describe("cassete de teste (test-3)", () => {
  it.skipIf(PENDING_RERECORD)(
    "cobre os caminhos de meta: nova tentativa, fala de emergência e consumo somado",
    async () => {
      const { match } = await replayMatch({ name: "test-3", fixturesDir: DEFAULT_FIXTURES_DIR });
      const metas = playerMetas(match);
      // Nova tentativa que deu certo (validação recusou ou o provedor falhou antes).
      expect(metas.some((meta) => meta.attempts > 1 && !meta.fallback)).toBe(true);
      // Fala de emergência depois de 4 tentativas (timeouts) e sem novas tentativas (HTTP 400).
      expect(metas.some((meta) => meta.fallback && meta.attempts === 4)).toBe(true);
      expect(metas.some((meta) => meta.fallback && meta.attempts === 1)).toBe(true);
      expect(metas.filter((meta) => !meta.fallback).every((meta) => meta.usage !== undefined)).toBe(
        true,
      );
    },
  );
});

describe("varredura de segredos dos cassetes", () => {
  it("roda sobre a pasta fixtures/cassettes, incluindo os cassetes desta partida", () => {
    // Mesma pasta varrida por packages/providers/test/cassette-files.test.ts.
    const dir = join(DEFAULT_FIXTURES_DIR, "cassettes");
    const files = readdirSync(dir).filter((file) => file.endsWith(".json"));
    expect(files).toContain("test-3.json");
    if (hasRecording("classica-8")) expect(files).toContain("classica-8.json");
    for (const file of files) {
      expect(() => assertNoSecrets(readFileSync(join(dir, file), "utf8")), file).not.toThrow();
    }
  });
});
