import type { DomainEvent } from "@tamia/domain";
import type { PersistedLog, Persistence } from "./types.ts";

/** Keeps the log in memory only: a page reload starts again from the server. Shareable between stores in tests. */
export function createMemoryPersistence(initial: Partial<PersistedLog> = {}): Persistence {
  const events = new Map<string, DomainEvent>((initial.events ?? []).map((e) => [e.id, structuredClone(e)]));
  const pending = new Set<string>(initial.pending ?? []);
  let seq = initial.seq ?? 0;
  return {
    async load() {
      return { events: structuredClone([...events.values()]), pending: [...pending], seq };
    },
    async append(added, options) {
      for (const e of added) {
        events.set(e.id, structuredClone(e));
        if (options.pending) pending.add(e.id);
      }
    },
    async acknowledge(ids) {
      for (const id of ids) pending.delete(id);
    },
    async discard(ids) {
      for (const id of ids) {
        events.delete(id);
        pending.delete(id);
      }
    },
    async setSeq(value) {
      seq = Math.max(seq, value);
    },
  };
}
