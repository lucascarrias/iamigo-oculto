// Perfil que os prompts leem de cada participante. É estrutural: os dossiês (SPEC §9) já
// satisfazem este formato, então o CLI passa o dossiê direto, sem que `players` dependa do
// pacote de dossiês (AGENTS.md: direção das dependências).

export type FactLevel = "obscure" | "medium" | "easy";

export type ProfileFact = { level: FactLevel; text: string };

export type PlayerProfile = {
  name: string;
  lab: string;
  persona: string;
  aliases: string[];
  /** Pistas que entregam demais: proibidas nas dicas 1 e 2, liberadas na 3ª (SPEC §8). */
  giveaways?: string[];
  facts: ProfileFact[];
  roast: string[];
};
