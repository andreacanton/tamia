import type { DomainEvent, DomainState, Intent } from "@tamia/domain";

export type { Intent };

export type SyncStatus = "idle" | "syncing" | "error";

/** What the store knows at one moment; a new object after every change, so it is safe as a snapshot. */
export interface StoreState {
  /** The log projected into items, places, prices and routes. */
  readonly domain: DomainState;
  /** The whole event log, confirmed and pending: `recentlyChecked` and undo read it. */
  readonly log: readonly DomainEvent[];
  readonly status: SyncStatus;
  /** Events applied locally and not yet accepted by the server. */
  readonly pending: number;
  /** True while `undoLast()` has something to undo. */
  readonly canUndo: boolean;
}

/** Moves events between this device and the server. Both methods throw when the server cannot be reached. */
export interface Transport {
  /** Sends events; the server ignores ids it already has, so retrying a batch is safe. */
  push(events: readonly DomainEvent[]): Promise<void>;
  /** Events after log position `after`, in log order. */
  pull(after: number): Promise<{ events: DomainEvent[]; seq: number; more: boolean }>;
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

/** Where the log lives between sessions. Memory today; IndexedDB later, behind the same two methods. */
export interface Persistence {
  load(): Promise<PersistedLog | null>;
  save(log: PersistedLog): Promise<void>;
}
