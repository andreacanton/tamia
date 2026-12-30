import { describe, expect, test } from "bun:test";
import {
  DomainError,
  DomainState,
  MAX_CENTS,
  MAX_TEXT,
  applyEvents,
  VISIT_GAP_MS,
  bestPrice,
  cartView,
  comparePlaces,
  homeView,
  linkedPlaces,
  nearestPlace,
  parseEntry,
  plan,
  priceKey,
  project,
    routeKey,
  search,
  storeView,
  suggestedPlace,
  thresholdFor,
  quantityUnitsFor,
  unitPrice,
  validateEvent,
  nearestRadiusStep,
  type DomainEvent,
  type Intent,
} from "../src/index.ts";

let counter = 0;
const TODAY = "2026-03-10";
const ctxAt = (now: number, clientId = "phone-a") => ({ now, clientId, newId: () => `id-${String(++counter).padStart(6, "0")}`, today: TODAY });

/** Plans an intent and applies it, returning the new state and the events. */
function run(state: DomainState, intent: Intent, now = 1000, clientId = "phone-a") {
  const events = plan(state, intent, ctxAt(now, clientId));
  return { state: applyEvents(state, events), events };
}

function seed(...intents: Intent[]) {
  let state = DomainState.empty;
  let now = 1;
  for (const intent of intents) state = run(state, intent, now++).state;
  return state;
}

const itemId = (state: DomainState, name: string) => [...state.items.values()].find((i) => i.name === name)!.id;
const placeId = (state: DomainState, name: string) => [...state.places.values()].find((p) => p.name === name)!.id;

const ev = (id: string, at: number, clientId: string, field: "name" | "state" | "note", value: string, entityId = "i1"): DomainEvent =>
  ({ id, entity: "item", entityId, field, value, at, clientId, ...(field === "state" ? { prev: "needed" } : {}) }) as DomainEvent;

describe("project", () => {
  const log: DomainEvent[] = (() => {
    let state = DomainState.empty;
    const all: DomainEvent[] = [];
    const step = (intent: Intent, now: number, client: string) => {
      const r = run(state, intent, now, client);
      state = r.state;
      all.push(...r.events);
    };
    step({ type: "addPlace", name: "Store A", position: { lat: 45, lon: 9 } }, 1, "a");
    step({ type: "addPlace", name: "Store B" }, 2, "b");
    step({ type: "add", text: "Olio max 9 €/l" }, 3, "a");
    step({ type: "add", text: "Pane" }, 4, "b");
    step({ type: "add", text: "Latte" }, 5, "a");
    const pane = [...state.items.values()].find((i) => i.name === "Pane")!.id;
    const a = [...state.places.values()].find((p) => p.name === "Store A")!.id;
    step({ type: "checkAt", itemId: pane, placeId: a, index: 2 }, 6, "b");
    step({ type: "setState", itemId: pane, state: "needed" }, 7, "a");
    step({ type: "checkAt", itemId: pane, placeId: a, index: 4 }, 8, "a");
    step({ type: "editItem", itemId: pane, fields: { note: "integrale" } }, 9, "b");
    step({ type: "setPrice", itemId: pane, placeId: a, amountCents: 300, quantity: 1, quantityUnit: "piece", observedOn: "2026-01-01" }, 10, "a");
    return all;
  })();

  const shuffle = <T>(list: T[], seedValue: number) => {
    const out = [...list];
    let s = seedValue;
    const rand = () => ((s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296);
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [out[i], out[j]] = [out[j]!, out[i]!];
    }
    return out;
  };
  const snapshot = (s: DomainState) => JSON.stringify([[...s.items], [...s.places], [...s.prices], [...s.routes]]);

  test("same state for shuffled orders and duplicates", () => {
    const expected = snapshot(project(log));
    expect(project(log).items.size).toBe(3);
    for (let n = 0; n < 300; n++) {
      const shuffled = shuffle([...log, ...log.slice(0, n % log.length)], n + 1);
      expect(snapshot(project(shuffled))).toBe(expected);
    }
  });

  test("applyEvents equals projecting the union", () => {
    const half = Math.floor(log.length / 2);
    const incremental = applyEvents(project(log.slice(half)), log.slice(0, half));
    expect(snapshot(incremental)).toBe(snapshot(project(log)));
  });

  test("an item exists only once it has a name", () => {
    expect(project([ev("e1", 1, "a", "note", "x")]).items.size).toBe(0);
  });

  test("a late-synced older edit loses; ties go to clientId, then id", () => {
    const offlineCheck = ev("e1", 1000, "a", "state", "catalog");
    const edit = ev("e2", 1015, "b", "state", "needed");
    expect(project([edit, offlineCheck]).get("item", "i1", "state")).toBe("needed");
    expect(project([ev("e3", 5, "a", "note", "from a"), ev("e4", 5, "b", "note", "from b")]).get("item", "i1", "note")).toBe("from b");
    expect(project([ev("e6", 5, "a", "note", "six"), ev("e5", 5, "a", "note", "five")]).get("item", "i1", "note")).toBe("six");
  });
});

