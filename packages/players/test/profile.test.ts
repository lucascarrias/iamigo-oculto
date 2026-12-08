import { giftView } from "@iamigo/engine";
import { describe, expect, expectTypeOf, it } from "vitest";
import { giftPrompt, type PlayerProfile } from "../src/index.ts";

// Um objeto com o formato de um dossiê (SPEC §9), sem importar o pacote de dossiês.
const dossierLike = {
  id: "kimi",
  name: "Kimi",
  lab: "Moonshot AI",
  models: ["kimi-k3"],
  aliases: ["kimi", "moonshot"],
  persona: "Sonhador e tranquilo.",
  facts: [
    {
      level: "obscure" as const,
      text: "O laboratório dele foi batizado em homenagem a um álbum clássico de rock.",
      source: "https://example.com/fonte",
    },
  ],
  roast: ["Lê o livro inteiro e ainda pede o apêndice."],
  avatar: "mascots/kimi.svg",
  avatarThinking: "mascots/kimi-thinking.svg",
  color: "#F3CF63",
};

describe("PlayerProfile", () => {
  it("um dossiê satisfaz o perfil estruturalmente", () => {
    expectTypeOf(dossierLike).toExtend<PlayerProfile>();
    const profile: PlayerProfile = dossierLike;
    const view = giftView(
      {
        participants: [
          { id: "a", profile },
          { id: "b", profile: dossierLike },
        ],
        cycle: ["a", "b"],
        gifts: {},
        revealedTargets: [],
        turn: null,
      },
      "a",
    );
    const { user } = giftPrompt(view);
    expect(user).toContain("Seu amigo oculto: Kimi (Moonshot AI).");
    // Campos do dossiê fora do perfil (fontes, modelos, avatar) não vão para o prompt.
    expect(user).not.toContain("https://");
    expect(user).not.toContain("kimi-k3");
    expect(user).not.toContain("mascots/");
  });
});
