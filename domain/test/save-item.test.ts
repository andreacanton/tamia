import { beforeEach, describe, expect, test } from "bun:test";
import {
  DomainError,
  DomainState,
  MAX_CENTS,
  applyEvents,
  plan,
  priceKey,
  project,
  validateEvent,
  type DomainEvent,
  type Intent,
  type Item,
  type PlaceChange,
  type SheetFields,
} from "../src/index.ts";

let n = 0;
const ctx = (now: number, clientId = "phone-a") => ({ now, clientId, newId: () => `id-${String(++n).padStart(5, "0")}`, today: "2026-03-10" });

let state: DomainState;
let item: Item;
const places: Record<string, string> = {};
const A = () => places["Bottega A"]!;
const B = () => places["Bottega B"]!;
const C = () => places["Bottega C"]!;

function run(intent: Intent, now: number, clientId?: string): DomainEvent[] {
  const events = plan(state, intent, ctx(now, clientId));
  state = applyEvents(state, events);
  return events;
}
const price = (amountCents: number, quantityUnit: "kg" | "l" | "piece" = "kg") => ({ amountCents, quantity: 1, quantityUnit, observedOn: "2026-03-01" });
const fieldsOf = ({ name, quantity, unit, state: s, threshold, note, dueOn, repeat, noticeDays, track, expiresOn, expiryNoticeDays, stock, stockMin }: Item): SheetFields =>
  ({ name, quantity, unit, state: s, threshold, note, dueOn, repeat, noticeDays, track, expiresOn, expiryNoticeDays, stock, stockMin });
const save = (changes: Partial<SheetFields>, more: { places?: PlaceChange[]; preferredPlaceId?: string } = {}, opened = item) =>
  ({ type: "saveItem", itemId: item.id, opened: fieldsOf(opened), fields: { ...fieldsOf(opened), ...changes }, places: [], ...more }) as const;
const now = () => state.items.get(item.id)!;
const view = () => ({ item: now(), prices: [...state.prices], available: [...state.available].sort() });
const keys = (events: DomainEvent[]) => events.map((e) => (e.entity === "item" ? e.field : `${e.entity}:${e.entityId.split("|")[1]}`)).sort();

/** Farina, needed, 2 packs, priced per kg at A (preferred) and B. */
beforeEach(() => {
  state = DomainState.empty;
  run({ type: "add", text: "Farina 2" }, 1);
  item = [...state.items.values()][0]!;
  for (const [i, name] of ["Bottega A", "Bottega B", "Bottega C"].entries()) places[name] = run({ type: "addPlace", name }, 2 + i)[0]!.entityId;
  run({ type: "editItem", itemId: item.id, fields: { unit: "kg" } }, 10);
  run({ type: "setPrice", itemId: item.id, placeId: A(), ...price(200) }, 11);
  run({ type: "setPrice", itemId: item.id, placeId: B(), ...price(300) }, 12);
  item = now();
});