describe("plan", () => {
  test("add creates a needed item with defaults", () => {
    const { state, events } = run(DomainState.empty, { type: "add", text: "Pane" });
    const item = state.items.values().next().value!;
    expect(item).toMatchObject({ name: "Pane", state: "needed", unit: "piece", note: "", threshold: null, quantity: null });
    expect(events.every((e) => e.prev === undefined)).toBe(true);
  });

  test("add sets quantity from parsed text on new and existing items, adding one to an item already to buy when absent", () => {
    let state = DomainState.empty;
    const created = run(state, { type: "add", text: "Item A x3" }, 100);
    const id = itemId(created.state, "Item A");
    expect(created.state.items.get(id)).toMatchObject({ name: "Item A", state: "needed", quantity: "3" });
    expect(created.events.find((e) => e.field === "quantity")).toMatchObject({ value: "3" });
    expect(created.events.find((e) => e.field === "quantity")!.prev).toBeUndefined();

    const withMax = run(created.state, { type: "add", text: "Item B 2 max 5 €/kg" }, 200);
    expect(withMax.state.items.get(itemId(withMax.state, "Item B"))).toMatchObject({
      name: "Item B",
      unit: "kg",
      threshold: 500,
      quantity: "2",
    });

    // Absent quantity: one more of what is already to buy.
    const oneMore = run(withMax.state, { type: "add", text: "Item A" }, 300);
    expect(oneMore.events.map((e) => [e.field, e.value, e.prev])).toEqual([["quantity", "4", "3"]]);
    const first = run(oneMore.state, { type: "add", text: "Item E" }, 310);
    const second = run(first.state, { type: "add", text: "item e" }, 320);
    expect(second.state.items.get(itemId(second.state, "Item E"))!.quantity).toBe("2");

    // Explicit quantity updates an existing item with prev.
    const updated = run(oneMore.state, { type: "add", text: "Item A 5" }, 400);
    expect(updated.state.items.get(id)!.quantity).toBe("5");
    expect(updated.events.find((e) => e.field === "quantity")).toMatchObject({ value: "5", prev: "4" });

    // Custom non-numeric quantity stays intact when reactivating or adding without quantity.
    state = run(updated.state, { type: "editItem", itemId: id, fields: { quantity: "2 buste" } }, 500).state;
    const stillCustom = run(state, { type: "add", text: "Item A" }, 600);
    expect(stillCustom.events).toEqual([]);
    expect(stillCustom.state.items.get(id)!.quantity).toBe("2 buste");

    // Reactivating a catalog item sets quantity only when present.
    state = run(stillCustom.state, { type: "check", itemId: id }, 700).state;
    expect(state.items.get(id)!.quantity).toBeNull();
    const reactivatedBare = run(state, { type: "add", text: "Item A" }, 800);
    expect(reactivatedBare.state.items.get(id)).toMatchObject({ state: "needed", quantity: null });
    expect(reactivatedBare.events.map((e) => e.field)).toEqual(["state"]);

    state = run(reactivatedBare.state, { type: "check", itemId: id }, 900).state;
    const reactivatedQty = run(state, { type: "add", text: "Item A x2" }, 1000);
    expect(reactivatedQty.state.items.get(id)).toMatchObject({ state: "needed", quantity: "2" });
    expect(reactivatedQty.events.find((e) => e.field === "quantity")).toMatchObject({ value: "2", prev: null });
  });

  test("add of an existing name reactivates it, ignoring case and accents", () => {
    let state = seed({ type: "add", text: "Caffè" });
    const id = itemId(state, "Caffè");
    state = run(state, { type: "check", itemId: id }).state;
    expect(state.items.get(id)!.state).toBe("catalog");
    const r = run(state, { type: "add", text: "CAFFE max 8 €/kg" }, 2000);
    expect(r.state.items.size).toBe(1);
    expect(r.state.items.get(id)).toMatchObject({ state: "needed" });
    expect(r.events.find((e) => e.field === "state")!.prev).toBe("catalog");
  });

  test("add with a threshold in another unit puts it in the note", () => {
    let state = seed({ type: "add", text: "Uova" });
    state = run(state, { type: "add", text: "Uova max 12 €/kg" }).state;
    const item = state.items.get(itemId(state, "Uova"))!;
    expect(item.threshold).toBeNull();
    expect(item.note).toBe("max 12 €/kg");
  });

  test("add creates a threshold item", () => {
    const state = seed({ type: "add", text: "Olio extravergine max 9 €/l" });
    expect(state.items.get(itemId(state, "Olio extravergine"))).toMatchObject({ unit: "l", threshold: 900 });
  });

  test("invalid intents throw DomainError", () => {
    expect(() => plan(DomainState.empty, { type: "add", text: "  " }, ctxAt(1))).toThrow(DomainError);
    expect(() => plan(DomainState.empty, { type: "check", itemId: "nope" }, ctxAt(1))).toThrow(DomainError);
    expect(() => plan(DomainState.empty, { type: "addPlace", name: "" }, ctxAt(1))).toThrow(DomainError);
  });

  test("setState and editItem only emit changed fields", () => {
    const state = seed({ type: "add", text: "Pane" });
    const id = itemId(state, "Pane");
    expect(run(state, { type: "setState", itemId: id, state: "needed" }).events).toEqual([]);
    const r = run(state, { type: "editItem", itemId: id, fields: { name: "Pane", note: "integrale" } });
    expect(r.events.map((e) => e.field)).toEqual(["note"]);
    expect(r.events[0]!.prev).toBe("");
  });

  test("editItem accepts quantity, trims it, and turns blank into null", () => {
    let state = seed({ type: "add", text: "Item A" });
    const id = itemId(state, "Item A");

    const set = run(state, { type: "editItem", itemId: id, fields: { quantity: "  2 buste  " } }, 100);
    expect(set.state.items.get(id)!.quantity).toBe("2 buste");
    expect(set.events).toHaveLength(1);
    expect(set.events[0]).toMatchObject({ field: "quantity", value: "2 buste", prev: null });

    expect(run(set.state, { type: "editItem", itemId: id, fields: { quantity: " 2 buste " } }, 200).events).toEqual([]);

    const blank = run(set.state, { type: "editItem", itemId: id, fields: { quantity: "   " } }, 300);
    expect(blank.state.items.get(id)!.quantity).toBeNull();
    expect(blank.events).toHaveLength(1);
    expect(blank.events[0]).toMatchObject({ field: "quantity", value: null, prev: "2 buste" });

    expect(run(blank.state, { type: "editItem", itemId: id, fields: { quantity: "" } }, 400).events).toEqual([]);

    const explicitNull = run(set.state, { type: "editItem", itemId: id, fields: { quantity: null } }, 500);
    expect(explicitNull.state.items.get(id)!.quantity).toBeNull();
    expect(explicitNull.events[0]).toMatchObject({ field: "quantity", value: null, prev: "2 buste" });

    // An item projected without a quantity event still reverts to null on undo.
    const legacy = applyEvents(DomainState.empty, [ev("l1", 1, "phone-a", "name", "Item B", "legacy-1"), ev("l2", 2, "phone-a", "state", "needed", "legacy-1")]);
    const legacyEdit = run(legacy, { type: "editItem", itemId: "legacy-1", fields: { quantity: "3" } }, 100);
    expect(legacyEdit.events[0]!.prev).toBeUndefined();
    const legacyUndone = run(legacyEdit.state, { type: "undo", events: legacyEdit.events }, 200);
    expect(legacyUndone.state.items.get("legacy-1")!.quantity).toBeNull();
  });

  test("moving an item to catalog clears a non-null quantity with prev and undo restores it", () => {
    let state = seed(
      { type: "addPlace", name: "Store A" },
      { type: "add", text: "Item A 3" },
      { type: "add", text: "Item B 2" },
      { type: "add", text: "Item C 4" },
      { type: "add", text: "Item D" },
    );
    const place = placeId(state, "Store A");
    const [a, b, c, d] = ["Item A", "Item B", "Item C", "Item D"].map((n) => itemId(state, n)) as [string, string, string, string];
    state = run(state, { type: "setState", itemId: b, state: "reminder" }, 10).state;
    expect(state.items.get(b)!.quantity).toBe("2");

    // check (needed -> catalog)
    const checked = run(state, { type: "check", itemId: a }, 100);
    expect(checked.state.items.get(a)).toMatchObject({ state: "catalog", quantity: null });
    expect(checked.events.find((e) => e.field === "quantity")).toMatchObject({ value: null, prev: "3" });
    const undoneCheck = run(checked.state, { type: "undo", events: checked.events }, 200);
    expect(undoneCheck.state.items.get(a)).toMatchObject({ state: "needed", quantity: "3" });

    // check (reminder -> catalog)
    const checkedRem = run(state, { type: "check", itemId: b }, 100);
    expect(checkedRem.state.items.get(b)).toMatchObject({ state: "catalog", quantity: null });
    expect(checkedRem.events.find((e) => e.field === "quantity")).toMatchObject({ value: null, prev: "2" });
    const undoneRem = run(checkedRem.state, { type: "undo", events: checkedRem.events }, 200);
    expect(undoneRem.state.items.get(b)).toMatchObject({ state: "reminder", quantity: "2" });

    // check on watchlist does not move to catalog and keeps quantity
    const watch = run(state, { type: "setState", itemId: c, state: "watchlist" }, 50).state;
    expect(watch.items.get(c)!.quantity).toBe("4");
    const boughtWatch = run(watch, { type: "check", itemId: c }, 100);
    expect(boughtWatch.state.items.get(c)).toMatchObject({ state: "watchlist", quantity: "4" });
    expect(boughtWatch.events.map((e) => e.field)).toEqual(["boughtAt", "boughtPieces"]);

    // checkAt (needed -> catalog)
    const checkedAt = run(state, { type: "checkAt", itemId: c, placeId: place, index: 0 }, 100);
    expect(checkedAt.state.items.get(c)).toMatchObject({ state: "catalog", quantity: null });
    expect(checkedAt.events.find((e) => e.field === "quantity")).toMatchObject({ value: null, prev: "4" });
    const undoneAt = run(checkedAt.state, { type: "undo", events: checkedAt.events }, 200);
    expect(undoneAt.state.items.get(c)).toMatchObject({ state: "needed", quantity: "4" });

    // setState -> catalog (with non-null and with null quantity)
    const archived = run(watch, { type: "setState", itemId: c, state: "catalog" }, 100);
    expect(archived.state.items.get(c)).toMatchObject({ state: "catalog", quantity: null });
    expect(archived.events.find((e) => e.field === "quantity")).toMatchObject({ value: null, prev: "4" });
    const undoneSet = run(archived.state, { type: "undo", events: archived.events }, 200);
    expect(undoneSet.state.items.get(c)).toMatchObject({ state: "watchlist", quantity: "4" });

    const archivedNull = run(state, { type: "setState", itemId: d, state: "catalog" }, 100);
    expect(archivedNull.events.map((e) => e.field)).toEqual(["state"]);

    // editItem state -> catalog (alone, and when quantity is also passed in the same fields object)
    const edited = run(state, { type: "editItem", itemId: a, fields: { state: "catalog" } }, 100);
    expect(edited.state.items.get(a)).toMatchObject({ state: "catalog", quantity: null });
    expect(edited.events.find((e) => e.field === "quantity")).toMatchObject({ value: null, prev: "3" });
    const undoneEdit = run(edited.state, { type: "undo", events: edited.events }, 200);
    expect(undoneEdit.state.items.get(a)).toMatchObject({ state: "needed", quantity: "3" });

    const editedBoth1 = run(state, { type: "editItem", itemId: a, fields: { state: "catalog", quantity: "6" } }, 100);
    expect(editedBoth1.state.items.get(a)).toMatchObject({ state: "catalog", quantity: null });
    expect(editedBoth1.events.filter((e) => e.field === "quantity")).toHaveLength(1);
    expect(editedBoth1.events.find((e) => e.field === "quantity")).toMatchObject({ value: null, prev: "3" });
    expect(run(editedBoth1.state, { type: "undo", events: editedBoth1.events }, 200).state.items.get(a)!.quantity).toBe("3");

    const editedBoth2 = run(state, { type: "editItem", itemId: a, fields: { quantity: "6", state: "catalog" } }, 100);
    expect(editedBoth2.state.items.get(a)).toMatchObject({ state: "catalog", quantity: null });
    expect(editedBoth2.events.filter((e) => e.field === "quantity")).toHaveLength(1);
    expect(editedBoth2.events.find((e) => e.field === "quantity")).toMatchObject({ value: null, prev: "3" });

    const editedNullBoth = run(state, { type: "editItem", itemId: d, fields: { state: "catalog", quantity: "6" } }, 100);
    expect(editedNullBoth.state.items.get(d)).toMatchObject({ state: "catalog", quantity: null });
    expect(editedNullBoth.events.map((e) => e.field)).toEqual(["state"]);

    // undo of an add with quantity clears it on return to catalog
    const addedQty = run(DomainState.empty, { type: "add", text: "Item E 3" }, 100);
    const undoneAdd = run(addedQty.state, { type: "undo", events: addedQty.events }, 200);
    expect([...undoneAdd.state.items.values()][0]).toMatchObject({ state: "catalog", quantity: null });
  });

  test("check follows the state rules and undo restores", () => {
    let state = seed({ type: "add", text: "Pane" }, { type: "add", text: "Olio" }, { type: "add", text: "Sarto" });
    const [pane, olio, sarto] = ["Pane", "Olio", "Sarto"].map((n) => itemId(state, n)) as [string, string, string];
    state = run(state, { type: "setState", itemId: olio, state: "watchlist" }).state;
    state = run(state, { type: "setState", itemId: sarto, state: "reminder" }).state;

    const checkPane = run(state, { type: "check", itemId: pane }, 5000);
    expect(checkPane.state.items.get(pane)!.state).toBe("catalog");
    const undone = run(checkPane.state, { type: "undo", events: checkPane.events }, 6000);
    expect(undone.state.items.get(pane)!.state).toBe("needed");

    const checkOlio = run(state, { type: "check", itemId: olio }, 5000);
    expect(checkOlio.state.items.get(olio)).toMatchObject({ state: "watchlist", boughtAt: 5000 });
    expect(run(state, { type: "check", itemId: sarto }).state.items.get(sarto)!.state).toBe("catalog");
    expect(run(checkPane.state, { type: "check", itemId: pane }).events).toEqual([]);
  });

  test("undo of an add leaves the item in the catalog", () => {
    const added = run(DomainState.empty, { type: "add", text: "Pane" });
    const undone = run(added.state, { type: "undo", events: added.events }, 2000);
    expect(undone.state.items.size).toBe(1);
    expect([...undone.state.items.values()][0]!.state).toBe("catalog");
  });

  test("undo of a single check event restores needed, reminder, and watchlist items", () => {
    let state = DomainState.empty;
    const log: DomainEvent[] = [];
    const step = (intent: Intent, now: number) => {
      const r = run(state, intent, now);
      state = r.state;
      log.push(...r.events);
      return r;
    };

    const lastCheck = (id: string, field: "state" | "boughtAt" = "state") => [...log].reverse().find((e) => e.entityId === id && e.field === field)!;
    step({ type: "add", text: "Pane 2" }, 100);
    step({ type: "add", text: "Portare scarpe" }, 110);
    step({ type: "add", text: "Ritirare giacca" }, 120);
    step({ type: "add", text: "Olio" }, 130);
    const [pane, scarpe, giacca, olio] = ["Pane", "Portare scarpe", "Ritirare giacca", "Olio"].map((n) => itemId(state, n)) as [
      string,
      string,
      string,
      string,
    ];
    step({ type: "setState", itemId: scarpe, state: "reminder" }, 140);
    step({ type: "setState", itemId: giacca, state: "reminder" }, 150);
    step({ type: "moveHome", itemId: giacca, to: 0 }, 160);
    const savedOrder = state.items.get(giacca)!.homeOrder;
    expect(savedOrder).not.toBeNull();
    step({ type: "setState", itemId: olio, state: "watchlist" }, 170);

    // 1. Checked needed item: undoing only the single state event restores state to needed and leaves cleared quantity as null.
    step({ type: "check", itemId: pane }, 200);
    expect(state.items.get(pane)).toMatchObject({ state: "catalog", quantity: null });
    const paneRecent = lastCheck(pane);
    expect(paneRecent.field).toBe("state");
    step({ type: "undo", events: [paneRecent] }, 210);
    expect(state.items.get(pane)).toMatchObject({ state: "needed", quantity: null });

    // 2. Checked reminder item: undoing the single state event restores state to reminder and preserves homeOrder.
    step({ type: "check", itemId: giacca }, 300);
    expect(state.items.get(giacca)!.state).toBe("catalog");
    const giaccaRecent = lastCheck(giacca);
    expect(giaccaRecent.field).toBe("state");
    step({ type: "undo", events: [giaccaRecent] }, 310);
    expect(state.items.get(giacca)).toMatchObject({ state: "reminder", homeOrder: savedOrder });
    expect(homeView(state, TODAY).reminders.map((r) => r.item.name)).toEqual(["Ritirare giacca", "Portare scarpe"]);

    // 3. First-time checked watchlist item: boughtAt has prev === undefined; undo sets boughtAt to null and .
    step({ type: "check", itemId: olio }, 400);
    expect(state.items.get(olio)).toMatchObject({ state: "watchlist", boughtAt: 400 });
    const firstWatchRecent = lastCheck(olio, "boughtAt");
    expect(firstWatchRecent.field).toBe("boughtAt");
    expect(firstWatchRecent.prev).toBeUndefined();
    step({ type: "undo", events: [firstWatchRecent] }, 410);
    expect(state.items.get(olio)).toMatchObject({ state: "watchlist", boughtAt: null });

    // 4. Repeat-checked watchlist item: boughtAt has prev set to the earlier timestamp; undo restores that earlier timestamp.
    step({ type: "check", itemId: olio }, 500);
    step({ type: "check", itemId: olio }, 600);
    expect(state.items.get(olio)!.boughtAt).toBe(600);
    const repeatWatchRecent = lastCheck(olio, "boughtAt");
    expect(repeatWatchRecent.field).toBe("boughtAt");
    expect(repeatWatchRecent.prev).toBe(500);
    step({ type: "undo", events: [repeatWatchRecent] }, 610);
    expect(state.items.get(olio)).toMatchObject({ state: "watchlist", boughtAt: 500 });
  });

  test("setPrice normalises the unit price and rejects incompatible units", () => {
    let state = seed({ type: "add", text: "Farina max 2 €/kg" }, { type: "addPlace", name: "Store A" });
    const item = itemId(state, "Farina");
    const place = placeId(state, "Store A");
    const price = { type: "setPrice", itemId: item, placeId: place, amountCents: 189, quantity: 500, quantityUnit: "g", observedOn: "2026-02-01" } as const;
    state = run(state, price).state;
    expect(state.prices.get(priceKey(item, place))).toEqual({ cents: 378, observedOn: "2026-02-01" });
    expect(() => plan(state, { ...price, quantityUnit: "ml" }, ctxAt(1))).toThrow(DomainError);
    const cleared = run(state, { type: "clearPrice", itemId: item, placeId: place });
    expect(cleared.state.prices.size).toBe(0);
    expect(cleared.events[0]!.prev).toEqual({ cents: 378, observedOn: "2026-02-01" });
  });

  test("addPlace defaults the radius", () => {
    const state = seed({ type: "addPlace", name: "Store A" });
    expect([...state.places.values()][0]).toMatchObject({ radius: 100, position: null });
  });

  test("addPlace writes the favorite flag and defaults it to false", () => {
    const favorite = run(DomainState.empty, { type: "addPlace", name: "Store A", favorite: true }, 1);
    expect(favorite.events.find((e) => e.entity === "place" && e.field === "favorite")).toMatchObject({ value: true });
    expect([...favorite.state.places.values()][0]!.favorite).toBe(true);
    const plain = run(DomainState.empty, { type: "addPlace", name: "Store B" }, 1);
    expect(plain.events.find((e) => e.entity === "place" && e.field === "favorite")).toMatchObject({ value: false });
    expect([...plain.state.places.values()][0]!.favorite).toBe(false);
  });

  test("editPlace toggles favorite with the previous value and writes nothing when unchanged", () => {
    const state = seed({ type: "addPlace", name: "Store A", favorite: true });
    const id = placeId(state, "Store A");
    const off = run(state, { type: "editPlace", placeId: id, fields: { favorite: false } });
    expect(off.events).toEqual([expect.objectContaining({ entity: "place", entityId: id, field: "favorite", value: false, prev: true })]);
    expect(off.state.places.get(id)!.favorite).toBe(false);
    expect(run(state, { type: "editPlace", placeId: id, fields: { favorite: true } }).events).toEqual([]);
  });

  test("comparePlaces puts favorites first and keeps Italian order inside each group", () => {
    const places = [
      { id: "p1", name: "mercato", favorite: true },
      { id: "p2", name: "bottega", favorite: false },
      { id: "p3", name: "Èlite", favorite: true },
      { id: "p4", name: "Emporio", favorite: false },
      { id: "p5", name: "angolo", favorite: true },
    ];
    expect([...places].sort(comparePlaces).map((p) => p.name)).toEqual(["angolo", "Èlite", "mercato", "bottega", "Emporio"]);
  });

  test("enforces text and euro-cent limits across intents and emits only valid events at boundaries", () => {
    expect(MAX_TEXT).toBe(500);
    expect(MAX_CENTS).toBe(100_000_000);

    const expectAllValid = (events: DomainEvent[]) => {
      expect(events.length).toBeGreaterThan(0);
      for (const e of events) expect("event" in validateEvent(e)).toBe(true);
    };

    const expectRejectsWithoutEmitting = (state: DomainState, intent: Intent) => {
      let ids = 0;
      expect(() =>
        plan(state, intent, {
          now: 5000,
          clientId: "phone-a",
          newId: () => `never-${++ids}`,
          today: TODAY,
        }),
      ).toThrow(DomainError);
      expect(ids).toBe(0);
    };

    const maxName = "a".repeat(MAX_TEXT);
    const overName = "a".repeat(MAX_TEXT + 1);
    const maxQty = "1" + "0".repeat(MAX_TEXT - 1);
    const overQty = "1" + "0".repeat(MAX_TEXT);

    // add: boundary-valid name, threshold and quantity
    const added = run(DomainState.empty, { type: "add", text: `${maxName} ${maxQty} max ${MAX_CENTS / 100} €/kg` }, 10);
    expectAllValid(added.events);
    const id = itemId(added.state, maxName);

    // add: over-limit name, threshold and quantity
    expectRejectsWithoutEmitting(DomainState.empty, { type: "add", text: overName });
    expectRejectsWithoutEmitting(DomainState.empty, { type: "add", text: `Farina max ${MAX_CENTS / 100 + 1} €/kg` });
    expectRejectsWithoutEmitting(DomainState.empty, { type: "add", text: "Farina max 1000000.01 €/kg" });
    expectRejectsWithoutEmitting(DomainState.empty, { type: "add", text: `Farina ${overQty}` });

    // add: appended note on existing item with mismatched threshold unit
    const suffix = "; max 12 €/l";
    const exactNote = "n".repeat(MAX_TEXT - suffix.length);
    const withExactNote = run(added.state, { type: "editItem", itemId: id, fields: { note: exactNote } }, 20).state;
    const appendedExact = run(withExactNote, { type: "add", text: `${maxName} max 12 €/l` }, 30);
    expectAllValid(appendedExact.events);
    expect(appendedExact.state.items.get(id)!.note.length).toBe(MAX_TEXT);

    const withLongNote = run(added.state, { type: "editItem", itemId: id, fields: { note: exactNote + "x" } }, 25).state;
    expectRejectsWithoutEmitting(withLongNote, { type: "add", text: `${maxName} max 12 €/l` });

    // editItem: boundary-valid text and threshold fields
    const edited = run(
      added.state,
      {
        type: "editItem",
        itemId: id,
        fields: {
          name: `  ${"b".repeat(MAX_TEXT)}  `,
          note: "d".repeat(MAX_TEXT),
          quantity: `  ${"e".repeat(MAX_TEXT)}  `,
          threshold: 0,
        },
      },
      40,
    );
    expectAllValid(edited.events);
    const editedMaxThreshold = run(edited.state, { type: "editItem", itemId: id, fields: { threshold: MAX_CENTS, note: "" } }, 50);
    expectAllValid(editedMaxThreshold.events);

    // editItem: over-limit and invalid values reject before emitting any event
    expectRejectsWithoutEmitting(edited.state, { type: "editItem", itemId: id, fields: { name: overName } });
    // The brand moved into the note: it is no longer an item field.
    expectRejectsWithoutEmitting(edited.state, { type: "editItem", itemId: id, fields: { brand: "Acme" } as never });
    expectRejectsWithoutEmitting(edited.state, { type: "editItem", itemId: id, fields: { note: "d".repeat(MAX_TEXT + 1) } });
    expectRejectsWithoutEmitting(edited.state, { type: "editItem", itemId: id, fields: { quantity: "e".repeat(MAX_TEXT + 1) } });
    expectRejectsWithoutEmitting(edited.state, { type: "editItem", itemId: id, fields: { threshold: MAX_CENTS + 1 } });
    expectRejectsWithoutEmitting(edited.state, { type: "editItem", itemId: id, fields: { threshold: -1 } });
    expectRejectsWithoutEmitting(edited.state, { type: "editItem", itemId: id, fields: { threshold: 12.5 } });
    expectRejectsWithoutEmitting(edited.state, { type: "editItem", itemId: id, fields: { name: "Valido", note: "d".repeat(MAX_TEXT + 1) } });

    // editItem: moving to catalog ignores quantity even if over-limit
    const toCatalog = run(edited.state, { type: "editItem", itemId: id, fields: { state: "catalog", quantity: "e".repeat(MAX_TEXT + 1) } }, 60);
    expectAllValid(toCatalog.events);
    expect(toCatalog.state.items.get(id)!.quantity).toBeNull();

    // addPlace & editPlace: boundary-valid and over-limit names
    const addedPlace = run(added.state, { type: "addPlace", name: `  ${"p".repeat(MAX_TEXT)}  ` }, 70);
    expectAllValid(addedPlace.events);
    const pid = placeId(addedPlace.state, "p".repeat(MAX_TEXT));
    expectRejectsWithoutEmitting(added.state, { type: "addPlace", name: "p".repeat(MAX_TEXT + 1) });

    const editedPlace = run(addedPlace.state, { type: "editPlace", placeId: pid, fields: { name: "q".repeat(MAX_TEXT) } }, 80);
    expectAllValid(editedPlace.events);
    expectRejectsWithoutEmitting(addedPlace.state, { type: "editPlace", placeId: pid, fields: { name: "q".repeat(MAX_TEXT + 1) } });

    // setPrice: boundary-valid (0 and MAX_CENTS) and over-limit (direct and via unit conversion)
    const zeroPrice = run(
      addedPlace.state,
      { type: "setPrice", itemId: id, placeId: pid, amountCents: 0, quantity: 1, quantityUnit: "kg", observedOn: "2026-02-01" },
      90,
    );
    expectAllValid(zeroPrice.events);

    const maxPrice = run(
      zeroPrice.state,
      { type: "setPrice", itemId: id, placeId: pid, amountCents: MAX_CENTS, quantity: 1, quantityUnit: "kg", observedOn: "2026-02-01" },
      100,
    );
    expectAllValid(maxPrice.events);

    expectRejectsWithoutEmitting(addedPlace.state, {
      type: "setPrice",
      itemId: id,
      placeId: pid,
      amountCents: MAX_CENTS + 1,
      quantity: 1,
      quantityUnit: "kg",
      observedOn: "2026-02-01",
    });
    expectRejectsWithoutEmitting(addedPlace.state, {
      type: "setPrice",
      itemId: id,
      placeId: pid,
      amountCents: 100_000,
      quantity: 0.5,
      quantityUnit: "g",
      observedOn: "2026-02-01",
    });
  });
});

