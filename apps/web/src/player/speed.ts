// Velocidade da reprodução automática (M5-11): lógica pura, sem React nem DOM. O usuário
// alterna entre as velocidades da lista; o tempo de cada passo é o do seu tipo dividido pela
// velocidade. A escolha fica salva no navegador (quando dá) e vale para todas as partidas.

export const PLAYBACK_SPEEDS = [0.5, 1, 1.5, 2] as const;

export type PlaybackSpeed = (typeof PLAYBACK_SPEEDS)[number];

export const DEFAULT_SPEED: PlaybackSpeed = 1;

// Chave no localStorage.
export const SPEED_STORAGE_KEY = "iamigo:velocidade";

// Só o pedaço do `Storage` (localStorage) que o player usa; os testes passam um objeto simples.
export type SpeedStorage = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
};

export function isPlaybackSpeed(value: unknown): value is PlaybackSpeed {
  return (PLAYBACK_SPEEDS as readonly unknown[]).includes(value);
}

// Próxima velocidade da lista, voltando à primeira depois da última. Um valor fora da lista
// recomeça do padrão.
export function nextSpeed(speed: PlaybackSpeed): PlaybackSpeed {
  const at = PLAYBACK_SPEEDS.indexOf(speed);
  if (at < 0) return DEFAULT_SPEED;
  return PLAYBACK_SPEEDS[(at + 1) % PLAYBACK_SPEEDS.length] as PlaybackSpeed;
}

// Tempo (ms) de um passo na velocidade escolhida, arredondado para o milissegundo.
export function scaleDelay(ms: number, speed: PlaybackSpeed): number {
  return Math.round(ms / speed);
}

// Texto da velocidade em pt-BR: "0,5×", "1×", "1,5×", "2×".
export function formatSpeed(speed: PlaybackSpeed): string {
  return `${String(speed).replace(".", ",")}×`;
}

// Lê o valor salvo; qualquer coisa fora da lista (ausente, lixo, número que não é uma das
// velocidades) vira o padrão.
export function parseSpeed(raw: string | null | undefined): PlaybackSpeed {
  if (raw === null || raw === undefined || raw.trim() === "") return DEFAULT_SPEED;
  const value = Number(raw);
  return isPlaybackSpeed(value) ? value : DEFAULT_SPEED;
}

// Lê a velocidade salva. Sem storage, ou se ele lançar (modo privado, cookies bloqueados), usa
// o padrão.
export function loadSpeed(storage: SpeedStorage | null): PlaybackSpeed {
  if (storage === null) return DEFAULT_SPEED;
  try {
    return parseSpeed(storage.getItem(SPEED_STORAGE_KEY));
  } catch {
    return DEFAULT_SPEED;
  }
}

// Salva a velocidade; falhar ao salvar (cota, storage bloqueado) não atrapalha a reprodução.
export function saveSpeed(storage: SpeedStorage | null, speed: PlaybackSpeed): void {
  if (storage === null) return;
  try {
    storage.setItem(SPEED_STORAGE_KEY, String(speed));
  } catch {
    // sem persistência: a escolha vale só até recarregar a página
  }
}
