import { applyEvents, DomainState, plan, type DomainEvent, type Intent } from "@tamia/domain";
import { localDay } from "../format.ts";
import { createMemoryPersistence } from "./persistence.ts";
import { TransportError } from "./transport.ts";
import type { Persistence, StoreState, SyncStatus, Transport } from "./types.ts";

export interface StoreOptions {
  /** Stable id of this device. */
  clientId: string;
  transport: Transport;
  /** Defaults to memory: the log is reloaded from the server on start. */
  persistence?: Persistence;
  /** How long `start()` waits for the saved log before falling back to memory. Defaults to 5 s. */
  loadTimeoutMs?: number;
  now?: () => number;
  newId?: () => string;
  /** How often to retry while events are pending or the live stream is down. Defaults to 30 s. */
  pollMs?: number;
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
  /**
   * Plans the domain `undo` intent for exactly these events (the ones a `dispatch` returned), as new events.
   * Returns them; counts as a dispatch, so a toast describing an earlier action is stale afterwards.
   */
  undo(events: readonly DomainEvent[]): DomainEvent[];
  /** Sends the pending events, then pulls what the server has beyond the last position. Never rejects. */
  sync(): Promise<void>;
  /** Loads the saved log, opens the live stream if the transport has one, then syncs. */
  start(): Promise<void>;
  /** Clears the count of rejected events shown to the user. */
  dismissDiscarded(): void;
  /** Closes the live stream and the retry timer. */
  stop(): void;
  readonly status: SyncStatus;
}

