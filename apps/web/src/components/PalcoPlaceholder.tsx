import type { Scene } from "../scene/scene.ts";

// Marcador provisório do palco: só o tipo e o número do passo. O palco de verdade (assentos,
// balões) chega na M5-04 e substitui este componente inteiro.
export function PalcoPlaceholder({ scene }: { scene: Scene }) {
  return (
    <p className="placeholder" data-testid="palco-placeholder">
      Passo {scene.progress.index + 1}: {scene.kind}
    </p>
  );
}
