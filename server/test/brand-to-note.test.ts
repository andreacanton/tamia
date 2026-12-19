import { describe, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DomainState, MAX_TEXT, plan, project, type DomainEvent, type Intent } from "@tamia/domain";
import { allEvents, appendEvents } from "../src/db/events.ts";
import { openDb } from "../src/db/index.ts";
import { upsertUser } from "../src/db/users.ts";
import { brandToNote } from "../src/maintenance/brand-to-note.ts";
import { runMaintenance } from "../src/maintenance/run.ts";

let counter = 0;

describe("brand-to-note", () => {
  const setup = () => {
    const dbPath = join(mkdtempSync(join(tmpdir(), "tamia-brand-")), "tamia.db");
    let state = DomainState.empty;
    const events: DomainEvent[] = [];
    const step = (intent: Intent) => {
      const out = plan(state, intent, { now: events.length + 1, clientId: "phone-a", newId: () => `e-${++counter}` });
      state = state.with(out);
      events.push(...out);
    };
    for (const text of ["Olio", "Sale", "Pane", "Riso"]) step({ type: "add", text });
    step({ type: "editItem", itemId: idOf(state, "Sale"), fields: { note: "bio" } });
    step({ type: "editItem", itemId: idOf(state, "Riso"), fields: { note: "r".repeat(MAX_TEXT) } });
    // Brands as an older version wrote them; Pane never had one.
    const brand = (name: string, value: string | null, at: number): DomainEvent =>
      ({ id: `b-${++counter}`, entity: "item", entityId: idOf(state, name), field: "brand", value, at, clientId: "phone-a" }) as unknown as DomainEvent;
    events.push(brand("Olio", "Acme", 50), brand("Sale", "Acme", 51), brand("Riso", "Acme", 52), brand("Pane", null, 53));
    const db = openDb(dbPath);
    appendEvents(db, events, upsertUser(db, "alice@example.com", null).id);
    db.close();
    return { dbPath, id: (name: string) => idOf(state, name) };
  };
  const idOf = (state: DomainState, name: string) => [...state.items.values()].find((i) => i.name === name)!.id;
  const stateOf = (dbPath: string) => {
    const db = openDb(dbPath);
    const events = allEvents(db);
    db.close();
    return { events, state: project(events) };
  };
  const run = (dbPath: string) => {
    const lines: string[] = [];
    const code = runMaintenance(["--author", "alice@example.com"], { DATABASE_PATH: dbPath }, (t) => lines.push(t), "usage", brandToNote, 1_000);
    return { code, output: lines.join("\n") };
  };

  test("puts the brand first in the note and clears it; a second run writes nothing", () => {
    const { dbPath, id } = setup();
    expect(run(dbPath)).toEqual({ code: 0, output: "brandsMoved: 3" });
    const { events, state } = stateOf(dbPath);
    expect(state.items.get(id("Olio"))!.note).toBe("Acme");
    expect(state.items.get(id("Sale"))!.note).toBe("Acme · bio");
    expect(state.items.get(id("Riso"))!.note).toBe(`Acme · ${"r".repeat(MAX_TEXT)}`.slice(0, MAX_TEXT));
    expect(state.items.get(id("Pane"))!.note).toBe("");
    expect(events.filter((e) => e.clientId === "maintenance" && e.entityId === id("Pane"))).toEqual([]);
    for (const name of ["Olio", "Sale", "Riso"]) expect(state.get("item", id(name), "brand")).toBeNull();
    expect(run(dbPath)).toEqual({ code: 0, output: "brandsMoved: 0" });
    expect(stateOf(dbPath).events).toHaveLength(events.length);
  });
});