export function createStore(options: StoreOptions): Store {
  const { clientId, transport } = options;
  let persistence = options.persistence ?? createMemoryPersistence();
  const loadTimeoutMs = options.loadTimeoutMs ?? 5_000;
  const now = options.now ?? Date.now;
  const newId = options.newId ?? (() => crypto.randomUUID());
  const pollMs = options.pollMs ?? 30_000;

  let domain = DomainState.empty;
  let log: DomainEvent[] = [];
  const known = new Set<string>();
  let pending: DomainEvent[] = [];
  let seq = 0;
  let status: SyncStatus = "idle";
  /** The saved log has been read (or given up on), and then a first sync has ended, well or not. */
  let restored = false;
  let settled = false;
  let synced = false;
  let dispatchCount = 0;
  let storageUnavailable = false;
  let lastAt = 0;
  let discarded = 0;
  // Persistence operations not yet confirmed written, in order. They stay queued when a write fails and are
  // issued again on the next change; every operation is idempotent.
  const queue: Array<() => Promise<void>> = [];
  let flushing: Promise<void> | null = null;
  let active = false;
  // Bumped when the persistence is replaced, so a write stuck on the old one cannot touch the queue.
  let generation = 0;
  let abandon!: () => void;
  let abandoned = new Promise<void>((resolve) => (abandon = resolve));
  let streamUp = false;
  let closeStream: (() => void) | null = null;
  let timer: ReturnType<typeof setInterval> | undefined;
  let state: StoreState;
  const listeners = new Set<() => void>();

  const snapshot = () => {
    state = { domain, log, loading: log.length === 0 && !settled, status, synced, pending: pending.length, dispatchCount, storageUnavailable, discarded };
  };
  const emit = () => {
    snapshot();
    for (const l of [...listeners]) l();
    void flush();
  };
  snapshot();

  /** Writes the queued operations one by one; an operation leaves the queue only once it is written. */
  function flush(): Promise<void> {
    if (active && flushing) return flushing;
    active = true;
    const mine = generation;
    flushing = (async () => {
      try {
        while (queue.length > 0 && mine === generation) {
          await Promise.race([queue[0]!(), abandoned]);
          if (mine !== generation) return;
          queue.shift();
        }
      } catch {
        // Kept in the queue: retried on the next change or sync.
      } finally {
        if (mine === generation) active = false;
      }
    })();
    return flushing;
  }
  const enqueue = (op: () => Promise<void>) => void queue.push(op);

  /** Adds events not seen before to the log and the projection, and queues them for storage. */
  function ingest(events: readonly DomainEvent[], isPending = false): void {
    const fresh = events.filter((e) => !known.has(e.id));
    if (fresh.length === 0) return;
    for (const e of fresh) known.add(e.id);
    log = [...log, ...fresh];
    domain = applyEvents(domain, fresh);
    const copy = fresh.map((e) => ({ ...e }));
    enqueue(() => persistence.append(copy, { pending: isPending }));
  }

  const HOUR = 3_600_000;
  /**
   * Strictly increasing per device, so a change never ties with the one it follows (an undo with its check).
   * If the base ran more than an hour ahead of the clock (the clock was corrected after events were rejected
   * as too far in the future), it restarts from the clock.
   */
  const tick = () => {
    const t = now();
    if (lastAt > t + HOUR) lastAt = 0;
    return (lastAt = Math.max(t, lastAt + 1));
  };

  function apply(intent: Intent): DomainEvent[] {
    const events = plan(domain, intent, { now: tick(), clientId, newId, today: localDay(new Date(now())) });
    ingest(events, true);
    pending = [...pending, ...events];
    if (events.length > 0) {
      dispatchCount++;
      emit();
      void sync();
    }
    return events;
  }

  /** The saved log cannot be read or written: keep working in memory for this session and say so. */
  function useMemoryOnly(): void {
    generation++;
    abandon();
    abandoned = new Promise<void>((resolve) => (abandon = resolve));
    active = false;
    flushing = null;
    queue.length = 0;
    persistence = createMemoryPersistence();
    storageUnavailable = true;
  }

  const sentIds = (events: readonly DomainEvent[]) => new Set(events.map((e) => e.id));

  /** Sends the pending events. A batch the server rejects as invalid is retried event by event. */
  async function push(): Promise<void> {
    const invalid: DomainEvent[] = [];
    const settle = (events: readonly DomainEvent[]) => {
      const done = sentIds(events);
      pending = pending.filter((e) => !done.has(e.id));
      if (done.size > 0) enqueue(() => persistence.acknowledge([...done]));
    };
    try {
      while (pending.length > 0) {
        const batch = pending.slice();
        try {
          await transport.push(batch);
          settle(batch);
        } catch (error) {
          if (!isRejection(error)) throw error;
          if (batch.length === 1) {
            invalid.push(...batch);
            settle(batch);
            continue;
          }
          for (const event of batch) {
            try {
              await transport.push([event]);
            } catch (single) {
              if (!isRejection(single)) throw single;
              invalid.push(event);
            }
            settle([event]);
          }
        }
      }
    } finally {
      if (invalid.length > 0) discard(invalid);
    }
  }

  /** Forgets events the server will never accept, so they neither block the queue nor linger in the view. */
  function discard(events: readonly DomainEvent[]): void {
    const gone = sentIds(events);
    log = log.filter((e) => !gone.has(e.id));
    pending = pending.filter((e) => !gone.has(e.id));
    for (const id of gone) known.delete(id);
    domain = applyEvents(DomainState.empty, log);
    discarded += gone.size;
    lastAt = Math.max(0, ...log.filter((e) => e.clientId === clientId).map((e) => e.at));
    const ids = [...gone];
    enqueue(() => persistence.discard(ids));
  }

  function setSeq(value: number): void {
    seq = Math.max(seq, value);
    const stored = seq;
    enqueue(() => persistence.setSeq(stored));
  }

  let running: Promise<void> | null = null;
  let again = false;

  async function runSync(): Promise<void> {
    do {
      again = false;
      status = "syncing";
      emit();
      try {
        await push();
        for (let more = true; more; ) {
          const page = await transport.pull(seq);
          ingest(page.events);
          setSeq(page.seq);
          more = page.more;
        }
        status = "idle";
        synced = true;
      } catch {
        status = "error";
        again = false;
      }
      settled ||= restored;
      emit();
      await flush();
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

  /** Events from the live stream: same path as a pull, without asking. */
  function receive(events: DomainEvent[], upTo: number): void {
    ingest(events);
    setSeq(upTo);
    emit();
  }

  function openLive(): void {
    if (!transport.subscribe || closeStream) return;
    closeStream = transport.subscribe(() => seq, {
      events: receive,
      connected(up) {
        const reconnected = up && !streamUp;
        streamUp = up;
        if (reconnected && pending.length > 0) void sync();
      },
    });
  }

  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    dispatch: (intent) => apply(intent),
    undo: (events) => (events.length === 0 ? [] : apply({ type: "undo", events: [...events] })),
    sync,
    dismissDiscarded() {
      if (discarded === 0) return;
      discarded = 0;
      emit();
    },
    async start() {
      // Merge into whatever is in memory (dispatches may have happened before the load finished).
      let timeout: ReturnType<typeof setTimeout> | undefined;
      const saved = await Promise.race([
        persistence.load().catch(() => null),
        new Promise<null>((resolve) => (timeout = setTimeout(() => resolve(null), loadTimeoutMs))),
      ]);
      clearTimeout(timeout);
      restored = true;
      if (!saved) {
        useMemoryOnly();
        emit();
      } else {
        const ids = new Set([...pending.map((e) => e.id), ...saved.pending]);
        const fresh = saved.events.filter((e) => !known.has(e.id));
        for (const e of fresh) known.add(e.id);
        log = [...fresh, ...log];
        domain = applyEvents(DomainState.empty, log);
        pending = log.filter((e) => ids.has(e.id));
        seq = Math.max(seq, saved.seq);
        lastAt = Math.max(lastAt, ...log.filter((e) => e.clientId === clientId).map((e) => e.at));
        emit();
      }
      openLive();
      timer ??= setInterval(() => {
        if (pending.length > 0 || !streamUp) void sync();
      }, pollMs);
      await sync();
    },
    stop() {
      closeStream?.();
      closeStream = null;
      streamUp = false;
      clearInterval(timer);
      timer = undefined;
    },
    get status() {
      return status;
    },
  };
}

/** The server refused the events as invalid (HTTP 400): retrying them can never succeed. */
const isRejection = (error: unknown) => error instanceof TransportError && error.status === 400;
