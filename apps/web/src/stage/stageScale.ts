import { DESKTOP_LAYOUT } from "./geometry.ts";

// Página do desktop (tokens.css, @media do desktop): conteúdo de no máximo 1280 px com 24 px de
// respiro nas laterais; o palco tem borda de 2 px.
export const DESKTOP_MAX_WIDTH = 1280;
export const DESKTOP_GUTTER = 24;
const STAGE_BORDER = 2;
// Altura que fica fora do palco para o placar aparecer sem rolar o palco para fora da tela:
// respiro de cima (16) + topo (52) + 3 espaços de 16 + bordas do palco (4) + narração e controles
// (~92) + começo do placar (título e primeira linha, ~50).
export const DESKTOP_RESERVED_HEIGHT = 262;
// Abaixo disso o texto do palco fica pequeno demais (o menor texto do palco desktop tem 16 px,
// 16 × 0,7 = 11,2 px na tela): a página rola em vez de reduzir mais.
export const MIN_STAGE_SCALE = 0.7;

const round3 = (value: number) => Math.floor(value * 1000) / 1000;

// Escala do palco de 1200 x 720 no desktop: cabe na largura do conteúdo e deixa o começo do
// placar visível na altura da janela; nunca amplia (máximo 1) nem passa de MIN_STAGE_SCALE.
export function desktopStageScale(viewportWidth: number, viewportHeight: number): number {
  const width = Math.min(viewportWidth, DESKTOP_MAX_WIDTH) - 2 * DESKTOP_GUTTER - 2 * STAGE_BORDER;
  const byWidth = width / DESKTOP_LAYOUT.width;
  const byHeight = (viewportHeight - DESKTOP_RESERVED_HEIGHT) / DESKTOP_LAYOUT.height;
  return round3(Math.max(MIN_STAGE_SCALE, Math.min(1, byWidth, byHeight)));
}