describe("route", () => {
  const base = () =>
    seed(
      { type: "addPlace", name: "Store A" },
      { type: "add", text: "Pane" },
      { type: "add", text: "Latte" },
      { type: "add", text: "Mele" },
      { type: "add", text: "Zucchero" },
    );

  test("storeView orders by weight, then unweighted by name; checkAt applies EMA", () => {
    let state = base();
    const a = placeId(state, "Store A");
    const [pane, latte, mele] = ["Pane", "Latte", "Mele"].map((n) => itemId(state, n)) as [string, string, string];
    state = run(state, { type: "checkAt", itemId: pane, placeId: a, index: 5 }).state;
    state = run(state, { type: "setState", itemId: pane, state: "needed" }).state;
    state = run(state, { type: "checkAt", itemId: latte, placeId: a, index: 1 }).state;
    state = run(state, { type: "setState", itemId: latte, state: "needed" }).state;
    expect(state.routes.get(routeKey(pane, a))).toBe(5);
    state = run(state, { type: "checkAt", itemId: pane, placeId: a, index: 0 }).state;
    expect(state.routes.get(routeKey(pane, a))).toBeCloseTo(3.5);
    state = run(state, { type: "setState", itemId: pane, state: "needed" }).state;
    expect(storeView(state, a, TODAY).needed.map((r) => r.item.name)).toEqual(["Latte", "Pane", "Mele", "Zucchero"]);

    state = run(state, { type: "move", placeId: a, itemId: mele, to: 1 }).state;
    expect(storeView(state, a, TODAY).needed.map((r) => r.item.name)).toEqual(["Latte", "Mele", "Pane", "Zucchero"]);
  });

  describe("move", () => {
    const names = (state: DomainState, place: string) => storeView(state, place, TODAY).needed.map((r) => r.item.name);
    const weights = (state: DomainState, place: string, ...n: string[]) => n.map((x) => state.routes.get(routeKey(itemId(state, x), place)));
    const withWeights = (w: Record<string, number>) => {
      let state = base();
      const a = placeId(state, "Store A");
      for (const [name, weight] of Object.entries(w)) state = run(state, { type: "checkAt", itemId: itemId(state, name), placeId: a, index: weight }).state;
      for (const name of Object.keys(w)) state = run(state, { type: "setState", itemId: itemId(state, name), state: "needed" }).state;
      return { state, a };
    };
    const mv = (state: DomainState, a: string, name: string, direction: "up" | "down") => {
      const at = storeView(state, a, TODAY).needed.findIndex((r) => r.item.name === name);
      return run(state, { type: "move", placeId: a, itemId: itemId(state, name), to: direction === "up" ? Math.max(0, at - 1) : Math.min(storeView(state, a, TODAY).needed.length - 1, at + 1) });
    };
    const mvTo = (state: DomainState, a: string, name: string, to: number) => run(state, { type: "move", placeId: a, itemId: itemId(state, name), to });

    test("distinct weights: only the moved item gets a weight, strictly between its new neighbours", () => {
      const { state, a } = withWeights({ Latte: 1, Mele: 2, Pane: 3, Zucchero: 4 });
      const r = mv(state, a, "Zucchero", "up");
      expect(r.events).toHaveLength(1);
      expect(weights(r.state, a, "Zucchero")[0]).toBeCloseTo(2.5);
      expect(names(r.state, a)).toEqual(["Latte", "Mele", "Zucchero", "Pane"]);
      const top = mv(state, a, "Mele", "up");
      expect(top.events).toHaveLength(1);
      expect(weights(top.state, a, "Mele")[0]).toBe(0);
    });

    test("moves to any target index, and projecting the log agrees", () => {
      let state = seed(...["Arance", "Burro", "Cipolle", "Datteri", "Erbette"].map((text) => ({ type: "add", text }) as const), { type: "addPlace", name: "Store A" });
      const a = placeId(state, "Store A");
      const start = state;
      expect(names(state, a)).toEqual(["Arance", "Burro", "Cipolle", "Datteri", "Erbette"]);
      const first = mvTo(state, a, "Erbette", 0);
      expect(names(first.state, a)).toEqual(["Erbette", "Arance", "Burro", "Cipolle", "Datteri"]);
      expect(names(applyEvents(start, first.events), a)).toEqual(names(first.state, a));
      const far = mvTo(state, a, "Arance", 3);
      expect(names(far.state, a)).toEqual(["Burro", "Cipolle", "Datteri", "Arance", "Erbette"]);
      expect(names(applyEvents(start, far.events), a)).toEqual(names(far.state, a));
    });

    test("target equal to the current index does nothing, an invalid target throws", () => {
      const { state, a } = withWeights({ Latte: 1, Mele: 2, Pane: 3, Zucchero: 4 });
      expect(mvTo(state, a, "Mele", 1).events).toEqual([]);
      for (const bad of [-1, 4, 1.5]) expect(() => mvTo(state, a, "Mele", bad)).toThrow(DomainError);
    });

    test("ends of the list do nothing", () => {
      const { state, a } = withWeights({ Latte: 1, Mele: 2, Pane: 3, Zucchero: 4 });
      expect(mv(state, a, "Latte", "up").events).toEqual([]);
      expect(mv(state, a, "Zucchero", "down").events).toEqual([]);
      const none = base();
      expect(mv(none, placeId(none, "Store A"), "Latte", "up").events).toEqual([]);
    });

    test("tied neighbours get a strict run", () => {
      const { state, a } = withWeights({ Latte: 0, Mele: 0, Pane: 1 });
      expect(names(state, a)).toEqual(["Latte", "Mele", "Pane", "Zucchero"]);
      const r = mv(state, a, "Pane", "up");
      expect(names(r.state, a)).toEqual(["Latte", "Pane", "Mele", "Zucchero"]);
      const [l, p, m] = weights(r.state, a, "Latte", "Pane", "Mele") as [number, number, number];
      expect(l < p && p < m).toBe(true);
      expect(r.events.length).toBeLessThanOrEqual(3);
      expect(weights(r.state, a, "Zucchero")).toEqual([undefined]);
      // Moving the first of a tied pair down also works.
      const down = mv(state, a, "Latte", "down");
      expect(names(down.state, a)).toEqual(["Mele", "Latte", "Pane", "Zucchero"]);
      const [m2, l2] = weights(down.state, a, "Mele", "Latte") as [number, number];
      expect(m2 < l2).toBe(true);
    });

    test("unweighted items: only the smallest run gets weights, the rest stays unweighted", () => {
      const state = base();
      const a = placeId(state, "Store A");
      expect(names(state, a)).toEqual(["Latte", "Mele", "Pane", "Zucchero"]);
      const r = mv(state, a, "Pane", "up");
      expect(names(r.state, a)).toEqual(["Latte", "Pane", "Mele", "Zucchero"]);
      expect(r.events).toHaveLength(2);
      expect(weights(r.state, a, "Mele", "Zucchero")).toEqual([undefined, undefined]);
      const d = mv(state, a, "Latte", "down");
      expect(names(d.state, a)).toEqual(["Mele", "Latte", "Pane", "Zucchero"]);
      expect(d.events).toHaveLength(2);
    });

    test("weighted item moved down into the unweighted zone", () => {
      const { state, a } = withWeights({ Latte: 1 });
      const r = mv(state, a, "Latte", "down");
      expect(names(r.state, a)).toEqual(["Mele", "Latte", "Pane", "Zucchero"]);
      expect(r.events).toHaveLength(1);
      expect(weights(r.state, a, "Pane")).toEqual([undefined]);
    });

    test("repeated moves give the expected order, and projecting the whole log agrees", () => {
      const { state: start, a } = withWeights({ Latte: 0, Mele: 0 });
      let state = start;
      const log: DomainEvent[] = [];
      const step = (name: string, direction: "up" | "down") => {
        const r = mv(state, a, name, direction);
        state = r.state;
        log.push(...r.events);
      };
      for (const name of ["Pane", "Pane", "Zucchero", "Zucchero", "Zucchero"]) step(name, "up");
      step("Latte", "down");
      expect(names(state, a)).toEqual(["Zucchero", "Pane", "Mele", "Latte"]);
      expect(names(applyEvents(start, log), a)).toEqual(names(state, a));
    });
  });
});

