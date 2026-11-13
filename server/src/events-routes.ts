import type { Database } from "bun:sqlite";
import { validateEvent, type DomainEvent } from "@tamia/domain";
import { Hono } from "hono";
import { streamSSE } from "hono/streaming";
import { appendEvents, eventsAfter, lastSeq } from "./db/events.ts";
import type { User } from "./db/users.ts";
import type { Hub } from "./hub.ts";

const MAX_BATCH = 500;
const MAX_LIMIT = 5000;
const MAX_FUTURE_MS = 24 * 3600 * 1000;
const KEEPALIVE_MS = 25_000;
const STREAM_PAGE = 500;

/** A non-negative integer from a query string or header, or `fallback` when absent or malformed. */
function count(raw: string | null | undefined, fallback: number): number {
  if (raw == null || !/^\d+$/.test(raw)) return fallback;
  return Number(raw);
}

/** Event log endpoints: post, read after a position, and the real-time stream. */
export function eventRoutes(db: Database, hub: Hub, keepaliveMs = KEEPALIVE_MS) {
  const app = new Hono<{ Variables: { user: User } }>();

  app.post("/events", async (c) => {
    const body: unknown = await c.req.json().catch(() => null);
    const list = (body as { events?: unknown } | null)?.events;
    if (!Array.isArray(list) || list.length < 1 || list.length > MAX_BATCH) {
      return c.json({ error: `events must be an array of 1 to ${MAX_BATCH} events` }, 400);
    }
    const latest = Date.now() + MAX_FUTURE_MS;
    const events: DomainEvent[] = [];
    for (const [index, input] of list.entries()) {
      const result = validateEvent(input);
      if ("error" in result) return c.json({ error: result.error, index }, 400);
      if (result.event.at > latest) return c.json({ error: "at is more than 24 hours in the future", index }, 400);
      events.push(result.event);
    }
    const before = lastSeq(db);
    const seq = appendEvents(db, events, c.get("user").id);
    if (seq > before) hub.notify();
    return c.json({ seq });
  });

  app.get("/events", (c) => {
    const after = count(c.req.query("after"), 0);
    const limit = Math.min(Math.max(count(c.req.query("limit"), MAX_LIMIT), 1), MAX_LIMIT);
    return c.json(eventsAfter(db, after, limit));
  });

  app.get("/stream", (c) => {
    let sent = count(c.req.header("Last-Event-ID") ?? c.req.query("after"), 0);
    return streamSSE(c, async (stream) => {
      let wake: (() => void) | undefined;
      let dirty = true;
      const unsubscribe = hub.subscribe(() => {
        dirty = true;
        wake?.();
      });
      stream.onAbort(() => {
        unsubscribe();
        wake?.();
      });
      try {
        while (!stream.aborted) {
          // Reading from the database after each wake-up, instead of passing events
          // through the hub, means no event is missed between backlog and live.
          while (dirty) {
            dirty = false;
            for (let more = true; more; ) {
              const page = eventsAfter(db, sent, STREAM_PAGE);
              if (page.events.length > 0) {
                await stream.writeSSE({ event: "events", id: String(page.seq), data: JSON.stringify(page.events) });
                sent = page.seq;
              }
              more = page.more;
            }
          }
          let timer: ReturnType<typeof setTimeout> | undefined;
          const timedOut = await new Promise<boolean>((resolve) => {
            wake = () => resolve(false);
            timer = setTimeout(() => resolve(true), keepaliveMs);
          });
          clearTimeout(timer);
          wake = undefined;
          if (timedOut && !stream.aborted) await stream.write(": keepalive\n\n");
        }
      } finally {
        unsubscribe();
      }
    });
  });

  return app;
}
