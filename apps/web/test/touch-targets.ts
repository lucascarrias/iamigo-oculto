// Alvos de toque (M5-09): cada tipo de elemento interativo do app, as regras de CSS que dão o
// tamanho dele (na ordem do arquivo) e, quando a largura não está no CSS, por que ela passa de
// 44 px. a11y-dom.test.tsx garante que todo `a[href]`/`button` renderizado casa com uma entrada;
// a11y-targets.test.ts confere o tamanho de cada entrada no CSS.

export type TouchTarget = {
  // Seletor que identifica o elemento no DOM.
  match: string;
  // Seletores das regras de CSS (de topo) que valem para ele, na ordem em que aparecem.
  rules: string[];
  // Largura vinda do layout ou do conteúdo (o happy-dom não mede).
  widthByLayout?: string;
};

export const TOUCH_TARGETS: TouchTarget[] = [
  { match: ".skip-link", rules: [".skip-link"] },
  { match: ".voltar", rules: [".topo a", ".voltar"] },
  {
    match: ".topo .logo",
    rules: [".topo a", ".logo", ".topo .logo"],
    widthByLayout: "texto de 16-20 px, nunca menor que ~60 px (score-sheet-css.test.ts)",
  },
  {
    match: ".placar-botao",
    rules: ["button", ".placar-botao"],
    widthByLayout: "padding 12 + ícone 18 + 4 + texto 'Placar' + 12 px, bem acima de 44 px",
  },
  { match: ".ctrl-step", rules: ["button", ".ctrl-step"] },
  { match: ".ctrl-play", rules: ["button", ".ctrl-play"] },
  { match: ".ctrl-speed", rules: ["button", ".ctrl-speed"] },
  { match: ".placar__fechar", rules: ["button", ".placar__fechar"] },
  { match: ".estado .btn", rules: ["button", ".estado .btn"] },
  {
    match: ".partida",
    rules: [".partida"],
    widthByLayout: "cartão em grid que ocupa a linha inteira da lista",
  },
];
