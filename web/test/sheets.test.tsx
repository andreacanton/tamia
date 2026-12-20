import { describe, expect, test } from "bun:test";
import { MAX_TEXT, priceKey } from "@tamia/domain";
import { createMemoryPersistence, createStore, type Transport } from "../src/store/index.ts";
import {
  QuantityField,
  archiveItem,
  saveItemDetails,
} from "../src/screens/item-sheet.tsx";
import { collectNodes } from "./vnode.ts";

const noopTransport: Transport = {
  push: async () => {},
  pull: async () => ({ events: [], seq: 0, more: false }),
};

describe("ItemSheet", () => {
  test("archiveItem and saveItemDetails dispatch domain intents", async () => {
    const store = createStore({ clientId: "c1", transport: noopTransport, persistence: createMemoryPersistence() });
    await store.start();
    const addEv = store.dispatch({ type: "add", text: "Olio extra" })[0]!;
    store.dispatch({ type: "editItem", itemId: addEv.entityId, fields: { unit: "l" } });
    const item = store.getState().domain.items.get(addEv.entityId)!;

    // Save details
    const detailRes = saveItemDetails(store, {
      item,
      name: "Olio extra vergine",
      quantity: " 2 ",
      unit: "l",
      state: "watchlist",
      threshold: "8,50",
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
      quantity: "  2 kg  ",
      unit: "kg",
      state: "needed",
      threshold: "",
      note: "",
      stalePlaces: [],
    });
    expect(trimmedRes.ok).toBe(true);
    expect(store.getState().domain.items.get(itemId)!.quantity).toBe("2 kg");

    const blankRes = saveItemDetails(store, {
      item: store.getState().domain.items.get(itemId)!,
      name: "Pane di segale",
      quantity: "   ",
      unit: "kg",
      state: "needed",
      threshold: "",
      note: "",
      stalePlaces: [],
    });
    expect(blankRes.ok).toBe(true);
    expect(store.getState().domain.items.get(itemId)!.quantity).toBeNull();

    const tooLongRes = saveItemDetails(store, {
      item: store.getState().domain.items.get(itemId)!,
      name: "Pane di segale",
      quantity: "a".repeat(MAX_TEXT + 1),
      unit: "kg",
      state: "needed",
      threshold: "",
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
      quantity: "",
      unit: "kg",
      state: "needed",
      threshold: "",
      note: "n".repeat(MAX_TEXT + 1),
      stalePlaces: [place],
    });
    expect(failed.ok).toBe(false);
    expect(store.getState().domain.items.get(itemId)!.unit).toBe("l");
    expect(store.getState().domain.prices.get(priceKey(itemId, placeId))?.cents).toBe(180);

    const succeeded = saveItemDetails(store, {
      item: store.getState().domain.items.get(itemId)!,
      name: "Latte fresco",
      quantity: "",
      unit: "kg",
      state: "needed",
      threshold: "",
      note: "",
      stalePlaces: [place],
    });
    expect(succeeded.ok).toBe(true);
    expect(store.getState().domain.items.get(itemId)!.unit).toBe("kg");
    expect(store.getState().domain.prices.get(priceKey(itemId, placeId))).toBeUndefined();
  });

  test("QuantityField steps the draft count and disables − and + on free text", () => {
    const field = (value: string) => {
      const changes: string[] = [];
      const nodes = collectNodes(QuantityField({ value, onChange: (next) => changes.push(next) }));
      const btn = (label: string) => nodes.find((n) => n.type === "button" && n.props["aria-label"] === label)!;
      const input = nodes.find((n) => n.type === "input")!;
      return { changes, input, dec: btn("Diminuisci quantità"), inc: btn("Aumenta quantità") };
    };
    const click = (n: { props: Record<string, unknown> }) => (n.props.onClick as () => void)();

    const empty = field("");
    expect(empty.dec.props.disabled).toBe(true);
    click(empty.inc);
    expect(empty.changes).toEqual(["2"]);

    const two = field("x2");
    expect(two.input.props.value).toBe("x2");
    click(two.dec);
    click(two.inc);
    expect(two.changes).toEqual(["", "3"]);

    const text = field("500 g");
    expect(text.dec.props.disabled).toBe(true);
    expect(text.inc.props.disabled).toBe(true);
    (text.input.props.onInput as (e: unknown) => void)({ currentTarget: { value: "600 g" } });
    expect(text.changes).toEqual(["600 g"]);
  });
});