describe("home order", () => {
  const reminders = (state: DomainState) => homeView(state, TODAY).reminders.map((r) => r.item.name);
  const needed = (state: DomainState) => homeView(state, TODAY).needed.map((r) => r.item.name);
  const watchlist = (state: DomainState) => homeView(state, TODAY).watchlist.map((r) => r.item.name);
  const base = () => {
    let state = seed(
      { type: "addPlace", name: "Store A" },
      { type: "add", text: "Ritirare giacca" },
      { type: "add", text: "Comprare francobolli" },
      { type: "add", text: "Portare scarpe" },
    );
    for (const name of ["Ritirare giacca", "Comprare francobolli", "Portare scarpe"])
      state = run(state, { type: "setState", itemId: itemId(state, name), state: "reminder" }).state;
    return state;
  };
  const mvTo = (state: DomainState, name: string, to: number, now = 1000, clientId = "phone-a") =>
    run(state, { type: "moveHome", itemId: itemId(state, name), to }, now, clientId);

  test("unordered reminders sort by name; moves reorder them and projecting the log agrees", () => {
    const start = base();
    expect(reminders(start)).toEqual(["Comprare francobolli", "Portare scarpe", "Ritirare giacca"]);
    const first = mvTo(start, "Ritirare giacca", 0);
    expect(reminders(first.state)).toEqual(["Ritirare giacca", "Comprare francobolli", "Portare scarpe"]);
    expect(first.events.every((e) => e.entity === "item" && e.field === "homeOrder")).toBe(true);
    const second = mvTo(first.state, "Comprare francobolli", 2);
    expect(reminders(second.state)).toEqual(["Ritirare giacca", "Portare scarpe", "Comprare francobolli"]);
    expect(reminders(applyEvents(start, [...first.events, ...second.events]))).toEqual(reminders(second.state));
  });

  test("needed and watchlist items are ordered by hand too, each section on its own", () => {
    let state = seed({ type: "add", text: "Pane" }, { type: "add", text: "Latte" }, { type: "add", text: "Mele" }, { type: "add", text: "Olio" }, { type: "add", text: "Caffè" });
    for (const name of ["Olio", "Caffè"]) state = run(state, { type: "setState", itemId: itemId(state, name), state: "watchlist" }).state;
    expect(needed(state)).toEqual(["Latte", "Mele", "Pane"]);
    expect(watchlist(state)).toEqual(["Caffè", "Olio"]);
    state = mvTo(state, "Pane", 0).state;
    expect(needed(state)).toEqual(["Pane", "Latte", "Mele"]);
    state = mvTo(state, "Olio", 0).state;
    expect(watchlist(state)).toEqual(["Olio", "Caffè"]);
    expect(needed(state)).toEqual(["Pane", "Latte", "Mele"]);
    state = mvTo(state, "Latte", 2).state;
    expect(needed(state)).toEqual(["Pane", "Mele", "Latte"]);
  });

  test("never ordered items come after the ordered ones, by name", () => {
    let state = seed({ type: "add", text: "Zucchero" }, { type: "add", text: "Burro" }, { type: "add", text: "Mele" });
    state = mvTo(state, "Zucchero", 0).state;
    expect(needed(state)).toEqual(["Zucchero", "Burro", "Mele"]);
    expect(state.items.get(itemId(state, "Zucchero"))!.homeOrder).not.toBeNull();
    expect(state.items.get(itemId(state, "Mele"))!.homeOrder).toBeNull();
    state = run(state, { type: "add", text: "Aglio" }).state;
    expect(needed(state)).toEqual(["Zucchero", "Aglio", "Burro", "Mele"]);
  });

  test("the legacy reminder order is read until homeOrder is set, and only for reminders", () => {
    let state = base();
    const legacy = (name: string, order: number) =>
      (state = run(state, { type: "editItem", itemId: itemId(state, name), fields: { reminderOrder: order } }).state);
    legacy("Portare scarpe", 0);
    legacy("Ritirare giacca", 1);
    expect(reminders(state)).toEqual(["Portare scarpe", "Ritirare giacca", "Comprare francobolli"]);
    // A move reads the legacy orders and writes only homeOrder.
    const moved = mvTo(state, "Comprare francobolli", 1);
    expect(moved.events.every((e) => e.field === "homeOrder")).toBe(true);
    expect(reminders(moved.state)).toEqual(["Portare scarpe", "Comprare francobolli", "Ritirare giacca"]);
    // homeOrder wins over a legacy order once set.
    const scarpe = itemId(state, "Portare scarpe");
    const set = run(moved.state, { type: "editItem", itemId: scarpe, fields: { homeOrder: 5 } }).state;
    expect(set.items.get(scarpe)!.reminderOrder).toBe(0);
    expect(reminders(set)).toEqual(["Comprare francobolli", "Ritirare giacca", "Portare scarpe"]);
    // A stale legacy order on an item that is no longer a reminder is ignored.
    let other = seed({ type: "add", text: "Burro" }, { type: "add", text: "Zucchero" });
    other = run(other, { type: "editItem", itemId: itemId(other, "Zucchero"), fields: { reminderOrder: 0 } }).state;
    expect(needed(other)).toEqual(["Burro", "Zucchero"]);
  });

  test("an item entering a Home section goes after the ordered ones, an undone check returns to its place", () => {
    let state = mvTo(base(), "Ritirare giacca", 0).state;
    state = mvTo(state, "Comprare francobolli", 2).state;
    expect(reminders(state)).toEqual(["Ritirare giacca", "Portare scarpe", "Comprare francobolli"]);

    let added = run(state, { type: "add", text: "Annaffiare piante" }).state;
    added = run(added, { type: "setState", itemId: itemId(added, "Annaffiare piante"), state: "reminder" }).state;
    expect(reminders(added)).toEqual(["Ritirare giacca", "Portare scarpe", "Comprare francobolli", "Annaffiare piante"]);

    const giacca = itemId(state, "Ritirare giacca");
    const back = run(run(state, { type: "setState", itemId: giacca, state: "catalog" }).state, { type: "setState", itemId: giacca, state: "reminder" });
    expect(reminders(back.state)).toEqual(["Portare scarpe", "Comprare francobolli", "Ritirare giacca"]);
    expect(back.state.items.get(giacca)).toMatchObject({ homeOrder: null, reminderOrder: null });

    const viaAdd = run(run(state, { type: "check", itemId: giacca }).state, { type: "add", text: "Ritirare giacca" }).state;
    expect(viaAdd.items.get(giacca)!.homeOrder).toBeNull();
    const viaEdit = run(viaAdd, { type: "editItem", itemId: giacca, fields: { state: "reminder" } }).state;
    expect(reminders(viaEdit)).toEqual(["Portare scarpe", "Comprare francobolli", "Ritirare giacca"]);

    const checked = run(state, { type: "check", itemId: giacca }, 2000);
    expect(checked.events.some((e) => e.field === "homeOrder")).toBe(false);
    const undone = run(checked.state, { type: "undo", events: checked.events }, 3000);
    expect(reminders(undone.state)).toEqual(["Ritirare giacca", "Portare scarpe", "Comprare francobolli"]);
  });

  test("undo of a first move returns the items to their name order", () => {
    const start = base();
    const moved = mvTo(start, "Ritirare giacca", 0);
    const undone = run(moved.state, { type: "undo", events: moved.events }, 2000);
    expect(reminders(undone.state)).toEqual(["Comprare francobolli", "Portare scarpe", "Ritirare giacca"]);
    expect([...undone.state.items.values()].every((i) => i.homeOrder === null)).toBe(true);
  });

  test("one order for the household: two phones moving the same item, the later move wins on both", () => {
    const start = mvTo(base(), "Comprare francobolli", 0).state;
    expect(reminders(start)).toEqual(["Comprare francobolli", "Portare scarpe", "Ritirare giacca"]);
    const a = mvTo(start, "Comprare francobolli", 2, 5000, "phone-a");
    const b = mvTo(start, "Comprare francobolli", 1, 5001, "phone-b");
    expect(reminders(a.state)).toEqual(["Portare scarpe", "Ritirare giacca", "Comprare francobolli"]);
    expect(reminders(b.state)).toEqual(["Portare scarpe", "Comprare francobolli", "Ritirare giacca"]);
    const onA = applyEvents(a.state, b.events);
    const onB = applyEvents(b.state, a.events);
    expect(reminders(onA)).toEqual(["Portare scarpe", "Comprare francobolli", "Ritirare giacca"]);
    expect(reminders(onB)).toEqual(reminders(onA));
    // Same time: the tie is broken by client id, the same way on both phones.
    const c = mvTo(start, "Comprare francobolli", 2, 6000, "phone-c");
    const d = mvTo(start, "Comprare francobolli", 1, 6000, "phone-d");
    expect(reminders(applyEvents(c.state, d.events))).toEqual(reminders(applyEvents(d.state, c.events)));
  });

  test("the Home order is independent from the route of a place", () => {
    let state = seed({ type: "addPlace", name: "Store A" }, { type: "add", text: "Latte" }, { type: "add", text: "Mele" }, { type: "add", text: "Pane" });
    const a = placeId(state, "Store A");
    const route = () => storeView(state, a, TODAY).needed.map((r) => r.item.name);
    state = run(state, { type: "move", placeId: a, itemId: itemId(state, "Pane"), to: 0 }).state;
    expect(route()).toEqual(["Pane", "Latte", "Mele"]);
    expect(needed(state)).toEqual(["Latte", "Mele", "Pane"]);
    const home = mvTo(state, "Mele", 0);
    expect(home.events.every((e) => e.entity === "item" && e.field === "homeOrder")).toBe(true);
    state = home.state;
    expect(needed(state)).toEqual(["Mele", "Latte", "Pane"]);
    expect(route()).toEqual(["Pane", "Latte", "Mele"]);
  });

  test("storeView reminders follow the Home order for that place", () => {
    let state = base();
    const a = placeId(state, "Store A");
    for (const name of ["Ritirare giacca", "Portare scarpe"]) state = run(state, { type: "editItem", itemId: itemId(state, name), fields: { placeId: a } }).state;
    state = mvTo(state, "Ritirare giacca", 0).state;
    expect(storeView(state, a, TODAY).reminders.map((r) => r.item.name)).toEqual(["Ritirare giacca", "Portare scarpe"]);
    state = mvTo(state, "Ritirare giacca", 2).state;
    expect(reminders(state)).toEqual(["Comprare francobolli", "Portare scarpe", "Ritirare giacca"]);
    expect(storeView(state, a, TODAY).reminders.map((r) => r.item.name)).toEqual(["Portare scarpe", "Ritirare giacca"]);
  });

  test("target equal to the current index does nothing; invalid targets and catalog items throw", () => {
    const state = base();
    expect(mvTo(state, "Portare scarpe", 1).events).toEqual([]);
    for (const bad of [-1, 3, 1.5]) expect(() => mvTo(state, "Portare scarpe", bad)).toThrow(DomainError);
    const withNeeded = seed({ type: "add", text: "Pane" });
    expect(mvTo(withNeeded, "Pane", 0).events).toEqual([]);
    const archived = run(withNeeded, { type: "setState", itemId: itemId(withNeeded, "Pane"), state: "catalog" }).state;
    expect(() => mvTo(archived, "Pane", 0)).toThrow(DomainError);
  });
});

