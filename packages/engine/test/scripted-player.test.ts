import * as testingEntry from "@iamigo/engine/testing";
import { describe, expect, it } from "vitest";
import * as barrel from "../src/index.ts";
import {
  type GiftView,
  type GuessView,
  giftView,
  guessView,
  type PlayerView,
  type ViewSource,
} from "../src/index.ts";
import { createScriptedPlayer, type PlayerScript } from "../src/testing/index.ts";

type Profile = { secret: string };

// Fonte mínima: 3 participantes, ciclo a→b→c→a, turno de "a" na 1ª dica.
const source: ViewSource<Profile> = {
  participants: ["a", "b", "c"].map((id) => ({ id, profile: { secret: `perfil-${id}` } })),
  cycle: ["a", "b", "c"],
  gifts: {},
  revealedTargets: [],
  turn: { presenter: "a", hints: ["O meu amigo oculto, dica 1"], guesses: [], roundHits: [] },
};
const giftOf = (id: string): GiftView<Profile> => giftView(source, id);
const guessOf = (id: string): GuessView<Profile> => guessView(source, id);

describe("ScriptedPlayer", () => {
  it("consome as respostas na ordem das chamadas, separadamente por ação", async () => {
    const player = createScriptedPlayer<Profile>("b", {
      gifts: [
        { name: "um", line: "primeiro" },
        { name: "dois", line: "segundo" },
      ],
      guesses: [{ target: "c", quip: "hmm" }, { target: "b" }],
    });
    expect(await player.chooseGift(giftOf("b"))).toStrictEqual({
      value: { name: "um", line: "primeiro" },
    });
    expect(await player.guess(guessOf("b"))).toStrictEqual({ value: { target: "c", quip: "hmm" } });
    expect(await player.chooseGift(giftOf("b"))).toStrictEqual({
      value: { name: "dois", line: "segundo" },
    });
    expect(await player.guess(guessOf("b"))).toStrictEqual({ value: { target: "b" } });
    expect(player.id).toBe("b");
  });

  it("falha em pt-BR com o jogador e a ação quando o roteiro acaba", async () => {
    const player = createScriptedPlayer<Profile>("b", { guesses: [{ target: "c" }] });
    await player.guess(guessOf("b"));
    await expect(player.guess(guessOf("b"))).rejects.toThrow(
      "Jogador roteirizado b: roteiro esgotado para guess (guesses), chamada 2",
    );
    await expect(player.chooseGift(giftOf("b"))).rejects.toThrow(
      "Jogador roteirizado b: roteiro esgotado para chooseGift (gifts), chamada 1",
    );
  });

  it("não altera o roteiro recebido", async () => {
    const script: PlayerScript = {
      gifts: [{ name: "um", line: "primeiro" }],
      hints: ["O meu amigo oculto, dica 1"],
      guesses: [{ target: "c" }],
      thanks: ["Obrigado!"],
    };
    const before = structuredClone(script);
    const player = createScriptedPlayer<Profile>("b", script);
    await player.chooseGift(giftOf("b"));
    await player.guess(guessOf("b"));
    expect(script).toStrictEqual(before);

    // Um segundo jogador com o mesmo roteiro começa do início.
    const again = createScriptedPlayer<Profile>("b", script);
    expect(await again.chooseGift(giftOf("b"))).toStrictEqual({
      value: { name: "um", line: "primeiro" },
    });
  });

  it("na forma de função, recebe a view e devolve o valor sem meta", async () => {
    const seen: PlayerView<Profile>[] = [];
    const player = createScriptedPlayer<Profile>("b", (view) => {
      seen.push(view);
      return view.action === "guess" ? { target: view.self.id } : `resposta para ${view.action}`;
    });
    const gift = giftOf("b");
    const guess = guessOf("b");
    const giftAnswer = await player.chooseGift(gift);
    const guessAnswer = await player.guess(guess);
    expect(seen).toHaveLength(2);
    expect(seen[0]).toBe(gift);
    expect(seen[1]).toBe(guess);
    expect(giftAnswer).toStrictEqual({ value: "resposta para chooseGift" });
    expect(guessAnswer).toStrictEqual({ value: { target: "b" } });
    expect("meta" in giftAnswer).toBe(false);
    expect("meta" in guessAnswer).toBe(false);
  });
});

describe("pontos de entrada", () => {
  it("createScriptedPlayer sai só de @iamigo/engine/testing", () => {
    expect("createScriptedPlayer" in barrel).toBe(false);
    expect("runMatch" in barrel).toBe(true);
    expect("PlayerSetupError" in barrel).toBe(true);
    expect(testingEntry.createScriptedPlayer).toBe(createScriptedPlayer);
  });
});