describe("saveItem", () => {
  test("one batch with one event per changed field, and undo restores all of it", () => {
    const before = view();
    const events = run(
      save(
        { name: " Farina  integrale ", note: "Sacco", threshold: 250, state: "watchlist", quantity: "x3" },
        { places: [{ placeId: C(), prices: [price(150)] }, { placeId: A(), unlink: true }], preferredPlaceId: B() },
      ),
      100,
    );
    expect(keys(events)).toEqual(["name", "note", "placeId", `price:${A()}`, `price:${C()}`, "quantity", "state", "threshold"].sort());
    expect(new Set(events.map((e) => `${e.at} ${e.clientId}`))).toEqual(new Set(["100 phone-a"]));
    expect(new Set(events.map((e) => e.id)).size).toBe(events.length);
    for (const e of events) expect(validateEvent(e)).toHaveProperty("event");
    expect(now()).toMatchObject({ name: "Farina integrale", note: "Sacco", threshold: 250, state: "watchlist", quantity: "3", placeId: B() });

    run({ type: "undo", events }, 101);
    expect(view()).toEqual(before);
  });

  test("no change writes nothing, also with a legacy quantity or an x2 typed over 2", () => {
    expect(run(save({}), 100)).toEqual([]);
    expect(run(save({ quantity: "x2" }), 100)).toEqual([]);
    // Unlinked and linked again with the same price: only the star has moved.
    expect(keys(plan(state, save({}, { places: [{ placeId: A(), unlink: true, prices: [price(200)] }] }), ctx(100)))).toEqual(["placeId"]);
    state = applyEvents(state, [{ id: "legacy", entity: "item", entityId: item.id, field: "quantity", value: "x2", at: 50, clientId: "old" }]);
    expect(run(save({}, {}, now()), 100)).toEqual([]);
  });

  test("a change made meanwhile on another phone to an untouched field survives", () => {
    run({ type: "editItem", itemId: item.id, fields: { note: "Dal mulino", quantity: "5" } }, 50, "phone-b");
    run({ type: "setPrice", itemId: item.id, placeId: B(), ...price(280) }, 51, "phone-b");
    const events = run(save({ name: "Farina 00" }), 100);
    expect(keys(events)).toEqual(["name"]);
    expect(now()).toMatchObject({ name: "Farina 00", note: "Dal mulino", quantity: "5" });
    expect(state.prices.get(priceKey(item.id, B()))!.cents).toBe(280);
  });

  test("all or nothing: one invalid part refuses the whole save", () => {
    for (const bad of [
      save({ name: " ", note: "Sacco" }),
      save({ note: "Sacco", threshold: MAX_CENTS + 1 }),
      save({ note: "Sacco" }, { places: [{ placeId: C(), prices: [price(100, "l")] }] }),
      save({ note: "Sacco" }, { places: [{ placeId: "nowhere", available: true }] }),
      save({ note: "Sacco" }, { preferredPlaceId: "nowhere" }),
    ])
      expect(() => plan(state, bad, ctx(100))).toThrow(DomainError);
  });

  test("moving to the catalog clears the quantity, entering a Home section clears the Home order", () => {
    run({ type: "editItem", itemId: item.id, fields: { homeOrder: 4 } }, 20);
    run(save({ state: "catalog", quantity: "9" }), 100);
    expect(now()).toMatchObject({ state: "catalog", quantity: null, homeOrder: 4 });
    run(save({ state: "reminder", quantity: "2" }, {}, now()), 101);
    expect(now()).toMatchObject({ state: "reminder", quantity: "2", homeOrder: null });
  });

  test("a new unit clears the old prices and keeps the ones entered in it", () => {
    const events = run(save({ unit: "piece" }, { places: [{ placeId: B(), prices: [price(90, "piece")] }] }), 100);
    expect(keys(events)).toEqual([`price:${A()}`, `price:${B()}`, "unit"].sort());
    expect(state.prices.get(priceKey(item.id, A()))).toBeUndefined();
    expect(state.prices.get(priceKey(item.id, B()))!.cents).toBe(90);
    expect(events.find((e) => e.entityId.endsWith(B()))!.prev).toMatchObject({ cents: 300 });
  });

  test("unlinking the preferred place hands over to the fallback, else the first place linked after it", () => {
    run(save({}, { places: [{ placeId: A(), unlink: true }] }), 100);
    expect(now().placeId).toBe(B());
    run(save({}, { places: [{ placeId: B(), unlink: true }, { placeId: C(), available: true }] }), 101);
    expect(now().placeId).toBe(C());
    expect(state.prices.size).toBe(0);
    run(save({}, { places: [{ placeId: C(), unlink: true }] }), 102);
    expect(now().placeId).toBeNull();
  });
});

test("old price events with offer are read without it, and undo does not write it back", () => {
  const key = priceKey(item.id, A());
  const old = { id: "old", entity: "price", entityId: key, field: "price", value: { cents: 500, observedOn: "2026-02-01", offer: true }, at: 60, clientId: "old" } as DomainEvent;
  expect(project([old]).prices.get(key)).toEqual({ cents: 500, observedOn: "2026-02-01" });
  state = applyEvents(state, [old]);
  const [changed] = run({ type: "setPrice", itemId: item.id, placeId: A(), ...price(400) }, 100);
  expect(changed!.value).toEqual({ cents: 400, observedOn: "2026-03-01" });
  const undone = plan(state, { type: "undo", events: [{ ...changed!, prev: old.value } as DomainEvent] }, ctx(101));
  expect(undone[0]!.value).toEqual({ cents: 500, observedOn: "2026-02-01" });
});