describe("views", () => {
  test("bestPrice returns the lowest price across places and ignores preferred place", () => {
    let state = seed(
      { type: "addPlace", name: "Store A" },
      { type: "addPlace", name: "Store B" },
      { type: "addPlace", name: "Store C" },
      { type: "add", text: "Farina max 5 €/kg" },
    );
    const [a, b, c, item] = [
      placeId(state, "Store A"),
      placeId(state, "Store B"),
      placeId(state, "Store C"),
      itemId(state, "Farina"),
    ] as [string, string, string, string];
    const price = (placeId: string, amountCents: number, observedOn = "2026-01-01") =>
      ({ type: "setPrice", itemId: item, placeId, amountCents, quantity: 1, quantityUnit: "kg", observedOn }) as const;

    expect(bestPrice(state, item)).toBeNull();
    state = run(state, { type: "setAvailable", itemId: item, placeId: a, available: true }).state;
    expect(bestPrice(state, item)).toBeNull();

    state = run(state, price(a, 240, "2026-01-01")).state;
    state = run(state, price(b, 210, "2026-01-02")).state;
    expect(bestPrice(state, item)).toEqual({
      place: state.places.get(b)!,
      price: { cents: 210, observedOn: "2026-01-02" },
    });

    // Ties break deterministically by state.places iteration order (Store B before Store C).
    state = run(state, price(c, 210, "2026-01-03")).state;
    expect(bestPrice(state, item)).toEqual({
      place: state.places.get(b)!,
      price: { cents: 210, observedOn: "2026-01-02" },
    });

    // Setting a preferred place does not affect bestPrice, while suggestedPlace still prefers it.
    state = run(state, { type: "editItem", itemId: item, fields: { placeId: a } }).state;
    expect(bestPrice(state, item)!.place.id).toBe(b);
    expect(suggestedPlace(state, item)!.id).toBe(a);
  });

  test("suggestedPlace picks the lowest price for an item with no preferred place, else the preferred one", () => {
    let state = seed({ type: "addPlace", name: "Store A" }, { type: "addPlace", name: "Store B" }, { type: "add", text: "Farina max 5 €/kg" });
    const [a, b, item] = [placeId(state, "Store A"), placeId(state, "Store B"), itemId(state, "Farina")] as [string, string, string];
    const price = (placeId: string, amountCents: number) =>
      ({ type: "setPrice", itemId: item, placeId, amountCents, quantity: 1, quantityUnit: "kg", observedOn: "2026-01-01" }) as const;
    expect(suggestedPlace(state, item)).toBeNull();
    // Data written before every linked item had a preferred place: prices but no placeId.
    const withoutPreferred = (intent: Intent) => plan(state, intent, ctxAt(50)).filter((e) => e.field !== "placeId");
    state = applyEvents(state, withoutPreferred(price(a, 240)));
    state = applyEvents(state, withoutPreferred(price(b, 210)));
    expect(state.items.get(item)!.placeId).toBeNull();
    expect(suggestedPlace(state, item)!.id).toBe(b);
    state = run(state, { type: "editItem", itemId: item, fields: { placeId: a } }).state;
    expect(suggestedPlace(state, item)!.id).toBe(a);
    expect(homeView(state, TODAY).needed[0]).toMatchObject({ price: { cents: 240 } });
  });

  test("nearestPlace picks the nearer overlapping place and ignores others", () => {
    const state = seed(
      { type: "addPlace", name: "Store A", position: { lat: 45.0, lon: 9.0 }, radius: 200 },
      { type: "addPlace", name: "Store B", position: { lat: 45.001, lon: 9.0 }, radius: 200 },
      { type: "addPlace", name: "Tailor" },
      { type: "addPlace", name: "Store C", position: { lat: 46, lon: 9 } },
    );
    expect(nearestPlace(state, { lat: 45.0007, lon: 9.0 })!.name).toBe("Store B");
    expect(nearestPlace(state, { lat: 45.0002, lon: 9.0 })!.name).toBe("Store A");
    expect(nearestPlace(state, { lat: 50, lon: 9 })).toBeNull();
  });

  test("watchlist rows flag missingPrice; reminders by place", () => {
    let state = seed(
      { type: "addPlace", name: "Store A" },
      { type: "addPlace", name: "Store B" },
      { type: "add", text: "Olio max 9 €/l" },
      { type: "add", text: "Ritirare giacca" },
      { type: "add", text: "Pane" },
    );
    const [a, b, olio, giacca, pane] = [placeId(state, "Store A"), placeId(state, "Store B"), itemId(state, "Olio"), itemId(state, "Ritirare giacca"), itemId(state, "Pane")] as [string, string, string, string, string];
    state = run(state, { type: "setState", itemId: olio, state: "watchlist" }).state;
    state = run(state, { type: "editItem", itemId: giacca, fields: { state: "reminder", placeId: b } }).state;
    state = run(state, { type: "editItem", itemId: pane, fields: { placeId: b } }).state;
    state = run(state, { type: "setPrice", itemId: olio, placeId: a, amountCents: 850, quantity: 1, quantityUnit: "l", observedOn: "2026-01-01" }).state;
    expect(storeView(state, a, TODAY).watchlist[0]).toMatchObject({ missingPrice: false });
    // Olio is linked to Store A only (its price): Store B's watchlist leaves it out, like Needed.
    expect(storeView(state, b, TODAY).watchlist).toEqual([]);
    expect(storeView(state, a, TODAY).reminders).toEqual([]);
    expect(storeView(state, b, TODAY).reminders.map((r) => r.item.name)).toEqual(["Ritirare giacca"]);
    expect(storeView(state, a, TODAY).elsewhere.map((r) => r.item.name)).toEqual(["Pane"]);
    expect(storeView(state, a, TODAY).needed[0]).toBeUndefined();
    expect(storeView(state, b, TODAY).needed[0]).toMatchObject({ missingPrice: true });
  });

  test("storeView watchlist follows the Needed rule at every place: linked here or linked nowhere", () => {
    let state = seed(
      { type: "addPlace", name: "Store A" },
      { type: "addPlace", name: "Store B" },
      { type: "add", text: "Caffè" },
      { type: "add", text: "Riso" },
      { type: "add", text: "Sale" },
    );
    const [a, b] = [placeId(state, "Store A"), placeId(state, "Store B")];
    const [caffe, riso, sale] = ["Caffè", "Riso", "Sale"].map((n) => itemId(state, n)) as [string, string, string];
    for (const id of [caffe, riso, sale]) state = run(state, { type: "setState", itemId: id, state: "watchlist" }).state;
    state = run(state, { type: "setAvailable", itemId: caffe, placeId: a, available: true }).state;
    state = run(state, { type: "setAvailable", itemId: riso, placeId: b, available: true }).state;
    const names = (placeId: string) => storeView(state, placeId, TODAY).watchlist.map((r) => r.item.name);
    expect(names(a)).toEqual(["Caffè", "Sale"]);
    expect(names(b)).toEqual(["Riso", "Sale"]);
  });

  test("storeView keeps the watchlist by name: the threshold never changes the order", () => {
    let state = seed(
      { type: "addPlace", name: "Store A" },
      { type: "add", text: "Farina max 3 €/kg" },
      { type: "add", text: "Tonno max 15 €/kg" },
      { type: "add", text: "Burro max 5 €/kg" },
      { type: "add", text: "Olio max 9 €/l" },
      { type: "add", text: "Aceto max 4 €/l" },
    );
    const a = placeId(state, "Store A");
    const [farina, tonno, burro, olio, aceto] = ["Farina", "Tonno", "Burro", "Olio", "Aceto"].map((n) => itemId(state, n)) as [
      string,
      string,
      string,
      string,
      string,
    ];
    for (const id of [farina, tonno, burro, olio, aceto]) state = run(state, { type: "setState", itemId: id, state: "watchlist" }).state;
    const price = (itemId: string, amountCents: number, quantityUnit: "kg" | "l") =>
      ({ type: "setPrice", itemId, placeId: a, amountCents, quantity: 1, quantityUnit, observedOn: "2026-01-01" }) as const;
    // Tonno: strictly below threshold; Olio: at threshold; Aceto & Farina: above threshold; Burro: missing price.
    state = run(state, price(tonno, 1200, "kg")).state;
    state = run(state, price(olio, 900, "l")).state;
    state = run(state, price(aceto, 450, "l")).state;
    state = run(state, price(farina, 350, "kg")).state;

    const watchlist = storeView(state, a, TODAY).watchlist;
    expect(watchlist.map((r) => r.item.name)).toEqual(["Aceto", "Burro", "Farina", "Olio", "Tonno"]);
  });

  describe("places without a price", () => {
    const price = (itemId: string, placeId: string) =>
      ({ type: "setPrice", itemId, placeId, amountCents: 300, quantity: 1, quantityUnit: "kg", observedOn: "2026-01-01" }) as const;
    const stores = () =>
      seed(
        ...["Store A", "Store B", "Store C", "Store D"].map((name) => ({ type: "addPlace", name }) as const),
        { type: "add", text: "Farina max 5 €/kg" },
        { type: "add", text: "Sale" },
        { type: "add", text: "Zucchero" },
      );

    test("a needed item is needed at its preferred, available and priced places, elsewhere at others", () => {
      let state = stores();
      const [a, b, c, d, x] = [placeId(state, "Store A"), placeId(state, "Store B"), placeId(state, "Store C"), placeId(state, "Store D"), itemId(state, "Farina")] as [string, string, string, string, string];
      state = run(state, { type: "editItem", itemId: x, fields: { placeId: a } }).state;
      state = run(state, { type: "setAvailable", itemId: x, placeId: b, available: true }).state;
      state = run(state, price(x, c)).state;
      for (const p of [a, b, c]) expect(storeView(state, p, TODAY).needed.map((r) => r.item.name)).toContain("Farina");
      expect(storeView(state, b, TODAY).needed.find((r) => r.item.id === x)).toMatchObject({ missingPrice: true });
      expect(storeView(state, d, TODAY).needed.map((r) => r.item.name)).not.toContain("Farina");
      expect(storeView(state, d, TODAY).elsewhere.map((r) => [r.item.name, r.place?.id])).toEqual([["Farina", a]]);
    });

    test("suggestedPlace falls back to an available place; unlinked items are needed everywhere", () => {
      let state = stores();
      const [a, b, y, z] = [placeId(state, "Store A"), placeId(state, "Store B"), itemId(state, "Sale"), itemId(state, "Zucchero")] as [string, string, string, string];
      expect(suggestedPlace(state, y)).toBeNull();
      state = run(state, { type: "setAvailable", itemId: y, placeId: b, available: true }).state;
      expect(suggestedPlace(state, y)!.id).toBe(b);
      expect(storeView(state, a, TODAY).needed.map((r) => r.item.name)).toEqual(["Farina", "Zucchero"]);
      expect(storeView(state, a, TODAY).elsewhere.map((r) => r.item.name)).toEqual(["Sale"]);
      expect(storeView(state, b, TODAY).needed.map((r) => r.item.name)).toEqual(["Farina", "Sale", "Zucchero"]);
      expect(linkedPlaces(state, z)).toEqual([]);
    });

    test("a reminder with an available place still shows only at its preferred place", () => {
      let state = stores();
      const [a, b, x] = [placeId(state, "Store A"), placeId(state, "Store B"), itemId(state, "Farina")] as [string, string, string];
      state = run(state, { type: "editItem", itemId: x, fields: { state: "reminder", placeId: a } }).state;
      state = run(state, { type: "setAvailable", itemId: x, placeId: b, available: true }).state;
      expect(storeView(state, a, TODAY).reminders.map((r) => r.item.name)).toEqual(["Farina"]);
      expect(storeView(state, b, TODAY).reminders).toEqual([]);
    });

    test("a place stays linked while priced or available, and drops out when neither", () => {
      let state = stores();
      const [a, b, x] = [placeId(state, "Store A"), placeId(state, "Store B"), itemId(state, "Farina")] as [string, string, string];
      state = run(state, { type: "editItem", itemId: x, fields: { placeId: a } }).state;
      state = run(state, price(x, b)).state;
      state = run(state, { type: "setAvailable", itemId: x, placeId: b, available: true }).state;
      state = run(state, { type: "clearPrice", itemId: x, placeId: b }).state;
      expect(linkedPlaces(state, x).map((p) => p.id)).toEqual([a, b]);
      state = run(state, { type: "setAvailable", itemId: x, placeId: b, available: false }).state;
      expect(linkedPlaces(state, x).map((p) => p.id)).toEqual([a]);
    });
  });

  test("search matches name prefix, then name, then note, accent-insensitive", () => {
    let state = seed({ type: "add", text: "Caffè" }, { type: "add", text: "Decaffeinato" }, { type: "add", text: "Biscotti" }, { type: "add", text: "Olio" });
    state = run(state, { type: "editItem", itemId: itemId(state, "Biscotti"), fields: { note: "Caffetteria Z" } }).state;
    state = run(state, { type: "editItem", itemId: itemId(state, "Olio"), fields: { note: "Acme · bio" } }).state;
    expect(search(state, "caffe").map((i) => i.name)).toEqual(["Caffè", "Decaffeinato", "Biscotti"]);
    expect(search(state, "acme").map((i) => i.name)).toEqual(["Olio"]);
    expect(search(state, "")).toEqual([]);
  });

  test("a brand event from the log or an older phone is valid but not projected", () => {
    const state = seed({ type: "add", text: "Olio" });
    const id = itemId(state, "Olio");
    const legacy = { id: "legacy-1", entity: "item", entityId: id, field: "brand", value: "Acme", at: 99, clientId: "old-phone" };
    expect(validateEvent(legacy)).toEqual({ event: legacy as unknown as DomainEvent });
    const next = applyEvents(state, [legacy as unknown as DomainEvent]);
    expect(next.items.get(id)).not.toHaveProperty("brand");
    expect(validateEvent({ ...legacy, field: "colour" })).toEqual({ error: "unknown field for item" });
  });

  test("a place kind event from the log or an older phone is valid but not projected", () => {
    const state = seed({ type: "addPlace", name: "Store A" });
    const id = placeId(state, "Store A");
    const legacy = { id: "legacy-2", entity: "place", entityId: id, field: "kind", value: "other", at: 99, clientId: "old-phone" };
    expect(validateEvent(legacy)).toEqual({ event: legacy as unknown as DomainEvent });
    expect(validateEvent({ ...legacy, value: "shop" })).toEqual({ error: "invalid value for place.kind" });
    const next = applyEvents(state, [legacy as unknown as DomainEvent]);
    expect(next.places.get(id)).not.toHaveProperty("kind");
  });

  test("addPlace no longer writes a kind", () => {
    const events = plan(DomainState.empty, { type: "addPlace", name: "Store A" }, ctxAt(1));
    expect(events.map((e) => e.field)).toEqual(["name", "position", "radius", "favorite"]);
  });

  test("nearestRadiusStep puts any valid radius on one of the four steps", () => {
    expect([10, 50, 74, 75, 76, 120, 125, 150, 175, 200, 5000].map(nearestRadiusStep)).toEqual([50, 50, 50, 50, 100, 100, 100, 150, 150, 200, 200]);
  });
});

