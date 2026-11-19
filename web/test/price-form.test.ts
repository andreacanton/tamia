import { describe, expect, test } from "bun:test";
import { homeView } from "@tamia/domain";
import { formatDay, formatUnitPrice, inputToQuantity, localDay } from "../src/format.ts";
import { previewPrice } from "../src/price-form.ts";
import { createMemoryServer, createStore, type Store } from "../src/store/index.ts";

function setup() {
  let n = 0;
  let t = 1_000;
  const store = createStore({ clientId: "a", transport: createMemoryServer().connect(), now: () => (t += 10), newId: () => `id-${++n}` });
  store.dispatch({ type: "add", text: "Farina" });
  const itemId = [...store.getState().domain.items.keys()][0]!;
  store.dispatch({ type: "editItem", itemId, fields: { unit: "kg" } });
  return { store, itemId };
}

const priceOf = (store: Store, itemId: string, placeId: string) => store.getState().domain.prices.get(`${itemId}|${placeId}`);
const addPlace = (store: Store, name: string) => {
  store.dispatch({ type: "addPlace", name, kind: "store", position: null });
  return [...store.getState().domain.places.values()].find((p) => p.name === name)!;
};

describe("price form", () => {
  test("1,89 € for 500 g previews 378 cents per kg", () => {
    expect(previewPrice({ amount: "1,89", quantity: "500", quantityUnit: "g", itemUnit: "kg" })).toEqual({ kind: "ok", amountCents: 189, quantity: 500, unitCents: 378 });
  });
  test("zero price and ambiguous quantity are refused", () => {
    expect(previewPrice({ amount: "0", quantity: "1", quantityUnit: "kg", itemUnit: "kg" })).toEqual({ kind: "error", message: "Il prezzo deve essere maggiore di zero" });
    expect(previewPrice({ amount: "1,00", quantity: "1.000", quantityUnit: "g", itemUnit: "kg" }).kind).toBe("error");
    expect(previewPrice({ amount: "1,00", quantity: "1,5", quantityUnit: "kg", itemUnit: "kg" }).kind).toBe("ok");
  });
  test("empty, malformed and incompatible inputs", () => {
    expect(previewPrice({ amount: "", quantity: "500", quantityUnit: "g", itemUnit: "kg" })).toEqual({ kind: "none" });
    expect(previewPrice({ amount: "  ", quantity: "", quantityUnit: "g", itemUnit: "kg" })).toEqual({ kind: "none" });
    expect(previewPrice({ amount: "1,89", quantity: "", quantityUnit: "g", itemUnit: "kg" })).toEqual({ kind: "empty" });
    expect(previewPrice({ amount: "abc", quantity: "500", quantityUnit: "g", itemUnit: "kg" }).kind).toBe("error");
    expect(previewPrice({ amount: "1,89", quantity: "0", quantityUnit: "g", itemUnit: "kg" }).kind).toBe("error");
    expect(previewPrice({ amount: "1,89", quantity: "500", quantityUnit: "ml", itemUnit: "kg" }).kind).toBe("error");
  });
  test("quantity accepts comma decimals", () => {
    expect(inputToQuantity("0,5")).toBe(0.5);
    expect(inputToQuantity("-1")).toBeUndefined();
  });
  test("formatting", () => {
    expect(formatUnitPrice(378, "kg")).toBe("3,78 €/kg");
    expect(formatDay("2026-11-13")).toBe("13/11/2026");
    expect(localDay(new Date(2026, 0, 5))).toBe("2026-01-05");
  });
});

describe("prices in the store", () => {
  test("1,89 € for 500 g saves 378 cents/kg, a second price at the same place replaces it", () => {
    const { store, itemId } = setup();
    const a = addPlace(store, "Store A");
    store.dispatch({ type: "setPrice", itemId, placeId: a.id, amountCents: 189, quantity: 500, quantityUnit: "g", offer: false, observedOn: "2026-11-13" });
    expect(priceOf(store, itemId, a.id)).toEqual({ cents: 378, observedOn: "2026-11-13", offer: false });
    store.dispatch({ type: "setPrice", itemId, placeId: a.id, amountCents: 200, quantity: 1, quantityUnit: "kg", offer: true, observedOn: "2026-11-14" });
    expect(priceOf(store, itemId, a.id)).toEqual({ cents: 200, observedOn: "2026-11-14", offer: true });
    expect(store.getState().domain.prices.size).toBe(1);
  });

  test("ml on a per-kg item throws and saves nothing", () => {
    const { store, itemId } = setup();
    const a = addPlace(store, "Store A");
    const before = store.getState().log.length;
    expect(() => store.dispatch({ type: "setPrice", itemId, placeId: a.id, amountCents: 189, quantity: 500, quantityUnit: "ml", offer: false, observedOn: "2026-11-13" })).toThrow();
    expect(store.getState().log.length).toBe(before);
  });

  test("a place without position is listed and can be the preferred place", () => {
    const { store, itemId } = setup();
    const a = addPlace(store, "Store A");
    expect(a.position).toBeNull();
    store.dispatch({ type: "editItem", itemId, fields: { placeId: a.id } });
    expect(homeView(store.getState().domain).needed[0]!.place?.id).toBe(a.id);
  });

  test("the cheapest store is suggested unless a preferred place is set", () => {
    const { store, itemId } = setup();
    const a = addPlace(store, "Store A");
    const b = addPlace(store, "Store B");
    const set = (placeId: string, amountCents: number) => store.dispatch({ type: "setPrice", itemId, placeId, amountCents, quantity: 1, quantityUnit: "kg", offer: false, observedOn: "2026-11-13" });
    set(a.id, 240);
    set(b.id, 210);
    const row = () => homeView(store.getState().domain).needed[0]!;
    expect(row().place?.name).toBe("Store B");
    expect(row().price?.cents).toBe(210);
    store.dispatch({ type: "editItem", itemId, fields: { placeId: a.id } });
    expect(row().place?.name).toBe("Store A");
    store.dispatch({ type: "clearPrice", itemId, placeId: a.id });
    expect(priceOf(store, itemId, a.id)).toBeUndefined();
  });
});
