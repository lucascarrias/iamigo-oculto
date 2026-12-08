import type { ParticipantId } from "@iamigo/engine";
import {
  type CSSProperties,
  type ReactNode,
  type Ref,
  type RefObject,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import type { Scene } from "../scene/scene.ts";
import { mascotUrl } from "../stage/mascots.ts";

// Placar de detetives e ordem da festa (M5-07). Tudo vem da cena do passo (SPEC §7, plano M5 Q4):
// o placar de `scene.scores`, a ordem de `scene.partyOrder` e o detetive só com `scene.finished`.
// Dos participantes da partida só se lê o dossiê (mascote), que não é segredo.

export type ScoreParticipant = { id: ParticipantId; dossier: string };

export type RankingRow = {
  id: ParticipantId;
  name: string;
  color: string | null;
  points: number;
  // Posição com empates: quem empata divide a posição (1º, 1º, 3º…).
  position: number;
};

// Pontos em ordem decrescente; no empate vale a ordem dos assentos.
export function ranking(scene: Scene): RankingRow[] {
  const rows = scene.seats.map((seat, index) => ({
    index,
    id: seat.id,
    name: seat.name,
    color: seat.color,
    points: scene.scores[seat.id] ?? 0,
  }));
  rows.sort((a, b) => b.points - a.points || a.index - b.index);
  let position = 0;
  return rows.map((row, index) => {
    if (index === 0 || row.points !== rows[index - 1]?.points) position = index + 1;
    return { id: row.id, name: row.name, color: row.color, points: row.points, position };
  });
}

// "Detetive da festa" (SPEC §4.6): quem tem mais pontos no fim; num empate, todos os empatados.
export function detectives(scene: Scene): RankingRow[] {
  if (!scene.finished) return [];
  // Ninguém pontuou: não há detetive (nem "empate com 0 pontos").
  return ranking(scene).filter((row) => row.position === 1 && row.points > 0);
}

export type PartyOrderItem = {
  turn: number;
  label: string;
  status: "done" | "now" | "pending";
};

// Um item por turno, como a cena dá: nome de quem já se sabe, "?" para o resto.
export function partyOrderItems(scene: Scene): PartyOrderItem[] {
  const nameOf = (id: ParticipantId | null) =>
    id === null ? "?" : (scene.seats.find((seat) => seat.id === id)?.name ?? id);
  return scene.partyOrder.map((item, index) => {
    const turn = index + 1;
    const status =
      turn === scene.turn && !scene.finished ? "now" : item.to !== null ? "done" : "pending";
    return { turn, label: `${nameOf(item.from)} → ${nameOf(item.to)}`, status };
  });
}

const pointsWord = (points: number) => (points === 1 ? "ponto" : "pontos");
const listFormat = new Intl.ListFormat("pt-BR", { style: "long", type: "conjunction" });

function subtitle(scene: Scene): string {
  const rules = "3 pts na 1ª dica · 2 na 2ª · 1 na 3ª";
  const revealed = scene.seats.filter((seat) => seat.revealed).length;
  if (revealed === 0) return rules;
  const turns = revealed === 1 ? "turno" : "turnos";
  return `${rules} · após ${revealed} de ${scene.partyOrder.length} ${turns}`;
}

function DetectiveCard({ finished, winners }: { finished: boolean; winners: RankingRow[] }) {
  if (!finished) return null;
  const [first] = winners;
  if (!first)
    return (
      <div className="placar__detetive" data-testid="detetive">
        <p>Ninguém pontuou desta vez.</p>
      </div>
    );
  const names = listFormat.format(winners.map((row) => row.name));
  const tie = winners.length > 1;
  return (
    <div className="placar__detetive" data-testid="detetive">
      <h3>
        {tie ? "Detetives da festa" : "Detetive da festa"}: {names}
      </h3>
      <p>
        {tie
          ? `Empate com ${first.points} ${pointsWord(first.points)} cada, adivinhando os amigos ocultos dos outros.`
          : `${first.name} fez ${first.points} ${pointsWord(first.points)} adivinhando os amigos ocultos dos outros.`}
      </p>
    </div>
  );
}

function ScoreAvatar({ row, dossier }: { row: RankingRow; dossier: string | null }) {
  const url = mascotUrl(dossier, false);
  const color = row.color ?? "var(--track)";
  const style: CSSProperties = {
    background: url ? `color-mix(in srgb, ${color} 40%, #fff)` : color,
  };
  return (
    <span className="placar__avatar" style={style} aria-hidden="true">
      {url ? (
        <img src={url} alt="" draggable={false} />
      ) : (
        (Array.from(row.name.trim())[0] ?? "?").toLocaleUpperCase("pt-BR")
      )}
    </span>
  );
}

function ScoreContent({
  scene,
  participants,
  titleId,
  onClose,
  closeRef,
}: {
  scene: Scene;
  participants: readonly ScoreParticipant[];
  titleId: string;
  onClose?: () => void;
  closeRef?: Ref<HTMLButtonElement>;
}) {
  const rows = ranking(scene);
  const max = Math.max(1, ...rows.map((row) => row.points));
  const dossierOf = new Map(participants.map((p) => [p.id, p.dossier]));
  // Dois blocos: placar e ordem da festa. No painel (mobile) um embaixo do outro; na seção do
  // desktop, lado a lado.
  return (
    <>
      <div className="placar__bloco placar__bloco--ranking">
        <div className="placar__head">
          <h2 id={titleId}>Placar de detetives</h2>
          {onClose ? (
            <button
              ref={closeRef}
              type="button"
              className="placar__fechar"
              aria-label="Fechar"
              onClick={onClose}
            >
              <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
                <path d="M3 3l10 10M13 3L3 13" />
              </svg>
            </button>
          ) : null}
        </div>
        <p className="placar__regras">{subtitle(scene)}</p>
        <DetectiveCard finished={scene.finished} winners={detectives(scene)} />
        <ol className="placar__ranking">
          {rows.map((row) => (
            <li key={row.id} className="placar__linha" data-id={row.id}>
              <span className="placar__pos">{row.position}º</span>
              <ScoreAvatar row={row} dossier={dossierOf.get(row.id) ?? null} />
              <span className="placar__nome">{row.name}</span>
              <span className="placar__barra" aria-hidden="true">
                <span
                  style={{
                    width: `${Math.round((row.points / max) * 100)}%`,
                    background: row.color ?? "var(--track)",
                  }}
                />
              </span>
              <span className="placar__pts">
                {row.points}
                <span className="sr-only"> {pointsWord(row.points)}</span>
              </span>
            </li>
          ))}
        </ol>
      </div>
      <div className="placar__bloco placar__bloco--festa">
        <h3 className="placar__subtitulo">Ordem da festa</h3>
        <ol className="festa" aria-label="Ordem da festa">
          {partyOrderItems(scene).map((item) => (
            <li
              key={item.turn}
              className={`festa__item festa__item--${item.status}`}
              aria-current={item.status === "now" ? "step" : undefined}
            >
              {item.label}
            </li>
          ))}
        </ol>
      </div>
    </>
  );
}

// Mesmo breakpoint do @media do desktop em tokens.css (--desktop-min).
export const DESKTOP_QUERY = "(min-width: 900px)";

const FOCUSABLE =
  'button:not([disabled]), [href], input, select, textarea, [tabindex]:not([tabindex="-1"])';

export type ScoreSheetProps = {
  scene: Scene;
  participants: readonly ScoreParticipant[];
  variant: "sheet" | "section";
  // Só no "sheet": fecha o painel (Esc, fundo, botão Fechar).
  onClose?: () => void;
  id?: string;
};

// "section": seção fixa (desktop). "sheet": painel modal que sobe de baixo (mobile), com fundo
// escurecido, foco preso, Esc fecha e rolagem da página travada enquanto aberto.
export function ScoreSheet({ scene, participants, variant, onClose, id }: ScoreSheetProps) {
  const titleId = useId();
  if (variant === "section")
    return (
      <section id={id} className="placar placar--secao" aria-labelledby={titleId}>
        <ScoreContent scene={scene} participants={participants} titleId={titleId} />
      </section>
    );
  return (
    <SheetDialog id={id} titleId={titleId} onClose={onClose ?? (() => {})}>
      {(closeRef) => (
        <ScoreContent
          scene={scene}
          participants={participants}
          titleId={titleId}
          onClose={onClose ?? (() => {})}
          closeRef={closeRef}
        />
      )}
    </SheetDialog>
  );
}

function SheetDialog({
  id,
  titleId,
  onClose,
  children,
}: {
  id?: string;
  titleId: string;
  onClose: () => void;
  children: (closeRef: RefObject<HTMLButtonElement | null>) => ReactNode;
}) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  // Foco entra no painel; rolagem da página travada até fechar (ou desmontar).
  useEffect(() => {
    closeRef.current?.focus();
    const body = document.body;
    const previous = body.style.overflow;
    body.style.overflow = "hidden";
    return () => {
      body.style.overflow = previous;
    };
  }, []);

  // Teclado no documento inteiro (o foco pode ter caído no <body> por um clique):
  // Esc fecha; Tab e Shift+Tab giram dentro do painel. Se o foco escapar para fora (focusin),
  // volta para o painel.
  useEffect(() => {
    const focusables = () =>
      Array.from(dialogRef.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? []);
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onCloseRef.current();
        return;
      }
      const dialog = dialogRef.current;
      if (event.key !== "Tab" || !dialog) return;
      const items = focusables();
      const first = items[0];
      const last = items.at(-1);
      event.preventDefault();
      if (!first || !last) {
        dialog.focus();
        return;
      }
      const active = document.activeElement;
      const index = active instanceof HTMLElement ? items.indexOf(active) : -1;
      if (index === -1) (event.shiftKey ? last : first).focus();
      else if (event.shiftKey) (items[index - 1] ?? last).focus();
      else (items[index + 1] ?? first).focus();
    };
    const onFocusIn = (event: FocusEvent) => {
      const dialog = dialogRef.current;
      if (!dialog || !(event.target instanceof Node) || dialog.contains(event.target)) return;
      (focusables()[0] ?? dialog).focus();
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("focusin", onFocusIn);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("focusin", onFocusIn);
    };
  }, []);

  return (
    <div className="sheet-camada">
      <div className="sheet-fundo" aria-hidden="true" onClick={onClose} />
      <div
        ref={dialogRef}
        id={id}
        className="placar placar--sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
      >
        <div className="placar__alca" aria-hidden="true" />
        {children(closeRef)}
      </div>
    </div>
  );
}