describe("price and entry", () => {
  test("quantityUnitsFor lists the quantity units of an item unit", () => {
    expect(quantityUnitsFor("kg")).toEqual(["g", "kg"]);
    expect(quantityUnitsFor("l")).toEqual(["ml", "cl", "l"]);
    expect(quantityUnitsFor("piece")).toEqual(["piece"]);
    for (const unit of ["kg", "l", "piece"] as const) {
      for (const q of quantityUnitsFor(unit)) expect(unitPrice(100, 1, q, unit)).not.toBeNull();
    }
  });
  test("unitPrice", () => {
    expect(unitPrice(189, 500, "g", "kg")).toBe(378);
    expect(unitPrice(100, 1, "piece", "kg")).toBeNull();
    expect(unitPrice(150, 75, "cl", "l")).toBe(200);
    expect(unitPrice(100, 0, "kg", "kg")).toBeNull();
  });

  test("parseEntry", () => {
    expect(parseEntry("Olio extravergine max 9 €/l")).toEqual({ name: "Olio extravergine", threshold: { cents: 900, unit: "l" }, quantity: null });
    expect(parseEntry("Burro max 9,50")).toEqual({ name: "Burro", threshold: { cents: 950, unit: null }, quantity: null });
    expect(parseEntry("Burro MAX 2.5€")).toEqual({ name: "Burro", threshold: { cents: 250, unit: null }, quantity: null });
    expect(parseEntry("Uova max 3 €/pz")).toEqual({ name: "Uova", threshold: { cents: 300, unit: "piece" }, quantity: null });
    expect(parseEntry("  Pane  ")).toEqual({ name: "Pane", threshold: null, quantity: null });
    expect(parseEntry("maximum pepper").threshold).toBeNull();
  });

  test("parseEntry extracts a trailing quantity before an optional max suffix", () => {
    expect(parseEntry("Item A 1")).toEqual({ name: "Item A", threshold: null, quantity: "1" });
    expect(parseEntry("Item A x1")).toEqual({ name: "Item A", threshold: null, quantity: "1" });
    expect(parseEntry("Item A 3")).toEqual({ name: "Item A", threshold: null, quantity: "3" });
    expect(parseEntry("Item A x2")).toEqual({ name: "Item A", threshold: null, quantity: "2" });
    expect(parseEntry("Item A X12")).toEqual({ name: "Item A", threshold: null, quantity: "12" });
    expect(parseEntry("Item A 4 max 5")).toEqual({ name: "Item A", threshold: { cents: 500, unit: null }, quantity: "4" });
    expect(parseEntry("Item A x2 max 9 €/kg")).toEqual({ name: "Item A", threshold: { cents: 900, unit: "kg" }, quantity: "2" });
    expect(parseEntry("Item A max 5")).toEqual({ name: "Item A", threshold: { cents: 500, unit: null }, quantity: null });
    expect(parseEntry("Item A 2 3")).toEqual({ name: "Item A 2", threshold: null, quantity: "3" });
  });

  test("parseEntry leaves non-quantities in the name", () => {
    expect(parseEntry("Item A 0")).toEqual({ name: "Item A 0", threshold: null, quantity: null });
    expect(parseEntry("Item A x0")).toEqual({ name: "Item A x0", threshold: null, quantity: null });
    expect(parseEntry("Item A 03")).toEqual({ name: "Item A 03", threshold: null, quantity: null });
    expect(parseEntry("Item A x03")).toEqual({ name: "Item A x03", threshold: null, quantity: null });
    expect(parseEntry("Item A 1,5")).toEqual({ name: "Item A 1,5", threshold: null, quantity: null });
    expect(parseEntry("Item A 2x")).toEqual({ name: "Item A 2x", threshold: null, quantity: null });
    expect(parseEntry("Item B12")).toEqual({ name: "Item B12", threshold: null, quantity: null });
    expect(parseEntry("Item Ax2")).toEqual({ name: "Item Ax2", threshold: null, quantity: null });
    expect(parseEntry("3")).toEqual({ name: "3", threshold: null, quantity: null });
    expect(parseEntry("3 max 5")).toEqual({ name: "3", threshold: { cents: 500, unit: null }, quantity: null });
    expect(parseEntry("x3 max 5")).toEqual({ name: "x3", threshold: { cents: 500, unit: null }, quantity: null });
  });

  test("thresholdFor", () => {
    const parsed = { cents: 1200, unit: "kg" as const };
    expect(thresholdFor({ unit: "kg", note: "" }, parsed)).toEqual({ threshold: 1200, note: "" });
    expect(thresholdFor({ unit: "piece", note: "" }, parsed)).toEqual({ threshold: null, note: "max 12 €/kg" });
    expect(thresholdFor({ unit: "piece", note: "x" }, { cents: 950, unit: "l" })).toEqual({ threshold: null, note: "x; max 9,50 €/l" });
    expect(thresholdFor({ unit: "l", note: "" }, { cents: 100, unit: null })).toEqual({ threshold: 100, note: "" });
  });
});

describe("availability projection", () => {
  const ev = (over: Record<string, unknown>) => ({ id: "a1", entityId: "i1|p1", at: 5, clientId: "phone-a", entity: "availability", field: "available", value: true, ...over }) as unknown as DomainEvent;

  test("the latest value decides whether a key is in the available set", () => {
    expect(project([ev({})]).available.has("i1|p1")).toBe(true);
    expect(project([ev({}), ev({ id: "a2", at: 6, value: false })]).available.has("i1|p1")).toBe(false);
  });

  test("events of an unknown entity are ignored without throwing", () => {
    const unknown = ev({ id: "u1", entity: "shelf", field: "colour", value: "red" });
    const state = project([unknown, ev({})]);
    expect([...state.available]).toEqual(["i1|p1"]);
    expect(state.items.size).toBe(0);
    expect(DomainState.empty.with([unknown])).toBe(DomainState.empty);
  });
});

describe("setAvailable", () => {
  const base = () => seed({ type: "add", text: "Latte" }, { type: "addPlace", name: "Mercato" });

  test("emits one availability event keyed by item and place (plus the preferred place of an unlinked item)", () => {
    const state = base();
    const i = itemId(state, "Latte");
    const p = placeId(state, "Mercato");
    const { state: next, events } = run(state, { type: "setAvailable", itemId: i, placeId: p, available: true });
    expect(events).toHaveLength(2);
    expect(events[0]).toMatchObject({ entity: "availability", entityId: priceKey(i, p), field: "available", value: true });
    expect(events[1]).toMatchObject({ entity: "item", entityId: i, field: "placeId", value: p });
    expect(next.available.has(priceKey(i, p))).toBe(true);
  });

  test("emits nothing when the value is unchanged", () => {
    const state = base();
    const i = itemId(state, "Latte");
    const p = placeId(state, "Mercato");
    expect(run(state, { type: "setAvailable", itemId: i, placeId: p, available: false }).events).toEqual([]);
    const marked = run(state, { type: "setAvailable", itemId: i, placeId: p, available: true }).state;
    expect(run(marked, { type: "setAvailable", itemId: i, placeId: p, available: true }).events).toEqual([]);
    const { state: cleared, events } = run(marked, { type: "setAvailable", itemId: i, placeId: p, available: false });
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ value: false, prev: true });
    expect(cleared.available.has(priceKey(i, p))).toBe(false);
  });

  test("rejects an unknown item or place", () => {
    const state = base();
    const i = itemId(state, "Latte");
    const p = placeId(state, "Mercato");
    expect(() => plan(state, { type: "setAvailable", itemId: "nope", placeId: p, available: true }, ctxAt(9))).toThrow(DomainError);
    expect(() => plan(state, { type: "setAvailable", itemId: i, placeId: "nope", available: true }, ctxAt(9))).toThrow(DomainError);
  });
});

