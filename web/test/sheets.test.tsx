import { describe, expect, test } from "bun:test";
import { MAX_TEXT, priceKey } from "@tamia/domain";
import { createMemoryPersistence, createStore, type Transport } from "../src/store/index.ts";
import {
  archiveItem,
  saveItemDetails,
} from "../src/screens/item-sheet.tsx";

const noopTransport: Transport = {
  push: async () => {},
  pull: async () => ({ events: [], seq: 0, more: false }),
};

describe("ItemSheet", () => {
  test("archiveItem and saveItemDetails dispatch domain intents", async () => {
    const store = createStore({ clientId: "c1", transport: noopTransport, persistence: createMemoryPersistence() });
    await store.start();
    const addEv = store.dispatch({ type: "add", text: "Olio extra" })[0]!;
    const placeEv = store.dispatch({ type: "addPlace", name: "Bottega Alfa", kind: "store", radius: 100 })[0]!;
    const placeId = placeEv.entityId;
    store.dispatch({ type: "editItem", itemId: addEv.entityId, fields: { unit: "l" } });
    const item = store.getState().domain.items.get(addEv.entityId)!;

    // Save details
    const detailRes = saveItemDetails(store, {
      item,
      name: "Olio extra vergine",
      brand: "Colle",
      quantity: " 2 ",
      unit: "l",
      state: "watchlist",
      threshold: "8,50",
      placeId,
      note: "Bottiglia scura",
      stalePlaces: [],
    });
    expect(detailRes.ok).toBe(true);
    const updated = store.getState().domain.items.get(item.id)!;
    expect(updated.name).toBe("Olio extra vergine");
    expect(updated.quantity).toBe("2");
    expect(updated.state).toBe("watchlist");
    expect(updated.threshold).toBe(850);

    // Archive item
    const archEvents = archiveItem(store, updated);
    expect(archEvents.length).toBeGreaterThan(0);
    expect(store.getState().domain.items.get(item.id)!.state).toBe("catalog");
  });

  test("saveItemDetails trims non-empty quantity, saves blank as null, and rejects values over MAX_TEXT", async () => {
    const store = createStore({ clientId: "c1", transport: noopTransport, persistence: createMemoryPersistence() });
    await store.start();
    const addEv = store.dispatch({ type: "add", text: "Pane di segale" })[0]!;
    const itemId = addEv.entityId;

    const trimmedRes = saveItemDetails(store, {
      item: store.getState().domain.items.get(itemId)!,
      name: "Pane di segale",
      brand: "",
      quantity: "  2 kg  ",
      unit: "kg",
      state: "needed",
      threshold: "",
      placeId: "",
      note: "",
      stalePlaces: [],
    });
    expect(trimmedRes.ok).toBe(true);
    expect(store.getState().domain.items.get(itemId)!.quantity).toBe("2 kg");

    const blankRes = saveItemDetails(store, {
      item: store.getState().domain.items.get(itemId)!,
      name: "Pane di segale",
      brand: "",
      quantity: "   ",
      unit: "kg",
      state: "needed",
      threshold: "",
      placeId: "",
      note: "",
      stalePlaces: [],
    });
    expect(blankRes.ok).toBe(true);
    expect(store.getState().domain.items.get(itemId)!.quantity).toBeNull();

    const tooLongRes = saveItemDetails(store, {
      item: store.getState().domain.items.get(itemId)!,
      name: "Pane di segale",
      brand: "",
      quantity: "a".repeat(MAX_TEXT + 1),
      unit: "kg",
      state: "needed",
      threshold: "",
      placeId: "",
      note: "",
      stalePlaces: [],
    });
    expect(tooLongRes.ok).toBe(false);
  });

  test("saveItemDetails keeps stale prices intact when editItem fails validation, and clears them when it succeeds", async () => {
    const store = createStore({ clientId: "c1", transport: noopTransport, persistence: createMemoryPersistence() });
    await store.start();
    const addEv = store.dispatch({ type: "add", text: "Latte fresco" })[0]!;
    const placeEv = store.dispatch({ type: "addPlace", name: "Bottega Alfa", kind: "store", radius: 100 })[0]!;
    const itemId = addEv.entityId;
    const placeId = placeEv.entityId;
    store.dispatch({ type: "editItem", itemId, fields: { unit: "l" } });
    store.dispatch({
      type: "setPrice",
      itemId,
      placeId,
      amountCents: 180,
      quantity: 1,
      quantityUnit: "l",
      offer: false,
      observedOn: "2026-11-29",
    });

    const place = store.getState().domain.places.get(placeId)!;
    const failed = saveItemDetails(store, {
      item: store.getState().domain.items.get(itemId)!,
      name: "Latte fresco",
      brand: "",
      quantity: "",
      unit: "kg",
      state: "needed",
      threshold: "",
      placeId: "",
      note: "n".repeat(MAX_TEXT + 1),
      stalePlaces: [place],
    });
    expect(failed.ok).toBe(false);
    expect(store.getState().domain.items.get(itemId)!.unit).toBe("l");
    expect(store.getState().domain.prices.get(priceKey(itemId, placeId))?.cents).toBe(180);

    const succeeded = saveItemDetails(store, {
      item: store.getState().domain.items.get(itemId)!,
      name: "Latte fresco",
      brand: "",
      quantity: "",
      unit: "kg",
      state: "needed",
      threshold: "",
      placeId: "",
      note: "",
      stalePlaces: [place],
    });
    expect(succeeded.ok).toBe(true);
    expect(store.getState().domain.items.get(itemId)!.unit).toBe("kg");
    expect(store.getState().domain.prices.get(priceKey(itemId, placeId))).toBeUndefined();
  });
});
