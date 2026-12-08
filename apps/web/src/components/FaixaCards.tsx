import type { ReactNode } from "react";
import { hitsSentence } from "../scene/narration.ts";
import type { Scene } from "../scene/scene.ts";

// Cartões da faixa abaixo do palco, depois da narração (telas mobile 1 a 3):
// - "Dicas anteriores" (passos de dica e de palpite), com o último resultado anunciado ao lado da
//   dica a que ele se refere;
// - "Comentários" dos palpites da rodada (passo de palpite), com quem comentou;
// - "Pontos da rodada" na revelação, agrupados pelos pontos ganhos.
// Tudo vem da `Scene`. Os cartões não ficam na região `aria-live` (só a narração é anunciada).
// Cartões longos não são cortados: a faixa cresce e a página rola acima dos controles fixos.

const FALLBACK_COLOR = "var(--track)";

// "A", "A e B", "A, B e C".
export function joinNames(names: readonly string[]): string {
  if (names.length <= 1) return names.join("");
  return `${names.slice(0, -1).join(", ")} e ${names.at(-1)}`;
}

function Card({ kind, title, children }: { kind: string; title: string; children: ReactNode }) {
  return (
    <section className="faixa-card" data-card={kind} aria-label={title}>
      <h2 className="faixa-card__title">{title}</h2>
      <ul className="faixa-card__items">{children}</ul>
    </section>
  );
}

function Item({ color, children }: { color: string; children: ReactNode }) {
  return (
    <li className="faixa-card__item">
      <span className="faixa-card__dot" style={{ background: color }} aria-hidden="true" />
      <span className="faixa-card__content">{children}</span>
    </li>
  );
}

export function FaixaCards({ scene }: { scene: Scene }) {
  const nameOf = (id: string) => scene.seats.find((seat) => seat.id === id)?.name ?? id;
  const colorOf = (id: string) =>
    scene.seats.find((seat) => seat.id === id)?.color ?? FALLBACK_COLOR;
  const cards: ReactNode[] = [];

  if (scene.previousHints.length > 0) {
    const result = scene.roundResult;
    cards.push(
      <Card key="hints" kind="hints" title="Dicas anteriores">
        {scene.previousHints.map((hint) => (
          <Item key={hint.round} color={FALLBACK_COLOR}>
            <b>{`Dica ${hint.round}:`}</b> <span>{hint.text}</span>
            {result !== null && result.round === hint.round ? (
              <span className="faixa-card__result" data-part="round-result">
                {hitsSentence(result.hits, result.total)}
              </span>
            ) : null}
          </Item>
        ))}
      </Card>,
    );
  }

  if (scene.comments.length > 0) {
    cards.push(
      <Card key="comments" kind="comments" title="Comentários">
        {scene.comments.map((comment) => (
          <Item key={comment.by} color={colorOf(comment.by)}>
            <b>{`${nameOf(comment.by)}:`}</b> <span>{comment.text}</span>
          </Item>
        ))}
      </Card>,
    );
  }

  if (scene.kind === "reveal") {
    // Pontos por assento (só da revelação em diante) e acerto/erro de `guessResults`.
    const groups = new Map<number, string[]>();
    for (const seat of scene.seats) {
      if (seat.pointsGained === null || seat.pointsGained <= 0) continue;
      groups.set(seat.pointsGained, [...(groups.get(seat.pointsGained) ?? []), seat.name]);
    }
    const missed = scene.guessResults
      .filter((entry) => entry.result === "miss")
      .map((entry) => nameOf(entry.seat));
    const points = [...groups.entries()].sort(([a], [b]) => b - a);
    if (points.length > 0 || missed.length > 0)
      cards.push(
        <Card key="points" kind="points" title="Pontos da rodada">
          {points.map(([gained, names]) => (
            <Item key={gained} color="var(--blue)">
              <b>{`+${gained}`}</b> <span>{joinNames(names)}</span>
            </Item>
          ))}
          {missed.length > 0 ? (
            <Item key="miss" color="var(--orange)">
              <b>{missed.length === 1 ? "Errou:" : "Erraram:"}</b> <span>{joinNames(missed)}</span>
            </Item>
          ) : null}
        </Card>,
      );
  }

  if (cards.length === 0) return null;
  return (
    <div className="faixa-cards" data-part="faixa-cards">
      {cards}
    </div>
  );
}
