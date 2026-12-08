// Semáforo simples (FIFO) para limitar chamadas simultâneas ao provedor.

export type Semaphore = {
  run<T>(task: () => Promise<T>): Promise<T>;
  /** Tarefas em execução agora (para testes e diagnóstico). */
  readonly active: number;
};

export function createSemaphore(max: number): Semaphore {
  if (!Number.isInteger(max) || max < 1) {
    throw new RangeError("maxConcurrency precisa ser um inteiro maior ou igual a 1.");
  }
  let active = 0;
  const waiting: Array<() => void> = [];

  return {
    get active() {
      return active;
    },
    async run<T>(task: () => Promise<T>): Promise<T> {
      if (active < max) {
        active++;
      } else {
        // A vaga é repassada diretamente por quem terminar (ordem de chegada preservada).
        await new Promise<void>((resolve) => waiting.push(resolve));
      }
      try {
        return await task();
      } finally {
        const next = waiting.shift();
        if (next !== undefined) next();
        else active--;
      }
    },
  };
}
