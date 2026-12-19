import { describe, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DomainState, plan, project, type DomainEvent, type Intent } from "@tamia/domain";
import { allEvents, appendEvents } from "../src/db/events.ts";
import { openDb } from "../src/db/index.ts";
import { upsertUser } from "../src/db/users.ts";
import { fillPreferredPlaces } from "../src/maintenance/preferred-places.ts";
import { runMaintenance } from "../src/maintenance/run.ts";

let counter = 0;

/** A log written before the preferred-place rule: every `placeId` event is left out. */
function legacyLog(intents: Intent[], from: DomainState = DomainState.empty, start = 1): DomainEvent[] {
  let state = from;
  const events: DomainEvent[] = [];
  intents.forEach((intent, i) => {
    const out = plan(state, intent, { now: start + i, clientId: "phone-a", newId: () => `e-${++counter}` }).filter((e) => e.field !== "placeId");
    state = state.with(out);
    events.push(...out);
  });
  return events;
}

describe("preferred-places", () => {
  const setup = () => {
    const dbPath = join(mkdtempSync(join(tmpdir(), "tamia-preferred-")), "tamia.db");
    const base = legacyLog([
      { type: "addPlace", name: "Store A", kind: "store" },
      { type: "addPlace", name: "Store B", kind: "store" },
      { type: "addPlace", name: "Store C", kind: "store" },
      { type: "add", text: "Olio" },
      { type: "add", text: "Sale" },
      { type: "add", text: "Pane" },
    ]);
    const seeded = project(base);
    const id = (name: string) => [...seeded.items.values(), ...seeded.places.values()].find((x) => x.name === name)!.id;
    const price = (item: string, place: string, cents: number): Intent =>
      ({ type: "setPrice", itemId: id(item), placeId: id(place), amountCents: cents, quantity: 1, quantityUnit: "piece", offer: false, observedOn: "2026-01-01" });
    // Olio: priced at Store B and (cheaper) Store C; Sale: only available at Store A; Pane: no place.
    const tail = legacyLog([price("Olio", "Store B", 890), price("Olio", "Store C", 795), { type: "setAvailable", itemId: id("Sale"), placeId: id("Store A"), available: true }], seeded, 100);
    const db = openDb(dbPath);
    appendEvents(db, [...base, ...tail], upsertUser(db, "alice@example.com", null).id);
    db.close();
    return { dbPath, id };
  };
  const stateOf = (dbPath: string) => {
    const db = openDb(dbPath);
    const events = allEvents(db);
    db.close();
    return { events, state: project(events) };
  };
  const run = (dbPath: string, args = ["--author", "alice@example.com"]) => {
    const lines: string[] = [];
    const code = runMaintenance(args, { DATABASE_PATH: dbPath }, (t) => lines.push(t), "usage", fillPreferredPlaces, 1_000);
    return { code, output: lines.join("\n") };
  };

  test("gives linked items without a preferred place the cheapest, else the available one; a second run writes nothing", () => {
    const { dbPath, id } = setup();
    expect(run(dbPath)).toEqual({ code: 0, output: "linkedItems: 2\npreferredSet: 2" });
    const { events, state } = stateOf(dbPath);
    expect(state.items.get(id("Olio"))!.placeId).toBe(id("Store C"));
    expect(state.items.get(id("Sale"))!.placeId).toBe(id("Store A"));
    expect(state.items.get(id("Pane"))!.placeId).toBeNull();
    expect(events.filter((e) => e.clientId === "maintenance")).toHaveLength(2);
    expect(run(dbPath)).toEqual({ code: 0, output: "linkedItems: 2\npreferredSet: 0" });
    expect(stateOf(dbPath).events).toHaveLength(events.length);
  });

  test("needs --author and DATABASE_PATH", () => {
    const { dbPath } = setup();
    expect(run(dbPath, []).code).toBe(1);
    const lines: string[] = [];
    expect(runMaintenance(["--author", "a"], {}, (t) => lines.push(t), "usage", fillPreferredPlaces)).toBe(1);
    expect(lines.join()).toContain("DATABASE_PATH");
  });
});
