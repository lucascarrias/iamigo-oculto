import { PlayerContractError, PlayerSetupError } from "./errors.ts";
import type { ActionAnswer, ActionRequest, GuessValue, MatchConfig } from "./machine.ts";
import { createMatchMachine } from "./machine.ts";
import type { EventMeta, Gift, Match, ParticipantId } from "./schema.ts";
import type { GiftView, GuessView, HintView, PlayerView, ThanksView } from "./views.ts";

// Envelope de toda resposta: quem não é LLM (como o ScriptedPlayer) não devolve `meta`.
export type Answer<T> = { value: T; meta?: EventMeta };

export interface Player<P> {
  id: ParticipantId;
  chooseGift(view: GiftView<P>): Promise<Answer<Gift>>;
  giveHint(view: HintView<P>): Promise<Answer<string>>;
  guess(view: GuessView<P>): Promise<Answer<GuessValue>>;
  thank(view: ThanksView<P>): Promise<Answer<string>>;
}

export type RunMatchConfig<P> = MatchConfig<P> & { players: readonly Player<P>[] };

// Confere que há exatamente um jogador para cada participante, antes de qualquer chamada.
function playersById<P>(
  participants: readonly ParticipantId[],
  players: readonly Player<P>[],
): Map<ParticipantId, Player<P>> {
  if (!Array.isArray(players)) throw new PlayerSetupError("Os jogadores devem ser uma lista");
  const known = new Set(participants);
  const byId = new Map<ParticipantId, Player<P>>();
  for (const player of players) {
    const id: unknown = typeof player === "object" && player !== null ? player.id : undefined;
    if (typeof id !== "string") throw new PlayerSetupError("Jogador sem id");
    if (byId.has(id)) throw new PlayerSetupError(`Jogador duplicado: ${id}`);
    if (!known.has(id)) throw new PlayerSetupError(`Jogador ${id} não é participante da partida`);
    byId.set(id, player);
  }
  const missing = participants.filter((id) => !byId.has(id));
  if (missing.length > 0)
    throw new PlayerSetupError(`Participantes sem jogador: ${missing.join(", ")}`);
  return byId;
}

function callPlayer<P>(player: Player<P>, view: PlayerView<P>): Promise<Answer<unknown>> {
  switch (view.action) {
    case "chooseGift":
      return player.chooseGift(view);
    case "giveHint":
      return player.giveHint(view);
    case "guess":
      return player.guess(view);
    case "thank":
      return player.thank(view);
  }
}

async function ask<P>(player: Player<P>, req: ActionRequest<P>): Promise<ActionAnswer> {
  const answer: unknown = await callPlayer(player, req.view);
  if (typeof answer !== "object" || answer === null || !("value" in answer))
    throw new PlayerContractError(
      `${req.view.action}: participante ${req.participant}: a resposta deve ser { value, meta? }`,
    );
  const { value, meta } = answer as Answer<unknown>;
  // A validação do valor e do `meta` é da máquina; aqui só se troca o envelope.
  return { requestId: req.requestId, value, ...(meta === undefined ? {} : { meta }) };
}

// Laço assíncrono sobre a máquina: pede, chama os jogadores do lote em paralelo e responde.
// Quem emite eventos é sempre a máquina, na ordem dos assentos.
export async function runMatch<P>(config: RunMatchConfig<P>): Promise<Match> {
  const { players, ...matchConfig } = config;
  const machine = createMatchMachine(matchConfig);
  const byId = playersById(
    matchConfig.participants.map((participant) => participant.id),
    players,
  );

  while (!machine.finished) {
    const answers = await Promise.all(
      machine.pending().map((req) => {
        const player = byId.get(req.participant);
        if (!player) throw new PlayerSetupError(`Participante sem jogador: ${req.participant}`);
        return ask(player, req);
      }),
    );
    machine.submit(answers);
  }
  return machine.toMatch();
}
