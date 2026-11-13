import { applyEvents, DomainState, plan, type DomainEvent, type Intent } from "@tamia/domain";
import { createMemoryPersistence } from "./persistence.ts";
import type { Persistence, StoreState, SyncStatus, Transport } from "./types.ts";

export interface StoreOptions {
  /** Stable id of this device. */
  clientId: string;
  transport: Transport;
  /** Defaults to memory: the log is reloaded from the server on start. */
  persistence?: Persistence;
  now?: () => number;
  newId?: () => string;
}

export interface Store {
  getState(): StoreState;
  /** Calls `listener` after every change; returns the unsubscribe function. */
  subscribe(listener: () => void): () => void;
  /**
   * Plans the intent, applies its events locally at once and sends them in the background.
   * Returns the events (none when nothing changes). Throws `DomainError` with an Italian message.
   */
  dispatch(intent: Exclude<Intent, { type: "undo" }>): DomainEvent[];
  /** Undoes the events of this device's last dispatch, as new events. Returns them. */
  undoLast(): DomainEvent[];
  /** Sends the pending events, then pulls what the server has beyond the last position. Never rejects. */
  sync(): Promise<void>;
  /** Loads the saved log, then syncs. */
  start(): Promise<void>;
  readonly status: SyncStatus;
}

export function createStore(options: StoreOptions): Store {
  const { clientId, transport } = options;
  const persistence = options.persistence ?? createMemoryPersistence();
  const now = options.now ?? Date.now;
  const newId = options.newId ?? (() => crypto.randomUUID());

  let domain = DomainState.empty;
  let log: DomainEvent[] = [];
  const known = new Set<string>();
  let pending: DomainEvent[] = [];
  let seq = 0;
  let status: SyncStatus = "idle";
  let lastDispatch: DomainEvent[] | null = null;
  let lastAt = 0;
  let state: StoreState;
  const listeners = new Set<() => void>();

  const snapshot = () => {
    state = { domain, log, status, pending: pending.length, canUndo: lastDispatch !== null };
  };
  const emit = () => {
    snapshot();
    for (const l of [...listeners]) l();
    persistence.save({ events: log.map((e) => ({ ...e })), pending: pending.map((e) => e.id), seq }).catch(() => undefined);
  };
  snapshot();

  /** Adds events not seen before to the log and the projection. */
  function ingest(events: readonly DomainEvent[]): void {
    const fresh = events.filter((e) => !known.has(e.id));
    if (fresh.length === 0) return;
    for (const e of fresh) known.add(e.id);
    log = [...log, ...fresh];
    domain = applyEvents(domain, fresh);
  }

  /** Strictly increasing per device, so a change never ties with the one it follows (an undo with its check). */
  const tick = () => (lastAt = Math.max(now(), lastAt + 1));

  function apply(intent: Intent): DomainEvent[] {
    const events = plan(domain, intent, { now: tick(), clientId, newId });
    ingest(events);
    pending = [...pending, ...events];
    return events;
  }

  let running: Promise<void> | null = null;
  let again = false;

  async function runSync(): Promise<void> {
    do {
      again = false;
      status = "syncing";
      emit();
      try {
        while (pending.length > 0) {
          const batch = pending.slice();
          await transport.push(batch);
          const sent = new Set(batch.map((e) => e.id));
          pending = pending.filter((e) => !sent.has(e.id));
        }
        for (let more = true; more; ) {
          const page = await transport.pull(seq);
          ingest(page.events);
          seq = page.seq;
          more = page.more;
        }
        status = "idle";
      } catch {
        status = "error";
        again = false;
      }
      emit();
    } while (again);
  }

  function sync(): Promise<void> {
    if (running) {
      again = true;
      return running;
    }
    running = runSync().finally(() => {
      running = null;
    });
    return running;
  }

  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    dispatch(intent) {
      const events = apply(intent);
      if (events.length > 0) {
        lastDispatch = events;
        emit();
        void sync();
      }
      return events;
    },
    undoLast() {
      if (!lastDispatch) return [];
      const events = apply({ type: "undo", events: lastDispatch });
      lastDispatch = null;
      emit();
      if (events.length > 0) void sync();
      return events;
    },
    sync,
    async start() {
      const saved = await persistence.load().catch(() => null);
      if (saved && log.length === 0) {
        ingest(saved.events);
        const ids = new Set(saved.pending);
        pending = log.filter((e) => ids.has(e.id));
        seq = saved.seq;
        lastAt = Math.max(0, ...log.filter((e) => e.clientId === clientId).map((e) => e.at));
        emit();
      }
      await sync();
    },
    get status() {
      return status;
    },
  };
}
