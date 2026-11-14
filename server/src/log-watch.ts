import type { Database } from "bun:sqlite";
import { lastSeq } from "./db/events.ts";
import type { Hub } from "./hub.ts";

/**
 * Wakes the open streams when the log grows from outside this process (the Keep import runs as
 * its own process). Returns a function that stops the polling.
 */
export function watchLog(db: Database, hub: Hub, intervalMs = 5000): () => void {
  let seen = lastSeq(db);
  const timer = setInterval(() => {
    const now = lastSeq(db);
    if (now > seen) hub.notify();
    seen = now;
  }, intervalMs);
  return () => clearInterval(timer);
}
