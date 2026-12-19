import type { Database } from "bun:sqlite";
import type { DomainEvent } from "@tamia/domain";

interface EventRow {
  seq: number;
  id: string;
  entity: string;
  entity_id: string;
  field: string;
  value: string;
  prev: string | null;
  at: number;
  client_id: string;
  author: string;
}

const toEvent = (r: EventRow): DomainEvent =>
  ({
    id: r.id,
    entity: r.entity,
    entityId: r.entity_id,
    field: r.field,
    value: JSON.parse(r.value),
    ...(r.prev !== null && { prev: JSON.parse(r.prev) }),
    at: r.at,
    clientId: r.client_id,
    author: r.author,
    seq: r.seq,
  }) as DomainEvent;

/** Highest position in the log, 0 when it is empty. */
export function lastSeq(db: Database): number {
  return db.query<{ seq: number | null }, []>("SELECT max(seq) AS seq FROM event").get()!.seq ?? 0;
}

/**
 * Stores already validated events in one transaction, authored by `authorId`. An event
 * whose id is already in the log is skipped, so a retried batch stores nothing new.
 * Returns the highest position in the log afterwards.
 */
export function appendEvents(db: Database, events: readonly DomainEvent[], authorId: number): number {
  return db.transaction(() => {
    const insert = db.query(
      `INSERT OR IGNORE INTO event (id, entity, entity_id, field, value, prev, at, client_id, author_id)
       VALUES ($id, $entity, $entityId, $field, $value, $prev, $at, $clientId, $authorId)`,
    );
    for (const e of events) {
      insert.run({
        id: e.id,
        entity: e.entity,
        entityId: e.entityId,
        field: e.field,
        value: JSON.stringify(e.value),
        prev: e.prev === undefined ? null : JSON.stringify(e.prev),
        at: e.at,
        clientId: e.clientId,
        authorId,
      });
    }
    return lastSeq(db);
  })();
}

/**
 * Up to `limit` events with `seq > after`, in log order, each with `seq` and `author`
 * (the Tailscale login). `more` is true when the log holds events past the last returned.
 */
export function eventsAfter(
  db: Database,
  after: number,
  limit: number,
): { events: DomainEvent[]; seq: number; more: boolean } {
  const rows = db
    .query<EventRow, { after: number; limit: number }>(
      `SELECT e.seq, e.id, e.entity, e.entity_id, e.field, e.value, e.prev, e.at, e.client_id, u.tailscale_login AS author
       FROM event e JOIN user u ON u.id = e.author_id
       WHERE e.seq > $after ORDER BY e.seq LIMIT $limit`,
    )
    .all({ after, limit: limit + 1 });
  const more = rows.length > limit;
  const events = rows.slice(0, limit).map(toEvent);
  return { events, seq: events.at(-1)?.seq ?? after, more };
}

/** The whole log, in log order. */
export function allEvents(db: Database): DomainEvent[] {
  const events: DomainEvent[] = [];
  for (let after = 0; ; ) {
    const page = eventsAfter(db, after, 1000);
    events.push(...page.events);
    if (!page.more) break;
    after = page.seq;
  }
  return events;
}
