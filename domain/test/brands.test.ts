import { beforeEach, describe, expect, test } from "bun:test";
import {
  DomainError,
  DomainState,
  MAX_BRAND,
  applyEvents,
  brandsOf,
  homeView,
  linkedPlaces,
  plan,
  priceKey,
  pricesAt,
  project,
  search,
  storeView,
  validateEvent,
  type DomainEvent,
  type Intent,
} from "../src/index.ts";

let n = 0;
let clock = 0;
let state: DomainState;
let log: DomainEvent[];
let item: string;
let a: string;
let b: string;

const planAt = (from: DomainState, intent: Intent, clientId = "phone-a") =>
  plan(from, intent, { now: ++clock, clientId, newId: () => `id-${++n}`, today: "2026-03-10" });
function run(intent: Intent): DomainEvent[] {
  const events = planAt(state, intent);
  state = applyEvents(state, events);
  log.push(...events);
  return events;
}
const priceIntent = (placeId: string, amountCents: number, brand?: string): Intent =>
  ({ type: "setPrice", itemId: item, placeId, amountCents, quantity: 1, quantityUnit: "piece", observedOn: "2026-03-01", brand });
const at = (placeId: string) => pricesAt(state, item, placeId).map((p) => [p.brand, p.cents]);

beforeEach(() => {
  state = DomainState.empty;
  log = [];
  item = run({ type: "add", text: "Biscotti" })[0]!.entityId;
  a = run({ type: "addPlace", name: "Store A" })[0]!.entityId;
  b = run({ type: "addPlace", name: "Store B" })[0]!.entityId;
});

describe("prices by brand", () => {
  test("one item has a price per brand at the same place, and the lowest one stands for the place", () => {
    run(priceIntent(a, 300, "Marca Uno"));
    run(priceIntent(a, 200, " Marca  Due "));
    run(priceIntent(a, 250));
    expect(at(a)).toEqual([["Marca Due", 200], [undefined, 250], ["Marca Uno", 300]]);
    expect(homeView(state, "2026-03-10").needed).toMatchObject([{ price: { cents: 200, brand: "Marca Due" } }]);
    expect(storeView(state, a, "2026-03-10").needed[0]!.prices).toHaveLength(3);
    for (const e of log) expect(validateEvent(e)).toHaveProperty("event");
    expect(project([...log].reverse()).brandPrices).toEqual(state.brandPrices);
  });

  test("the same brand written differently is one price, also from two phones offline", () => {
    run(priceIntent(a, 300, "Caffè Uno"));
    run(priceIntent(a, 280, "caffe uno"));
    expect(at(a)).toEqual([["caffe uno", 280]]);
    const one = planAt(state, priceIntent(b, 100, "Marca Tre"));
    const two = planAt(state, priceIntent(b, 110, "marca tre"), "phone-b");
    state = applyEvents(state, [...two, ...one]);
    expect(at(b)).toEqual([["marca tre", 110]]);
  });

  test("one brand is cleared alone; unlinking and a new unit clear them all, and undo brings them back", () => {
    run(priceIntent(a, 300, "Marca Uno"));
    run(priceIntent(a, 200, "Marca Due"));
    run(priceIntent(a, 250));
    run({ type: "clearPrice", itemId: item, placeId: a, brand: "" });
    const before = at(a);
    expect(before).toEqual([["Marca Due", 200], ["Marca Uno", 300]]);

    const unlinked = run({ type: "unlinkPlace", itemId: item, placeId: a });
    expect(linkedPlaces(state, item)).toEqual([]);
    run({ type: "undo", events: unlinked });
    expect(at(a)).toEqual(before);

    const { name, quantity, state: s, threshold, note, dueOn, repeat, noticeDays } = state.items.get(item)!;
    const opened = { name, quantity, unit: "piece" as const, state: s, threshold, note, dueOn, repeat, noticeDays };
    const saved = run({ type: "saveItem", itemId: item, opened, fields: { ...opened, unit: "kg" }, places: [] });
    expect(at(a)).toEqual([]);
    run({ type: "undo", events: saved });
    expect(at(a)).toEqual(before);
  });

  test("prices from before brands are the ones with no brand", () => {
    const old = { id: "old", entity: "price", entityId: `${item}|${a}`, field: "price", value: { cents: 120, observedOn: "2026-01-01" }, at: ++clock, clientId: "old" } as DomainEvent;
    state = applyEvents(state, [old]);
    run(priceIntent(a, 100));
    expect(at(a)).toEqual([[undefined, 100]]);
  });

  test("a brand whose name an older app dropped is still a brand", () => {
    const lost = { id: "lost", entity: "price", entityId: priceKey(item, a, "Marca Uno"), field: "price", value: { cents: 120, observedOn: "2026-01-01" }, at: ++clock, clientId: "old" } as DomainEvent;
    state = applyEvents(state, [lost]);
    expect(at(a)).toEqual([["marca uno", 120]]);
  });

  test("the search finds an item by its brands", () => {
    run(priceIntent(a, 300, "Marca Uno"));
    run(priceIntent(b, 200, "Altra"));
    expect(brandsOf(state, item)).toEqual(["Altra", "Marca Uno"]);
    expect(search(state, "altra").map((i) => i.id)).toEqual([item]);
  });

  test("a brand too long is refused, by the plan and by the server", () => {
    expect(() => planAt(state, priceIntent(a, 100, "x".repeat(MAX_BRAND + 1)))).toThrow(DomainError);
    const [event] = planAt(state, priceIntent(a, 100, "각".repeat(MAX_BRAND)));
    expect(validateEvent(event)).toHaveProperty("event");
    expect(validateEvent({ ...event, value: { cents: 1, observedOn: "2026-01-01", brand: "x".repeat(MAX_BRAND + 1) } })).toHaveProperty("error");
  });
});
