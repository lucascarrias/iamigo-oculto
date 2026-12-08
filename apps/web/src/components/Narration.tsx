import { useAnnouncement } from "../hooks/useAnnouncement.ts";

// Narração da faixa. Duas cópias do mesmo texto, sem leitura dupla:
// - a visível acompanha o passo na hora e fica escondida dos leitores de tela;
// - a única região `aria-live` da página, só para leitores de tela, segue a política de
//   `useAnnouncement` (sem fila de textos velhos) e é a que a leitura normal encontra, na mesma
//   posição, entre o palco e os cartões da faixa.
export function Narration({ text }: { text: string }) {
  const announced = useAnnouncement(text);
  return (
    <>
      <p className="narracao" aria-hidden="true">
        {text}
      </p>
      <p className="sr-only" aria-live="polite" aria-atomic="true" data-part="narration-live">
        {announced}
      </p>
    </>
  );
}
