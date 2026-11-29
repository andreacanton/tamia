import { describe, expect, test } from "bun:test";
import { storeView } from "@tamia/domain";
import { detectionOutcome } from "../src/mode.ts";
import { offerSavedPrice } from "../src/screens/store-mode.tsx";
import { VISIT_GAP_MS, nextCheckIndex, openVisit, recordCheck, resetVisits, undoCheck } from "../src/visit.ts";
import { createMemoryServer, createStore } from "../src/store/index.ts";

function setup(names: string[]) {
  let n = 0;
  let t = 1_000;
  const store = createStore({ clientId: "a", transport: createMemoryServer().connect(), now: () => (t += 10), newId: () => `id-${++n}` });
  for (const name of names) store.dispatch({ type: "add", text: name });
  store.dispatch({ type: "addPlace", name: "Store A", kind: "store" });
  const placeId = [...store.getState().domain.places.keys()][0]!;
  const id = (name: string) => [...store.getState().domain.items.values()].find((i) => i.name === name)!.id;
  const order = () => storeView(store.getState().domain, placeId).needed.map((r) => r.item.name);
  return { store, placeId, id, order };
}

describe("store mode", () => {
  test("checking three items in a visit teaches the route order", () => {
    const { store, placeId, id, order } = setup(["Arance", "Burro", "Cipolle"]);
    expect(order()).toEqual(["Arance", "Burro", "Cipolle"]);
    ["Cipolle", "Arance", "Burro"].forEach((name, index) => store.dispatch({ type: "checkAt", itemId: id(name), placeId, index }));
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

  test("a plain check of a watchlist item leaves the route untouched", () => {
    const { store, placeId, id } = setup(["Arance"]);
    store.dispatch({ type: "setState", itemId: id("Arance"), state: "watchlist" });
    store.dispatch({ type: "check", itemId: id("Arance") });
    expect(store.getState().domain.routes.size).toBe(0);
    expect(placeId).toBeDefined();
  });
});

describe("visit counter", () => {
  test("counts checks, survives leaving the place, resets after two hours, and undo takes one back", () => {
    resetVisits();
    expect(nextCheckIndex("p")).toBe(0);
    recordCheck("p", 1_000);
    recordCheck("p", 2_000);
    expect(nextCheckIndex("p")).toBe(2);
    undoCheck("p");
    expect(nextCheckIndex("p")).toBe(1);
    openVisit("p", 2_000 + VISIT_GAP_MS - 1);
    expect(nextCheckIndex("p")).toBe(1);
    openVisit("p", 2_000 + VISIT_GAP_MS + 1);
    expect(nextCheckIndex("p")).toBe(0);
    undoCheck("p");
    expect(nextCheckIndex("p")).toBe(0);
  });
});

describe("mode detection", () => {
  test("switches only when quick and nothing was touched", () => {
    expect(detectionOutcome(1_000, false)).toBe("switch");
    expect(detectionOutcome(5_000, false)).toBe("switch");
    expect(detectionOutcome(5_001, false)).toBe("suggest");
    expect(detectionOutcome(1_000, true)).toBe("suggest");
  });
});

describe("quick price undo toast", () => {
  test("skips offering undo for a first-time price (no prev) and offers it when updating an existing price", () => {
    const { store, placeId, id } = setup(["Farro"]);
    const item = store.getState().domain.items.get(id("Farro"))!;
    const offered: Array<{ label: string; count: number }> = [];
    const offer = (label: string, events: readonly unknown[]) => offered.push({ label, count: events.length });

    const firstEvents = store.dispatch({
      type: "setPrice",
      itemId: item.id,
      placeId,
      amountCents: 349,
      quantity: 1,
      quantityUnit: item.unit,
      offer: false,
      observedOn: "2026-11-29",
    });
    expect(firstEvents).toHaveLength(1);
    expect(firstEvents[0]!.prev).toBeUndefined();
    offerSavedPrice(offer, item, firstEvents);
    expect(offered).toEqual([]);

    const updateEvents = store.dispatch({
      type: "setPrice",
      itemId: item.id,
      placeId,
      amountCents: 410,
      quantity: 1,
      quantityUnit: item.unit,
      offer: false,
      observedOn: "2026-11-29",
    });
    expect(updateEvents).toHaveLength(1);
    expect(updateEvents[0]!.prev).toBeDefined();
    offerSavedPrice(offer, item, updateEvents);
    expect(offered).toEqual([{ label: "Farro: prezzo salvato", count: 1 }]);

    const reverted = store.undo(updateEvents);
    expect(reverted).toHaveLength(1);
  });
});
