import type { PersistedLog, Persistence } from "./types.ts";

/** Keeps the log in memory only: a page reload starts again from the server. */
export function createMemoryPersistence(initial: PersistedLog | null = null): Persistence {
  let saved = initial;
  return {
    async load() {
      return saved && structuredClone(saved);
    },
    async save(log) {
      saved = structuredClone(log);
    },
  };
}
