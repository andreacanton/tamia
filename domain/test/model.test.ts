import { expect, test } from "bun:test";
import { DomainState, ITEM_STATES, applyEvents, validateEvent, type ItemState } from "../src/index.ts";

const base = { id: "e1", entityId: "i1", at: 1_700_000_000_000, clientId: "phone-a" };

test("exports the four item states in order and accepts each in state events", () => {
  const states: ItemState[] = [...ITEM_STATES];
  expect(states).toEqual(["needed", "watchlist", "reminder", "catalog"]);
  for (const state of states) {
    expect("event" in validateEvent({ ...base, entity: "item", field: "state", value: state })).toBe(true);
  }
});

test("accepts a valid item field change and drops server-only fields", () => {
  const r = validateEvent({ ...base, entity: "item", field: "state", value: "needed", prev: "catalog", author: "x", seq: 9 });
  expect(r).toEqual({ event: { ...base, entity: "item", field: "state", value: "needed", prev: "catalog" } });
});

test("accepts a price and a cleared price", () => {
  const price = { cents: 189, observedOn: "2026-11-01" };
  expect("event" in validateEvent({ ...base, entityId: "i1|p1", entity: "price", field: "price", value: price })).toBe(true);
  expect("event" in validateEvent({ ...base, entityId: "i1|p1", entity: "price", field: "price", value: null })).toBe(true);
});

test("accepts a place without coordinates", () => {
  expect("event" in validateEvent({ ...base, entity: "place", field: "position", value: null })).toBe(true);
});

test.each([
  ["not an object", 42],
  ["unknown entity", { ...base, entity: "shelf", field: "name", value: "x" }],
  ["unknown field", { ...base, entity: "item", field: "colour", value: "red" }],
  ["field from another entity", { ...base, entity: "item", field: "radius", value: 100 }],
  ["invalid state", { ...base, entity: "item", field: "state", value: "deleted" }],
  ["empty name", { ...base, entity: "item", field: "name", value: "" }],
  ["fractional cents", { ...base, entity: "item", field: "threshold", value: 9.5 }],
  ["bad price day", { ...base, entity: "price", field: "price", value: { cents: 1, observedOn: "yesterday" } }],
  ["missing clientId", { id: "e1", entityId: "i1", at: 1, entity: "item", field: "note", value: "" }],
  ["invalid prev", { ...base, entity: "item", field: "state", value: "needed", prev: "gone" }],
  ["inherited field name", { ...base, entity: "item", field: "toString", value: "x" }],
])("refuses %s", (_label, input) => {
  expect("error" in validateEvent(input)).toBe(true);
});

test("accepts a boolean availability and refuses other values", () => {
  const ev = { ...base, entityId: "i1|p1", entity: "availability", field: "available" };
  expect("event" in validateEvent({ ...ev, value: true })).toBe(true);
  expect("event" in validateEvent({ ...ev, value: false })).toBe(true);
  expect("error" in validateEvent({ ...ev, value: "yes" })).toBe(true);
});

test("accepts a boolean place favorite and refuses other values", () => {
  const ev = { ...base, entity: "place", field: "favorite" };
  expect("event" in validateEvent({ ...ev, value: true })).toBe(true);
  expect("event" in validateEvent({ ...ev, value: false, prev: true })).toBe(true);
  expect("error" in validateEvent({ ...ev, value: "yes" })).toBe(true);
  expect("error" in validateEvent({ ...ev, value: 1 })).toBe(true);
  expect("error" in validateEvent({ ...ev, value: true, prev: "no" })).toBe(true);
});

test("accepts a null or finite reminder order and refuses other values", () => {
  const ev = { ...base, entity: "item", field: "reminderOrder" };
  expect("event" in validateEvent({ ...ev, value: null })).toBe(true);
  expect("event" in validateEvent({ ...ev, value: 1.5, prev: -2 })).toBe(true);
  expect("error" in validateEvent({ ...ev, value: "1" })).toBe(true);
  expect("error" in validateEvent({ ...ev, value: Number.NaN })).toBe(true);
});

