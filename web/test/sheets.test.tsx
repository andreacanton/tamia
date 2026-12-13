/** @jsxImportSource preact */
import { describe, expect, test } from "bun:test";
import type { VNode } from "preact";
import { MAX_TEXT, priceKey, type Item, type Place } from "@tamia/domain";
import { createMemoryPersistence, createStore, type Transport } from "../src/store/index.ts";
import { QuickPriceSheetView } from "../src/components/quick-price-sheet.tsx";
import {
  archiveItem,
  saveItemDetails,
} from "../src/screens/item-sheet.tsx";
import { previewPrice } from "../src/components/price-form.tsx";

const noopTransport: Transport = {
  push: async () => {},
  pull: async () => ({ events: [], seq: 0, more: false }),
};

function collectNodes(node: unknown, out: VNode<Record<string, unknown>>[] = []): VNode<Record<string, unknown>>[] {
  if (!node || typeof node !== "object") return out;
  if (Array.isArray(node)) {
    for (const child of node) collectNodes(child, out);
    return out;
  }
  const vnode = node as VNode<Record<string, unknown>>;
  if (typeof vnode.type === "function") {
    const rendered = (vnode.type as (props: Record<string, unknown>) => unknown)(vnode.props ?? {});
    collectNodes(rendered, out);
    return out;
  }
  if (typeof vnode.type === "string") {
    out.push(vnode);
  }
  const children = (vnode.props as { children?: unknown } | undefined)?.children;
  if (children !== undefined) collectNodes(children, out);
  return out;
}

function textContent(node: unknown): string {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textContent).join("");
  if (typeof node === "object") {
    const vnode = node as VNode<Record<string, unknown>>;
    if (typeof vnode.type === "function") {
      return textContent((vnode.type as (props: Record<string, unknown>) => unknown)(vnode.props ?? {}));
    }
    return textContent((vnode.props as { children?: unknown } | undefined)?.children);
  }
  return "";
}

const samplePlace: Place = {
  id: "p1",
  name: "Bottega Alfa",
  kind: "store",
  radius: 120,
  position: null,
  favorite: false,
};

function makeItem(overrides: Partial<Item> = {}): Item {
  return {
    id: "i1",
    name: "Farina integrale",
    brand: "Molino Verde",
    note: "Tipo 2",
    quantity: null,
    unit: "kg",
    state: "watchlist",
    placeId: "p1",
    threshold: 400,
    boughtAt: null,
    reminderOrder: null,
    ...overrides,
  };
}

describe("QuickPriceSheet", () => {
  test("renders store badge, item name, threshold hint, and live normalized price preview", () => {
    const item = makeItem();
    const preview = previewPrice({
      amount: "2,45",
      quantity: "500",
      quantityUnit: "g",
      itemUnit: "kg",
    });

    let closed = false;
    let submitted = false;

    const tree = QuickPriceSheetView({
      item,
      place: samplePlace,
      amount: "2,45",
      quantity: "500",
      quantityUnit: "g",
      offer: true,
      preview,
      error: null,
      onAmountInput: () => {},
      onQuantityInput: () => {},
      onQuantityUnitChange: () => {},
      onOfferChange: () => {},
      onSubmit: (e) => {
        e.preventDefault();
        submitted = true;
      },
      onClose: () => {
        closed = true;
      },
    });

    const nodes = collectNodes(tree);
    expect(textContent(tree)).toContain("Bottega Alfa");
    expect(textContent(tree)).toContain("Prezzo rapido");
    expect(textContent(tree)).toContain("Farina integrale");
    expect(textContent(tree)).toContain("4,90 €/kg");
    expect(textContent(tree)).toContain("Soglia:");

    const saveBtn = nodes.find((n) => n.type === "button" && textContent(n).includes("Salva prezzo"));
    expect(saveBtn).toBeDefined();
    expect(saveBtn!.props.disabled).toBe(false);

    const form = nodes.find((n) => n.type === "form");
    expect(form).toBeDefined();
    (form!.props.onSubmit as (e: Event) => void)(new Event("submit"));
    expect(submitted).toBe(true);

    const closeBtn = nodes.find((n) => n.type === "button" && n.props["aria-label"] === "Chiudi");
    expect(closeBtn).toBeDefined();
    (closeBtn!.props.onClick as () => void)();
    expect(closed).toBe(true);
  });

  test("disables Salva prezzo and shows placeholder when preview is not ready", () => {
    const item = makeItem({ threshold: null });
    const preview = previewPrice({
      amount: "",
      quantity: "1",
      quantityUnit: "kg",
      itemUnit: "kg",
    });

    const tree = QuickPriceSheetView({
      item,
      place: samplePlace,
      amount: "",
      quantity: "1",
      quantityUnit: "kg",
      offer: false,
      preview,
      error: null,
      onAmountInput: () => {},
      onQuantityInput: () => {},
      onQuantityUnitChange: () => {},
      onOfferChange: () => {},
      onSubmit: () => {},
      onClose: () => {},
    });

    const nodes = collectNodes(tree);
    const previewEl = nodes.find((n) => n.props["data-testid"] === "quick-price-preview");
    expect(textContent(previewEl)).toBe("--");
    const saveBtn = nodes.find((n) => n.type === "button" && textContent(n).includes("Salva prezzo"));
    expect(saveBtn!.props.disabled).toBe(true);
  });

  test("gives preview error precedence over submit error and preserves price field attributes", () => {
    const item = makeItem({ unit: "kg" });
    const previewErr = previewPrice({
      amount: "abc",
      quantity: "1",
      quantityUnit: "kg",
      itemUnit: "kg",
    });

    const tree = QuickPriceSheetView({
      item,
      place: samplePlace,
      amount: "abc",
      quantity: "1",
      quantityUnit: "kg",
      offer: false,
      preview: previewErr,
      error: "Errore di invio",
      onAmountInput: () => {},
      onQuantityInput: () => {},
      onQuantityUnitChange: () => {},
      onOfferChange: () => {},
      onSubmit: () => {},
      onClose: () => {},
    });

    const nodes = collectNodes(tree);
    const amountInput = nodes.find((n) => n.type === "input" && n.props.name === "qp-amount");
    expect(amountInput).toBeDefined();
    expect(amountInput!.props.placeholder).toBe("es. 3,49");
    expect(amountInput!.props.autofocus).toBe(true);
    expect(textContent(tree)).toContain("Prezzo (€)");

    const alerts = nodes.filter((n) => n.props.role === "alert");
    expect(alerts.length).toBe(1);
    expect(textContent(alerts[0])).toBe(previewErr.kind === "error" ? previewErr.message : "");

    const submitOnlyTree = QuickPriceSheetView({
      item,
      place: samplePlace,
      amount: "",
      quantity: "1",
      quantityUnit: "kg",
      offer: false,
      preview: { kind: "none" },
      error: "Errore di invio",
      onAmountInput: () => {},
      onQuantityInput: () => {},
      onQuantityUnitChange: () => {},
      onOfferChange: () => {},
      onSubmit: () => {},
      onClose: () => {},
    });

    const submitAlerts = collectNodes(submitOnlyTree).filter((n) => n.props.role === "alert");
    expect(submitAlerts.length).toBe(1);
    expect(textContent(submitAlerts[0])).toBe("Errore di invio");
  });
});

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