// Botão "Placar" do topo + painel (mobile). Fechar devolve o foco ao botão.
export function ScoreSheetHost({
  scene,
  participants,
}: {
  scene: Scene;
  participants: readonly ScoreParticipant[];
}) {
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const dialogId = useId();
  const close = useCallback(() => setOpen(false), []);

  // Devolve o foco ao botão depois que o painel desmonta (antes disso a guarda de foco do painel
  // o puxaria de volta).
  const wasOpen = useRef(false);
  useEffect(() => {
    if (wasOpen.current && !open) buttonRef.current?.focus();
    wasOpen.current = open;
  }, [open]);

  // Ao passar para o desktop o botão some (a seção fixa assume): fecha o painel, para a página
  // não ficar travada atrás de um diálogo sem botão.
  useEffect(() => {
    if (!open || typeof window.matchMedia !== "function") return;
    const query = window.matchMedia(DESKTOP_QUERY);
    const onChange = () => {
      if (query.matches) close();
    };
    onChange();
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, [open, close]);

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        className="placar-botao"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? dialogId : undefined}
        onClick={() => setOpen(true)}
      >
        <svg width="18" height="18" viewBox="0 0 20 20" aria-hidden="true">
          <path d="M5 3h10v4a5 5 0 0 1-10 0zM10 12v3M6 17h8M5 5H2.5a2.5 2.5 0 0 0 2.5 3.5M15 5h2.5A2.5 2.5 0 0 1 15 8.5" />
        </svg>
        Placar
      </button>
      {open
        ? createPortal(
            <ScoreSheet
              scene={scene}
              participants={participants}
              variant="sheet"
              onClose={close}
              id={dialogId}
            />,
            document.body,
          )
        : null}
    </>
  );
}
