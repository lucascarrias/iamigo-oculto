import type { MouseEvent } from "react";

// Id do `<main>` de cada rota (lista e player): alvo do link "Ir para o conteúdo".
export const MAIN_ID = "conteudo";

// Primeiro item da ordem de tabulação, visível só com foco. O roteamento é por hash, então o
// link não pode trocar o hash (cairia na lista): ele só move o foco para o `<main>`.
export function SkipLink() {
  const onClick = (event: MouseEvent<HTMLAnchorElement>) => {
    const main = document.getElementById(MAIN_ID);
    if (!main) return;
    event.preventDefault();
    main.focus();
  };
  return (
    <a className="skip-link" href={`#${MAIN_ID}`} onClick={onClick}>
      Ir para o conteúdo
    </a>
  );
}
