import type { DomainEvent, DomainState, Intent } from "@tamia/domain";

export type { Intent };

export type SyncStatus = "idle" | "syncing" | "error";

/** What the store knows at one moment; a new object after every change, so it is safe as a snapshot. */
export interface StoreState {
  /** The log projected into items, places, prices and routes. */
  readonly domain: DomainState;
  /** The whole event log, confirmed and pending: undo and the cart read it. */
  readonly log: readonly DomainEvent[];
  /** Nothing to show yet: the log is empty and the saved one, or the first sync, may still bring items. */
  readonly loading: boolean;
  readonly status: SyncStatus;
  /** The whole server log has been read at least once since the app opened: until then, places can be missing. */
  readonly synced: boolean;
  /** Events applied locally and not yet accepted by the server. */
  readonly pending: number;
  /** Counts the dispatches (and undos) that changed something; a toast is stale once it has moved on. */
  readonly dispatchCount: number;
  /** True when the local storage cannot be used: the session works in memory and unsent changes are lost on reload. */
  readonly storageUnavailable: boolean;
  /** Events the server rejected and the store dropped, since the last `dismissDiscarded()`. */
  readonly discarded: number;
}

/** What a live connection tells the store. */
export interface StreamListener {
  /** New events from the server; `seq` is the log position of the last of them. */
  events(events: DomainEvent[], seq: number): void;
  /** The connection is up or down; the transport reconnects by itself. */
  connected(up: boolean): void;
}

/**
 * Moves events between this device and the server. `push` and `pull` throw when the server cannot be
 * reached; `push` throws a `TransportError` with status 400 when the server rejects the events as invalid.
 */
export interface Transport {
  /** Sends events; the server ignores ids it already has, so retrying a batch is safe. */
  push(events: readonly DomainEvent[]): Promise<void>;
  /** Events after log position `after`, in log order. */
  pull(after: number): Promise<{ events: DomainEvent[]; seq: number; more: boolean }>;
  /**
   * Opens a live connection that delivers events after the position `after()` returns (read again on every
   * reconnection). Returns the function that closes it. Transports without one are polled instead.
   */
  subscribe?(after: () => number, listener: StreamListener): () => void;
}

/** The log as saved between sessions. */
export interface PersistedLog {
  /** Every event known, confirmed or not. */
  events: DomainEvent[];
  /** Ids of the events the server has not accepted yet. */
  pending: string[];
  /** Highest server log position pulled. */
  seq: number;
}

/**
 * Where the log lives between sessions: memory for tests, IndexedDB in the app. Operations, not snapshots,
 * and append-only: none deletes an event it does not know about, so several tabs can share one storage.
 * Every operation is idempotent, so a failed one can simply be issued again.
 */
export interface Persistence {
  /** What is stored now (empty when nothing is). */
  load(): Promise<PersistedLog>;
  /** Stores events by id; with `pending` also marks them as not yet accepted by the server. */
  append(events: readonly DomainEvent[], options: { pending: boolean }): Promise<void>;
  /** The server accepted these ids: removes them from pending only, the events stay. */
  acknowledge(ids: readonly string[]): Promise<void>;
  /** The server rejected these ids: removes the events and their pending marks. */
  discard(ids: readonly string[]): Promise<void>;
  /** Stores `max(current, seq)`. */
  setSeq(seq: number): Promise<void>;
}