describe("preferred place", () => {
  const price = (itemId: string, placeId: string, amountCents: number) =>
    ({ type: "setPrice", itemId, placeId, amountCents, quantity: 1, quantityUnit: "l", observedOn: "2026-01-01" }) as const;
  const base = () =>
    seed(...["Store A", "Store B", "Store C", "Store D"].map((name) => ({ type: "addPlace", name }) as const), { type: "add", text: "Olio max 9 €/l" });
  const ids = (state: DomainState) =>
    [itemId(state, "Olio"), ...["Store A", "Store B", "Store C", "Store D"].map((n) => placeId(state, n))] as [string, string, string, string, string];

  test("the first priced place becomes the preferred one, later prices leave it", () => {
    let state = base();
    const [item, a, b] = ids(state);
    const first = run(state, price(item, a, 890));
    expect(first.events.map((e) => e.field)).toEqual(["price", "placeId"]);
    state = run(first.state, price(item, b, 795)).state;
    expect(state.items.get(item)!.placeId).toBe(a);
  });

  test("the first available place becomes the preferred one", () => {
    let state = base();
    const [item, , , c] = ids(state);
    state = run(state, { type: "setAvailable", itemId: item, placeId: c, available: true }).state;
    expect(state.items.get(item)!.placeId).toBe(c);
  });

  test("the preferred place cannot be cleared while the item is tied to places", () => {
    let state = base();
    const [item, a] = ids(state);
    expect(run(state, { type: "editItem", itemId: item, fields: { placeId: a } }).state.items.get(item)!.placeId).toBe(a);
    const preferredOnly = run(state, { type: "editItem", itemId: item, fields: { placeId: a } }).state;
    expect(run(preferredOnly, { type: "editItem", itemId: item, fields: { placeId: null } }).state.items.get(item)!.placeId).toBeNull();
    state = run(state, price(item, a, 890)).state;
    expect(() => plan(state, { type: "editItem", itemId: item, fields: { placeId: null } }, ctxAt(9))).toThrow(DomainError);
    // An unchanged null on legacy data (prices, no preferred place) is not a change and stays accepted.
    const fresh = base();
    const [freshItem, freshA] = ids(fresh);
    const legacy = applyEvents(fresh, plan(fresh, price(freshItem, freshA, 890), ctxAt(5)).filter((e) => e.field !== "placeId"));
    expect(plan(legacy, { type: "editItem", itemId: freshItem, fields: { placeId: null, note: "x" } }, ctxAt(9)).map((e) => e.field)).toEqual(["note"]);
  });

  test("unlinking the preferred place hands over to the cheapest, then to the first available, then to none", () => {
    let state = base();
    const [item, a, b, c, d] = ids(state);
    state = run(state, price(item, a, 890)).state;
    state = run(state, price(item, b, 795)).state;
    state = run(state, price(item, c, 840)).state;
    state = run(state, { type: "setAvailable", itemId: item, placeId: d, available: true }).state;
    state = run(state, { type: "unlinkPlace", itemId: item, placeId: a }).state;
    expect(state.items.get(item)!.placeId).toBe(b);
    expect(linkedPlaces(state, item).map((p) => p.id)).toEqual([b, c, d]);
    state = run(state, { type: "unlinkPlace", itemId: item, placeId: b }).state;
    state = run(state, { type: "unlinkPlace", itemId: item, placeId: c }).state;
    expect(state.items.get(item)!.placeId).toBe(d);
    state = run(state, { type: "unlinkPlace", itemId: item, placeId: d }).state;
    expect(state.items.get(item)!.placeId).toBeNull();
    expect(linkedPlaces(state, item)).toEqual([]);
  });

  test("unlinking another place leaves the preferred one", () => {
    let state = base();
    const [item, a, b] = ids(state);
    state = run(state, price(item, a, 890)).state;
    state = run(state, price(item, b, 795)).state;
    const { state: next, events } = run(state, { type: "unlinkPlace", itemId: item, placeId: b });
    expect(events.map((e) => e.field)).toEqual(["price"]);
    expect(next.items.get(item)!.placeId).toBe(a);
  });

  test("one undo of an unlink restores price, availability and preferred place", () => {
    let state = base();
    const [item, a, b] = ids(state);
    state = run(state, price(item, a, 890)).state;
    state = run(state, { type: "setAvailable", itemId: item, placeId: a, available: true }).state;
    state = run(state, price(item, b, 795)).state;
    const unlinked = run(state, { type: "unlinkPlace", itemId: item, placeId: a }, 2000);
    const restored = run(unlinked.state, { type: "undo", events: unlinked.events }, 3000).state;
    expect(restored.items.get(item)!.placeId).toBe(a);
    expect(restored.prices.get(priceKey(item, a))).toMatchObject({ cents: 890 });
    expect(restored.available.has(priceKey(item, a))).toBe(true);
  });

  test("one undo of a first price removes both the price and the preferred place", () => {
    const state = base();
    const [item, a] = ids(state);
    const priced = run(state, price(item, a, 890), 2000);
    const undone = run(priced.state, { type: "undo", events: priced.events }, 3000).state;
    expect(undone.items.get(item)!.placeId).toBeNull();
    expect(undone.prices.has(priceKey(item, a))).toBe(false);
  });
});

describe("shared cart", () => {
  const HOUR = 3_600_000;
  const T0 = 1_000_000_000;

  /** Two places, items needed; every step goes through `plan` and is kept in the log. */
  function setup(names: string[]) {
    let state = DomainState.empty;
    const log: DomainEvent[] = [];
    const step = (intent: Intent, now: number, client = "phone-a") => {
      const r = run(state, intent, now, client);
      state = r.state;
      log.push(...r.events);
      return r.events;
    };
    step({ type: "addPlace", name: "Store A" }, 1);
    step({ type: "addPlace", name: "Store B" }, 2);
    names.forEach((name, k) => step({ type: "add", text: name }, 3 + k));
    const a = placeId(state, "Store A");
    const b = placeId(state, "Store B");
    const id = (name: string) => itemId(state, name);
    const cart = (place: string, now: number) => cartView(state, log, place, now).map((r) => r.item.name);
    const check = (name: string, place: string, now: number, client = "phone-a") =>
      step({ type: "checkAt", itemId: id(name), placeId: place, index: cartView(state, log, place, now).length }, now, client);
    return { step, check, cart, id, a, b, get state() { return state; }, log };
  }

  test("checkAt writes checkPlace with the state and the route weight, also when it is unchanged", () => {
    const s = setup(["Pane"]);
    const first = s.check("Pane", s.a, T0);
    expect(first.map((e) => `${e.entity}.${e.field}`).sort()).toEqual(["item.boughtAt", "item.checkPlace", "item.state", "route.weight"]);
    expect(first.find((e) => e.field === "checkPlace")).toMatchObject({ value: s.a });
    expect(first.find((e) => e.field === "checkPlace")!.prev).toBeUndefined();
    s.step({ type: "setState", itemId: s.id("Pane"), state: "needed" }, T0 + 1);
    const again = s.check("Pane", s.a, T0 + 2);
    expect(again.find((e) => e.field === "checkPlace")).toMatchObject({ value: s.a, prev: s.a });
  });

  test("editItem refuses to write checkPlace", () => {
    const s = setup(["Pane"]);
    expect(() => s.step({ type: "editItem", itemId: s.id("Pane"), fields: { checkPlace: s.a } }, T0)).toThrow(DomainError);
  });

  test("the cart holds this visit's checks at the place, newest first, and its size is the next route index", () => {
    const s = setup(["Arance", "Burro", "Cipolle"]);
    s.check("Burro", s.a, T0);
    s.check("Arance", s.a, T0 + 10 * 60_000);
    const third = s.check("Cipolle", s.a, T0 + 20 * 60_000);
    expect(third.find((e) => e.entity === "route")).toMatchObject({ value: 2 });
    expect(s.cart(s.a, T0 + 30 * 60_000)).toEqual(["Cipolle", "Arance", "Burro"]);
    expect(s.cart(s.b, T0 + 30 * 60_000)).toEqual([]);
  });

  test("a visit ends after a gap over two hours between checks, or two hours after its last check", () => {
    const s = setup(["Arance", "Burro", "Cipolle"]);
    s.check("Arance", s.a, T0);
    s.check("Burro", s.a, T0 + VISIT_GAP_MS);
    expect(s.cart(s.a, T0 + VISIT_GAP_MS)).toEqual(["Burro", "Arance"]);
    s.check("Cipolle", s.a, T0 + 2 * VISIT_GAP_MS + 1);
    expect(s.cart(s.a, T0 + 2 * VISIT_GAP_MS + 1)).toEqual(["Cipolle"]);
    expect(s.cart(s.a, T0 + 3 * VISIT_GAP_MS + 1)).toEqual(["Cipolle"]);
    expect(s.cart(s.a, T0 + 3 * VISIT_GAP_MS + 2)).toEqual([]);
  });

  test("everyone at the place sees the same cart, checks by other devices included", () => {
    const s = setup(["Arance", "Burro"]);
    s.check("Arance", s.a, T0, "phone-a");
    const second = s.check("Burro", s.a, T0 + 60_000, "phone-b");
    expect(second.find((e) => e.entity === "route")).toMatchObject({ value: 1 });
    expect(s.cart(s.a, T0 + 2 * 60_000)).toEqual(["Burro", "Arance"]);
    // Same answer whatever order the log arrived in.
    expect(cartView(s.state, [...s.log].reverse(), s.a, T0 + 2 * 60_000).map((r) => r.item.name)).toEqual(["Burro", "Arance"]);
  });

  test("an item leaves the cart when it is needed again or checked again without a place", () => {
    const s = setup(["Arance", "Burro"]);
    s.check("Arance", s.a, T0);
    s.check("Burro", s.a, T0 + 1);
    s.step({ type: "setState", itemId: s.id("Arance"), state: "needed" }, T0 + 2);
    expect(s.cart(s.a, T0 + 3)).toEqual(["Burro"]);
    s.step({ type: "check", itemId: s.id("Arance") }, T0 + 4);
    expect(s.cart(s.a, T0 + 5)).toEqual(["Burro"]);
    s.step({ type: "setState", itemId: s.id("Arance"), state: "needed" }, T0 + 5);
    s.check("Arance", s.b, T0 + 6);
    expect(s.cart(s.a, T0 + 7)).toEqual(["Burro"]);
    expect(s.cart(s.b, T0 + 7)).toEqual(["Arance"]);
  });

  test("putting back undoes the check: state, quantity, route weight and checkPlace", () => {
    const s = setup(["Arance", "Burro"]);
    s.step({ type: "editItem", itemId: s.id("Arance"), fields: { quantity: "2" } }, T0 - 2);
    // An earlier visit at B leaves a weight there; a first check at A then has no weight or place before it.
    s.check("Arance", s.b, T0 - HOUR * 24);
    s.step({ type: "setState", itemId: s.id("Arance"), state: "needed" }, T0 - 1);
    s.step({ type: "editItem", itemId: s.id("Arance"), fields: { quantity: "2" } }, T0);
    s.check("Burro", s.a, T0 + 1);
    s.check("Arance", s.a, T0 + 2);
    const row = cartView(s.state, s.log, s.a, T0 + 3).find((r) => r.item.name === "Arance")!;
    expect(row.checkedAt).toBe(T0 + 2);
    expect(row.events.map((e) => `${e.entity}.${e.field}`).sort()).toEqual(["item.boughtAt", "item.checkPlace", "item.quantity", "item.state", "route.weight"]);
    s.step({ type: "undo", events: row.events }, T0 + 4, "phone-b");
    expect(s.state.items.get(s.id("Arance"))).toMatchObject({ state: "needed", quantity: "2", checkPlace: s.b });
    expect(s.state.routes.has(routeKey(s.id("Arance"), s.a))).toBe(false);
    expect(s.state.routes.has(routeKey(s.id("Arance"), s.b))).toBe(true);
    expect(s.cart(s.a, T0 + 5)).toEqual(["Burro"]);
    // A first-ever check put back leaves no check place.
    const burro = cartView(s.state, s.log, s.a, T0 + 5)[0]!;
    s.step({ type: "undo", events: burro.events }, T0 + 6);
    expect(s.state.items.get(s.id("Burro"))).toMatchObject({ state: "needed", checkPlace: null });
    expect(s.cart(s.a, T0 + 7)).toEqual([]);
  });

  test("putting back the middle check of a visit does not split it", () => {
    const s = setup(["Arance", "Burro", "Cipolle"]);
    s.check("Arance", s.a, T0);
    s.check("Burro", s.a, T0 + 1.9 * HOUR);
    s.check("Cipolle", s.a, T0 + 3.8 * HOUR);
    const burro = cartView(s.state, s.log, s.a, T0 + 3.8 * HOUR).find((r) => r.item.name === "Burro")!;
    s.step({ type: "undo", events: burro.events }, T0 + 3.8 * HOUR + 1);
    expect(s.cart(s.a, T0 + 3.8 * HOUR + 2)).toEqual(["Cipolle", "Arance"]);
    const next = s.check("Burro", s.a, T0 + 3.8 * HOUR + 3);
    expect(next.find((e) => e.entity === "route")).toMatchObject({ value: 2 });
  });

  test("known limitation: undoing a re-add of an item in the cart leaves it out of the cart", () => {
    const s = setup(["Arance", "Burro"]);
    s.check("Arance", s.a, T0);
    s.check("Burro", s.a, T0 + 1);
    const readd = s.step({ type: "add", text: "Arance" }, T0 + 2);
    expect(s.cart(s.a, T0 + 3)).toEqual(["Burro"]);
    s.step({ type: "undo", events: readd }, T0 + 4);
    // Checked again, but by the undo, not by a Store mode check: the cart no longer finds it.
    expect(s.state.items.get(s.id("Arance"))?.state).toBe("catalog");
    expect(s.cart(s.a, T0 + 5)).toEqual(["Burro"]);
  });

  test("a watchlist item goes into the cart, stays watched, and put back it is as it was, also after an earlier purchase here", () => {
    const s = setup(["Arance", "Olio"]);
    const olio = s.id("Olio");
    s.step({ type: "setState", itemId: olio, state: "watchlist" }, T0 - 30 * HOUR);
    s.step({ type: "editItem", itemId: olio, fields: { quantity: "2" } }, T0 - 30 * HOUR + 1);
    s.step({ type: "moveHome", itemId: s.id("Arance"), to: 0 }, T0 - 30 * HOUR + 2);
    // First ever check: nothing before it.
    s.check("Olio", s.a, T0 - 24 * HOUR);
    expect(s.cart(s.a, T0 - 24 * HOUR + 1)).toEqual(["Olio"]);
    expect(s.cart(s.b, T0 - 24 * HOUR + 1)).toEqual([]);
    const before = s.state.items.get(olio)!;
    const weight = s.state.routes.get(routeKey(olio, s.a));
    expect(before).toMatchObject({ state: "watchlist", quantity: "2", boughtAt: T0 - 24 * HOUR, checkPlace: s.a, placeId: null });
    expect(weight).toBe(0);

    s.check("Arance", s.a, T0);
    const events = s.check("Olio", s.a, T0 + 1);
    expect(events.map((e) => `${e.entity}.${e.field}`).sort()).toEqual(["item.boughtAt", "item.checkPlace", "route.weight"]);
    expect(s.state.routes.get(routeKey(olio, s.a))).toBeCloseTo(0.3);
    expect(s.cart(s.a, T0 + 2)).toEqual(["Olio", "Arance"]);
    const row = cartView(s.state, s.log, s.a, T0 + 2)[0]!;
    expect(row.events).toEqual(events);
    // The undo writes back an older purchase and the same place: that is not a check.
    s.step({ type: "undo", events: row.events }, T0 + 3, "phone-b");
    expect(s.state.items.get(olio)).toEqual(before);
    expect(s.state.routes.get(routeKey(olio, s.a))).toBe(weight!);
    expect(s.cart(s.a, T0 + 4)).toEqual(["Arance"]);
    expect(s.cart(s.a, T0 + VISIT_GAP_MS + 2)).toEqual([]);
  });

  test("a first check of a watchlist item put back leaves no purchase, place or route weight", () => {
    const s = setup(["Olio"]);
    s.step({ type: "setState", itemId: s.id("Olio"), state: "watchlist" }, T0 - 1);
    s.step({ type: "undo", events: s.check("Olio", s.a, T0) }, T0 + 1);
    expect(s.state.items.get(s.id("Olio"))).toMatchObject({ state: "watchlist", boughtAt: null, checkPlace: null });
    expect(s.state.routes.size).toBe(0);
    expect(s.cart(s.a, T0 + 2)).toEqual([]);
  });

  test("a reminder of another place goes into the cart and is put back with its quantity, place and Home order", () => {
    const s = setup(["Cambiare pile", "Ritirare pacco"]);
    for (const name of ["Cambiare pile", "Ritirare pacco"]) s.step({ type: "setState", itemId: s.id(name), state: "reminder" }, T0 - 5);
    const pacco = s.id("Ritirare pacco");
    s.step({ type: "editItem", itemId: pacco, fields: { quantity: "1", placeId: s.b } }, T0 - 4);
    s.step({ type: "moveHome", itemId: pacco, to: 0 }, T0 - 3);
    const before = s.state.items.get(pacco)!;
    expect(before.homeOrder).not.toBeNull();
    s.check("Ritirare pacco", s.a, T0);
    expect(s.state.items.get(pacco)).toMatchObject({ state: "catalog", quantity: null, placeId: s.b, checkPlace: s.a });
    expect(s.cart(s.a, T0 + 1)).toEqual(["Ritirare pacco"]);
    s.step({ type: "undo", events: cartView(s.state, s.log, s.a, T0 + 1)[0]!.events }, T0 + 2);
    expect(s.state.items.get(pacco)).toEqual(before);
    expect(homeView(s.state, TODAY).reminders.map((r) => r.item.name)).toEqual(["Ritirare pacco", "Cambiare pile"]);
    expect(storeView(s.state, s.b, TODAY).reminders.map((r) => r.item.name)).toEqual(["Ritirare pacco"]);
    expect(s.state.routes.size).toBe(0);
    expect(s.cart(s.a, T0 + 3)).toEqual([]);
  });

  test("two devices share watchlist, reminder and needed checks, which teach one route used when the items are needed", () => {
    const s = setup(["Arance", "Olio", "Pile"]);
    s.step({ type: "setState", itemId: s.id("Olio"), state: "watchlist" }, T0 - 2);
    s.step({ type: "setState", itemId: s.id("Pile"), state: "reminder" }, T0 - 1);
    s.check("Pile", s.a, T0, "phone-a");
    s.check("Olio", s.a, T0 + 1, "phone-b");
    s.check("Arance", s.a, T0 + 2, "phone-a");
    expect(s.cart(s.a, T0 + 3)).toEqual(["Arance", "Olio", "Pile"]);
    expect(cartView(s.state, [...s.log].reverse(), s.a, T0 + 3).map((r) => r.item.name)).toEqual(["Arance", "Olio", "Pile"]);
    for (const name of ["Arance", "Olio", "Pile"]) s.step({ type: "setState", itemId: s.id(name), state: "needed" }, T0 + 4);
    expect(s.cart(s.a, T0 + 5)).toEqual([]);
    expect(storeView(s.state, s.a, TODAY).needed.map((r) => r.item.name)).toEqual(["Pile", "Olio", "Arance"]);
  });

  test("two devices checking the same watchlist item make one cart row, the later check", () => {
    const s = setup(["Olio"]);
    s.step({ type: "setState", itemId: s.id("Olio"), state: "watchlist" }, T0 - 1);
    const intent: Intent = { type: "checkAt", itemId: s.id("Olio"), placeId: s.a, index: 0 };
    const one = plan(s.state, intent, ctxAt(T0, "phone-a"));
    const two = plan(s.state, intent, ctxAt(T0 + 1, "phone-b"));
    const log = [...s.log, ...two, ...one];
    const rows = cartView(project(log), log, s.a, T0 + 2);
    expect(rows.map((r) => r.checkedAt)).toEqual([T0 + 1]);
    const back = plan(project(log), { type: "undo", events: rows[0]!.events }, ctxAt(T0 + 3));
    expect(cartView(project([...log, ...back]), [...log, ...back], s.a, T0 + 4)).toEqual([]);
  });

  test("a plain check of a watchlist item or a reminder (Home, or an older phone) stays valid and out of the cart", () => {
    const s = setup(["Olio", "Pile"]);
    s.step({ type: "setState", itemId: s.id("Olio"), state: "watchlist" }, T0 - 2);
    s.step({ type: "setState", itemId: s.id("Pile"), state: "reminder" }, T0 - 1);
    for (const name of ["Olio", "Pile"]) s.step({ type: "check", itemId: s.id(name) }, T0);
    expect(s.cart(s.a, T0 + 1)).toEqual([]);
    expect(s.state.routes.size).toBe(0);
  });

  test("a check without checkPlace (an older phone) never shows in a cart", () => {
    const s = setup(["Arance"]);
    const events = plan(s.state, { type: "checkAt", itemId: s.id("Arance"), placeId: s.a, index: 0 }, ctxAt(T0));
    const old = events.filter((e) => e.field !== "checkPlace");
    expect(cartView(applyEvents(s.state, old), [...s.log, ...old], s.a, T0)).toEqual([]);
  });
});

