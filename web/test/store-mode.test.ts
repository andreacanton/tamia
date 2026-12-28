import { describe, expect, test } from "bun:test";
import { cartView, storeView, type DomainEvent } from "@tamia/domain";
import { detectPlace, detectionOutcome } from "../src/mode.ts";
import { createMemoryServer, createStore } from "../src/store/index.ts";

function setup(names: string[]) {
  let n = 0;
  let t = 1_000;
  const store = createStore({ clientId: "a", transport: createMemoryServer().connect(), now: () => (t += 10), newId: () => `id-${++n}` });
  for (const name of names) store.dispatch({ type: "add", text: name });
  store.dispatch({ type: "addPlace", name: "Store A" });
  const placeId = [...store.getState().domain.places.keys()][0]!;
  const id = (name: string) => [...store.getState().domain.items.values()].find((i) => i.name === name)!.id;
  const order = () => storeView(store.getState().domain, placeId, "2026-03-10").needed.map((r) => r.item.name);
  const cart = () => cartView(store.getState().domain, store.getState().log, placeId, t);
  return { store, placeId, id, order, cart };
}

describe("store mode", () => {
  test("checking three items in a visit teaches the route order, each index being the cart size", () => {
    const { store, placeId, id, order, cart } = setup(["Arance", "Burro", "Cipolle"]);
    expect(order()).toEqual(["Arance", "Burro", "Cipolle"]);
    for (const name of ["Cipolle", "Arance", "Burro"]) store.dispatch({ type: "checkAt", itemId: id(name), placeId, index: cart().length });
    expect(cart().map((r) => r.item.name)).toEqual(["Burro", "Arance", "Cipolle"]);
    for (const name of ["Arance", "Burro", "Cipolle"]) store.dispatch({ type: "setState", itemId: id(name), state: "needed" });
    expect(order()).toEqual(["Cipolle", "Arance", "Burro"]);
  });

  test("moving up and down swaps neighbours with one dispatch each, also before any route is learned", () => {
    const { store, placeId, id, order } = setup(["Arance", "Burro", "Cipolle"]);
    const move = (name: string, direction: "up" | "down") => {
      const at = order().indexOf(name);
      return store.dispatch({ type: "move", placeId, itemId: id(name), to: direction === "up" ? Math.max(0, at - 1) : Math.min(order().length - 1, at + 1) });
    };
    move("Cipolle", "up");
    expect(order()).toEqual(["Arance", "Cipolle", "Burro"]);
    move("Cipolle", "up");
    expect(order()).toEqual(["Cipolle", "Arance", "Burro"]);
    expect(move("Cipolle", "up")).toEqual([]);
    move("Cipolle", "down");
    move("Cipolle", "down");
    expect(order()).toEqual(["Arance", "Burro", "Cipolle"]);
  });

  test("undo undoes exactly one move", () => {
    const { store, placeId, id, order } = setup(["Arance", "Burro", "Cipolle"]);
    store.dispatch({ type: "move", placeId, itemId: id("Cipolle"), to: 1 });
    const last = store.dispatch({ type: "move", placeId, itemId: id("Cipolle"), to: 0 });
    expect(order()).toEqual(["Cipolle", "Arance", "Burro"]);
    store.undo(last);
    expect(order()).toEqual(["Arance", "Cipolle", "Burro"]);
  });

  test("a far move is undone by a single undo", () => {
    const { store, placeId, id, order } = setup(["Arance", "Burro", "Cipolle", "Datteri", "Erbette"]);
    const events = store.dispatch({ type: "move", placeId, itemId: id("Arance"), to: 3 });
    expect(order()).toEqual(["Burro", "Cipolle", "Datteri", "Arance", "Erbette"]);
    store.undo(events);
    expect(order()).toEqual(["Arance", "Burro", "Cipolle", "Datteri", "Erbette"]);
  });

  test("putting an item back takes it out of the cart and back to the list", () => {
    const { store, placeId, id, order, cart } = setup(["Arance", "Burro"]);
    store.dispatch({ type: "editItem", itemId: id("Arance"), fields: { quantity: "3" } });
    store.dispatch({ type: "checkAt", itemId: id("Arance"), placeId, index: cart().length });
    expect(order()).toEqual(["Burro"]);
    const [row] = cart();
    store.undo(row!.events);
    expect(cart()).toEqual([]);
    expect(order()).toEqual(["Arance", "Burro"]);
    const arance = store.getState().domain.items.get(id("Arance"))!;
    expect([arance.state, arance.quantity, arance.checkPlace]).toEqual(["needed", "3", null]);
    expect(store.getState().domain.routes.size).toBe(0);
  });

  test("watchlist items and reminders go into the cart and back to their own section", () => {
    const { store, placeId, id, cart } = setup(["Olio", "Pile"]);
    store.dispatch({ type: "setState", itemId: id("Olio"), state: "watchlist" });
    store.dispatch({ type: "setState", itemId: id("Pile"), state: "reminder" });
    store.dispatch({ type: "editItem", itemId: id("Pile"), fields: { placeId } });
    const sections = () => {
      const view = storeView(store.getState().domain, placeId, "2026-03-10");
      return [view.needed, view.watchlist, view.reminders].map((rows) => rows.map((r) => r.item.name));
    };
    for (const name of ["Olio", "Pile"]) store.dispatch({ type: "checkAt", itemId: id(name), placeId, index: cart().length });
    expect(cart().map((r) => r.item.name)).toEqual(["Pile", "Olio"]);
    while (cart().length > 0) store.undo(cart()[0]!.events);
    expect(sections()).toEqual([[], ["Olio"], ["Pile"]]);
    expect(store.getState().domain.routes.size).toBe(0);
  });

  test("a plain check of a watchlist item leaves the route untouched", () => {
    const { store, placeId, id } = setup(["Arance"]);
    store.dispatch({ type: "setState", itemId: id("Arance"), state: "watchlist" });
    store.dispatch({ type: "check", itemId: id("Arance") });
    expect(store.getState().domain.routes.size).toBe(0);
    expect(placeId).toBeDefined();
  });
});

describe("mode detection", () => {
  test("switches only when quick and nothing was touched", () => {
    expect(detectionOutcome(1_000, false)).toBe("switch");
    expect(detectionOutcome(5_000, false)).toBe("switch");
    expect(detectionOutcome(5_001, false)).toBe("suggest");
    expect(detectionOutcome(1_000, true)).toBe("suggest");
  });

  test("a place missing from the first part of the log is found when the rest arrives", async () => {
    const here = { lat: 10.5, lon: 20.5 };
    const server = createMemoryServer(2);
    const event = (entityId: string, field: string, value: unknown, at: number) =>
      ({ id: `${entityId}-${field}`, entity: "place", entityId, field, value, at, clientId: "x" }) as DomainEvent;
    await server.connect().push([
      event("a", "name", "Store A", 1),
      event("a", "position", { lat: 0, lon: 0 }, 2),
      event("b", "name", "Store B", 3),
      event("b", "position", here, 4),
    ]);
    const store = createStore({ clientId: "a", transport: server.connect() });
    const seen: unknown[] = [];
    store.subscribe(() => seen.push(detectPlace(store.getState(), here)?.name));
    store.dispatch({ type: "addPlace", name: "Store C" });
    expect(detectPlace(store.getState(), here)).toBeUndefined();
    await store.sync();
    expect(seen).toContain(undefined);
    expect(detectPlace(store.getState(), here)?.name).toBe("Store B");
    expect(detectPlace(store.getState(), { lat: 50, lon: 50 })).toBeNull();
  });
});