test("accepts a null or finite Home order and refuses other values", () => {
  const ev = { ...base, entity: "item", field: "homeOrder" };
  expect("event" in validateEvent({ ...ev, value: null })).toBe(true);
  expect("event" in validateEvent({ ...ev, value: 1.5, prev: -2 })).toBe(true);
  expect("error" in validateEvent({ ...ev, value: "1" })).toBe(true);
  expect("error" in validateEvent({ ...ev, value: Number.POSITIVE_INFINITY })).toBe(true);
});

test("an item without a Home or reminder order projects them as null", () => {
  const named = { ...base, entity: "item", field: "name", value: "Pane di prova" } as const;
  const item = applyEvents(DomainState.empty, [named]).items.get("i1");
  expect(item?.homeOrder).toBeNull();
  expect(item?.reminderOrder).toBeNull();
});

test("accepts a place id or null as check place, and an item without one projects it as null", () => {
  const ev = { ...base, entity: "item", field: "checkPlace" };
  expect("event" in validateEvent({ ...ev, value: "p1" })).toBe(true);
  expect("event" in validateEvent({ ...ev, value: null, prev: "p1" })).toBe(true);
  expect("error" in validateEvent({ ...ev, value: "" })).toBe(true);
  expect("error" in validateEvent({ ...ev, value: 3 })).toBe(true);
  const named = { ...base, entity: "item", field: "name", value: "Pane di prova" } as const;
  expect(applyEvents(DomainState.empty, [named]).items.get("i1")?.checkPlace).toBeNull();
});

test("accepts a null or non-empty text quantity and refuses other values", () => {
  const ev = { ...base, entity: "item", field: "quantity" };
  expect("event" in validateEvent({ ...ev, value: null })).toBe(true);
  expect("event" in validateEvent({ ...ev, value: "3", prev: null })).toBe(true);
  expect("event" in validateEvent({ ...ev, value: "x".repeat(500) })).toBe(true);
  expect("error" in validateEvent({ ...ev, value: "" })).toBe(true);
  expect("error" in validateEvent({ ...ev, value: "x".repeat(501) })).toBe(true);
  expect("error" in validateEvent({ ...ev, value: 3 })).toBe(true);
  expect("error" in validateEvent({ ...ev, value: "2", prev: "" })).toBe(true);
});

test("an item without a quantity projects it as null", () => {
  const named = { ...base, entity: "item", field: "name", value: "Pane di prova" } as const;
  expect(applyEvents(DomainState.empty, [named]).items.get("i1")?.quantity).toBeNull();
});

test("concurrent quantity edits resolve to the latest write whatever the arrival order", () => {
  const named = { ...base, entity: "item", field: "name", value: "Pane di prova" } as const;
  const a = { ...base, id: "e2", at: base.at + 10, clientId: "phone-a", entity: "item", field: "quantity", value: "2", prev: null } as const;
  const b = { ...base, id: "e3", at: base.at + 20, clientId: "phone-b", entity: "item", field: "quantity", value: "5", prev: null } as const;
  expect(applyEvents(DomainState.empty, [named, a, b]).items.get("i1")?.quantity).toBe("5");
  expect(applyEvents(DomainState.empty, [named, b, a]).items.get("i1")?.quantity).toBe("5");
});

test("a price may still carry the legacy offer flag, as an optional boolean", () => {
  const price = (value: unknown) => validateEvent({ id: "e", entity: "price", entityId: "i|p", field: "price", value, at: 1, clientId: "c" });
  expect(price({ cents: 189, observedOn: "2026-11-01" })).toHaveProperty("event");
  expect(price({ cents: 189, observedOn: "2026-11-01", offer: true })).toHaveProperty("event");
  expect(price({ cents: 189, observedOn: "2026-11-01", offer: "yes" })).toHaveProperty("error");
});
