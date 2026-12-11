/**
 * Coalescência de buscas idênticas concorrentes no mesmo isolate.
 *
 * Sem isso, N usuários pedindo `leite` ao mesmo tempo em um cache miss
 * disparariam N coletas completas contra os catálogos. O mapa é local ao
 * isolate; a Cache API continua sendo a camada compartilhada.
 */

const inFlight = new Map<string, Promise<unknown>>();

export function runSingleFlight<T>(
  key: string,
  task: () => Promise<T>,
): Promise<T> {
  const current = inFlight.get(key);
  if (current !== undefined) return current as Promise<T>;

  const promise = task().finally(() => {
    if (inFlight.get(key) === promise) inFlight.delete(key);
  });

  inFlight.set(key, promise);
  return promise;
}

/** Usado apenas em testes. */
export function clearSingleFlight(): void {
  inFlight.clear();
}
