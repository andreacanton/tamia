import type { Database } from "bun:sqlite";
import { parseEntry, plan, project, validateEvent, type DomainEvent, type Intent, type PlaceKind } from "@tamia/domain";
import { appendEvents, eventsAfter } from "../db/events.ts";
import { upsertUser } from "../db/users.ts";
import type { Review } from "./review.ts";

export const IMPORT_CLIENT_ID = "keep-import";

export interface ApplyCounts {
  items: number;
  places: number;
  prices: number;
  /** Prices with no store in the review: they cannot be stored and are skipped. */
  pricesSkipped: number;
  /** Existing items moved to catalog by `--replace`. */
  moved: number;
}

const normalize = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim().replace(/\s+/g, " ");

function currentEvents(db: Database): DomainEvent[] {
  const events: DomainEvent[] = [];
  for (let after = 0; ; ) {
    const page = eventsAfter(db, after, 1000);
    events.push(...page.events);
    if (!page.more) break;
    after = page.seq;
  }
  return events;
}

/**
 * Imports a validated review through `plan`, in one transaction. Refuses a database that
 * already has items unless `replace` is set, which first moves them to catalog (nothing is deleted).
 * Those moves are real state changes, so they appear in "recently checked"; new items never do.
 */
export function applyReview(db: Database, review: Review, opts: { author: string; replace: boolean; now?: number }): ApplyCounts {
  const existing = currentEvents(db);
  let state = project(existing);
  if (state.items.size > 0 && !opts.replace) {
    throw new Error("the database already has items: use --replace to import anyway (existing items move to catalog)");
  }
  const author = upsertUser(db, opts.author, null);
  const events: DomainEvent[] = [];
  // Each intent gets its own timestamp so that two changes to one field never tie.
  // It also starts after the latest existing event, so moves to catalog win over earlier changes.
  let at = Math.max(opts.now ?? Date.now(), ...existing.map((e) => e.at + 1));
  const run = (intent: Intent, adjust?: (events: DomainEvent[]) => DomainEvent[]): DomainEvent[] => {
    let out = plan(state, intent, { now: at++, clientId: IMPORT_CLIENT_ID, newId: () => crypto.randomUUID() });
    if (adjust) out = adjust(out);
    state = state.with(out);
    events.push(...out);
    return out;
  };

  const counts: ApplyCounts = { items: 0, places: 0, prices: 0, pricesSkipped: 0, moved: 0 };
  for (const item of [...state.items.values()]) {
    if (item.state !== "catalog") {
      run({ type: "setState", itemId: item.id, state: "catalog" });
      counts.moved++;
    }
  }

  // Stores only used as the place of a reminder are not shops.
  const storeNames = new Set(review.entries.flatMap((e) => e.prices.map((p) => p.store).filter((s): s is string => !!s)).map(normalize));
  const placeId = (name: string, kind: PlaceKind): string => {
    const key = normalize(name);
    const found = [...state.places.values()].find((p) => normalize(p.name) === key);
    if (found) return found.id;
    const out = run({ type: "addPlace", name, kind });
    counts.places++;
    return out[0]!.entityId;
  };

  for (const [index, e] of review.entries.entries()) {
    const before = new Set(state.items.keys());
    // `add` parses a trailing "max N" out of the name: look the item up by the name it produced.
    const key = normalize(parseEntry(e.name).name);
    // A new item is born with its final state: `add` would emit `needed`, which would then
    // be followed by a second state event and show the item in "recently checked" if it is catalog.
    run({ type: "add", text: e.name }, (events) =>
      events.map((ev) => (ev.entity === "item" && ev.field === "state" && !before.has(ev.entityId) ? { ...ev, value: e.state } : ev)),
    );
    const item = [...state.items.values()].find((i) => normalize(i.name) === key);
    if (!item) throw new Error(`entry ${index}: could not find the item "${e.name}" after adding it`);
    if (!before.has(item.id)) counts.items++;
    const place = e.place ? placeId(e.place, e.state === "reminder" && !storeNames.has(normalize(e.place)) ? "other" : "store") : null;
    run({
      type: "editItem",
      itemId: item.id,
      fields: { brand: e.brand, unit: e.unit, state: e.state, threshold: e.threshold, note: e.note, placeId: place },
    });
    for (const p of e.prices) {
      if (!p.store) {
        counts.pricesSkipped++;
        continue;
      }
      run({
        type: "setPrice",
        itemId: item.id,
        placeId: placeId(p.store, "store"),
        amountCents: p.cents,
        quantity: 1,
        quantityUnit: e.unit,
        offer: p.offer,
        observedOn: review.observedOn,
      });
      counts.prices++;
    }
  }

  for (const e of events) {
    const checked = validateEvent(e);
    if ("error" in checked) throw new Error(`generated an invalid event (${checked.error}): check name and note lengths`);
  }
  appendEvents(db, events, author.id);
  return counts;
}
