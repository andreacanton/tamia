/**
 * In-process notifier: request handlers call `notify()` after storing events and every
 * open stream wakes up to read what is new from the database. The hub carries no data,
 * so a stream can never miss or duplicate an event.
 */
export interface Hub {
  /** Calls `listener` on every `notify()` until the returned function is called. */
  subscribe(listener: () => void): () => void;
  notify(): void;
}

export function createHub(): Hub {
  const listeners = new Set<() => void>();
  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    notify() {
      for (const l of [...listeners]) l();
    },
  };
}