describe("deleteItem", () => {
  const base = seed({ type: "add", text: "Aceto" }, { type: "addPlace", name: "Store A" });
  const id = itemId(base, "Aceto");
  const price: Intent = { type: "setPrice", itemId: id, placeId: placeId(base, "Store A"), amountCents: 250, quantity: 1, quantityUnit: "piece", observedOn: "2026-12-24" };
  const priced = run(base, price, 100).state;

  test("hides the item from every view and the search, with one valid event", () => {
    const { state, events } = run(priced, { type: "deleteItem", itemId: id }, 200);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ entity: "item", entityId: id, field: "deleted", value: true });
    expect("event" in validateEvent(events[0])).toBe(true);
    expect(validateEvent({ ...events[0], value: "yes" })).toHaveProperty("error");
    expect(state.items.has(id)).toBe(false);
    expect(homeView(state, TODAY).needed).toEqual([]);
    expect(search(state, "aceto")).toEqual([]);
    expect(() => plan(state, { type: "check", itemId: id }, ctxAt(300))).toThrow(DomainError);
  });

  test("leaves the cart", () => {
    const store = placeId(priced, "Store A");
    const check = run(priced, { type: "checkAt", itemId: id, placeId: store, index: 0 }, 200);
    expect(cartView(check.state, check.events, store, 300)).toHaveLength(1);
    const gone = run(check.state, { type: "deleteItem", itemId: id }, 250);
    expect(cartView(gone.state, [...check.events, ...gone.events], store, 300)).toEqual([]);
  });

  test("undo brings it back as it was, also after a second delete", () => {
    let state = priced;
    for (const at of [200, 400]) {
      const gone = run(state, { type: "deleteItem", itemId: id }, at);
      state = run(gone.state, { type: "undo", events: gone.events }, at + 100).state;
      expect(homeView(state, TODAY)).toEqual(homeView(priced, TODAY));
    }
  });

  test("a later change from another phone does not revive it, and the same name starts a new item", () => {
    const gone = run(priced, { type: "deleteItem", itemId: id }, 200).state;
    const late = plan(priced, { type: "editItem", itemId: id, fields: { note: "rosso" } }, ctxAt(300, "phone-b"));
    expect(applyEvents(gone, late).items.has(id)).toBe(false);
    const again = run(gone, { type: "add", text: "Aceto" }, 400).state;
    expect(itemId(again, "Aceto")).not.toBe(id);
    expect(homeView(again, TODAY).needed[0]?.price).toBeNull();
  });
});

describe("deletePlace", () => {
  let base = seed(
    { type: "add", text: "Aceto" },
    { type: "add", text: "Burro" },
    { type: "add", text: "Colla" },
    { type: "addPlace", name: "Store A", position: { lat: 44.2, lon: 11.1 } },
    { type: "addPlace", name: "Store B" },
  );
  const [a, b] = [placeId(base, "Store A"), placeId(base, "Store B")];
  const [aceto, burro, colla] = [itemId(base, "Aceto"), itemId(base, "Burro"), itemId(base, "Colla")];
  const price = (item: string, place: string, amountCents: number): Intent => ({
    type: "setPrice", itemId: item, placeId: place, amountCents, quantity: 1, quantityUnit: "piece", observedOn: "2026-12-24",
  });
  // Aceto prefers A and is also sold at B; Burro is only at A; Colla is a reminder of A, also linked to B.
  for (const intent of [
    price(aceto, a, 200),
    price(aceto, b, 300),
    price(burro, a, 150),
    { type: "setState", itemId: colla, state: "reminder" },
    { type: "setAvailable", itemId: colla, placeId: a, available: true },
    { type: "setAvailable", itemId: colla, placeId: b, available: true },
  ] as Intent[]) base = run(base, intent, 100).state;

  test("the place and its links go, the items stay and move to their next place", () => {
    const { state, events } = run(base, { type: "deletePlace", placeId: a }, 200);
    for (const e of events) expect("event" in validateEvent(e)).toBe(true);
    expect([...state.places.keys()]).toEqual([b]);
    expect(nearestPlace(state, { lat: 44.2, lon: 11.1 })).toBeNull();
    expect(state.items.get(aceto)!.placeId).toBe(b);
    expect(bestPrice(state, aceto)!.price.cents).toBe(300);
    expect(state.items.get(burro)!.placeId).toBeNull();
    expect(linkedPlaces(state, burro)).toEqual([]);
    const store = storeView(state, b, TODAY);
    expect(store.needed.map((r) => r.item.name)).toEqual(["Aceto", "Burro"]);
    expect(store.reminders.map((r) => r.item.name)).toEqual(["Colla"]);
    expect(() => plan(state, { type: "editPlace", placeId: a, fields: { name: "Store C" } }, ctxAt(300))).toThrow(DomainError);
  });

  test("undo brings back the place with its prices, links and preferred items", () => {
    const gone = run(base, { type: "deletePlace", placeId: a }, 200);
    const back = run(gone.state, { type: "undo", events: gone.events }, 300).state;
    expect(back.places).toEqual(base.places);
    expect(back.items).toEqual(base.items);
    expect(homeView(back, TODAY)).toEqual(homeView(base, TODAY));
  });

  test("a star given to it meanwhile on another phone does not leave the item tied to it", () => {
    const gone = run(base, { type: "deletePlace", placeId: a }, 200).state;
    const late = plan(base, { type: "editItem", itemId: aceto, fields: { placeId: b } }, ctxAt(250, "phone-b"));
    const again = applyEvents(gone, [...late, ...plan(applyEvents(base, late), { type: "editItem", itemId: aceto, fields: { placeId: a } }, ctxAt(260, "phone-b"))]);
    expect(again.items.get(aceto)!.placeId).toBeNull();
    expect(suggestedPlace(again, aceto)!.id).toBe(b);
  });
});
