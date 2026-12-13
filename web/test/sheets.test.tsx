/** @jsxImportSource preact */
import { describe, expect, test } from "bun:test";
import type { VNode } from "preact";
import { MAX_CENTS, MAX_TEXT, priceKey, type Item, type Place } from "@tamia/domain";
import { createMemoryPersistence, createStore, type Transport } from "../src/store/index.ts";
import { QuickPriceSheetView, submitQuickPrice } from "../src/components/quick-price-sheet.tsx";
import {
  ItemSheetView,
  archiveItem,
  saveItemDetails,
  saveItemPriceOrAvailability,
} from "../src/screens/item-sheet.tsx";
import { previewPrice } from "../src/price-form.ts";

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

const secondPlace: Place = {
  id: "p2",
  name: "Mercato Beta",
  kind: "store",
  radius: 100,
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

  test("submitQuickPrice dispatches setPrice and stores normalized unit price", async () => {
    const store = createStore({ clientId: "c1", transport: noopTransport, persistence: createMemoryPersistence() });
    await store.start();
    const addEv = store.dispatch({ type: "add", text: "Farina integrale" })[0]!;
    const placeEv = store.dispatch({ type: "addPlace", name: "Bottega Alfa", kind: "store", radius: 100 })[0]!;
    store.dispatch({ type: "editItem", itemId: addEv.entityId, fields: { unit: "kg" } });
    const item = store.getState().domain.items.get(addEv.entityId)!;
    const placeId = placeEv.entityId;

    const bad = submitQuickPrice(store, {
      item,
      placeId,
      amount: "abc",
      quantity: "1",
      quantityUnit: "kg",
      offer: false,
    });
    expect(bad.ok).toBe(false);

    const res = submitQuickPrice(store, {
      item,
      placeId,
      amount: "2,45",
      quantity: "500",
      quantityUnit: "g",
      offer: true,
    });
    expect(res.ok).toBe(true);
    const saved = store.getState().domain.prices.get(priceKey(item.id, placeId));
    expect(saved).toBeDefined();
    expect(saved!.cents).toBe(490);
    expect(saved!.offer).toBe(true);

    const tooHigh = submitQuickPrice(store, {
      item,
      placeId,
      amount: String(MAX_CENTS / 100 + 1),
      quantity: "1",
      quantityUnit: "kg",
      offer: false,
    });
    expect(tooHigh.ok).toBe(false);
    expect(store.getState().domain.prices.get(priceKey(item.id, placeId))!.cents).toBe(490);
  });
});

describe("ItemSheet", () => {
  test("renders 4-state segmented control, 2-tab bar, and Archivia / Salva modifiche footer", () => {
    const item = makeItem();
    let selectedState = item.state;
    let selectedTab = "details" as "details" | "prices";
    let archived = false;
    let saved = false;

    const tree = ItemSheetView({
      item,
      places: [samplePlace, secondPlace],
      tab: "details",
      name: item.name,
      brand: item.brand ?? "",
      quantity: item.quantity ?? "",
      unit: item.unit,
      state: item.state,
      threshold: "4,00",
      placeId: item.placeId ?? "",
      note: item.note,
      detailError: null,
      priceRows: [
        {
          place: samplePlace,
          price: { cents: 350, observedOn: "2026-11-29", offer: false },
          available: true,
        },
      ],
      pricePlaceId: "p1",
      priceAmount: "",
      priceQuantity: "1",
      priceQuantityUnit: "kg",
      priceOffer: false,
      pricePreview: { kind: "none" },
      priceError: null,
      unitChanged: false,
      onTabChange: (t) => {
        selectedTab = t;
      },
      onStateChange: (s) => {
        selectedState = s;
      },
      onNameInput: () => {},
      onBrandInput: () => {},
      onQuantityInput: () => {},
      onUnitChange: () => {},
      onThresholdInput: () => {},
      onPlaceIdChange: () => {},
      onNoteInput: () => {},
      onSaveDetails: (e) => {
        e?.preventDefault();
        saved = true;
      },
      onArchive: () => {
        archived = true;
      },
      onClose: () => {},
      onSelectPricePlace: () => {},
      onRemovePricePlace: () => {},
      onPriceAmountInput: () => {},
      onPriceQuantityInput: () => {},
      onPriceQuantityUnitChange: () => {},
      onPriceOfferChange: () => {},
      onSavePrice: () => {},
    });

    const nodes = collectNodes(tree);

    // 4-state segmented control
    const stateBtns = nodes.filter((n) => n.type === "button" && n.props["data-state"] !== undefined);
    expect(stateBtns.length).toBe(4);
    expect(stateBtns.map((b) => textContent(b))).toEqual(["Da comprare", "Watchlist", "Promemoria", "Catalogo"]);
    const watchBtn = stateBtns.find((b) => b.props["data-state"] === "watchlist");
    expect(watchBtn!.props["aria-pressed"]).toBe(true);
    const neededBtn = stateBtns.find((b) => b.props["data-state"] === "needed");
    (neededBtn!.props.onClick as () => void)();
    expect(selectedState).toBe("needed");

    // 2-tab bar
    const tabs = nodes.filter((n) => n.type === "button" && n.props.role === "tab");
    expect(tabs.length).toBe(2);
    expect(textContent(tabs[0])).toBe("Dettagli");
    expect(textContent(tabs[1])).toContain("Prezzi per negozio");
    expect(textContent(tabs[1])).toContain("1");
    (tabs[1]!.props.onClick as () => void)();
    expect(selectedTab).toBe("prices");

    // Footer buttons
    const archiveBtn = nodes.find((n) => n.type === "button" && textContent(n) === "Archivia");
    const saveBtn = nodes.find((n) => n.type === "button" && textContent(n) === "Salva modifiche");
    expect(archiveBtn).toBeDefined();
    expect(saveBtn).toBeDefined();
    (archiveBtn!.props.onClick as () => void)();
    expect(archived).toBe(true);

    const form = nodes.find((n) => n.type === "form");
    expect(form).toBeDefined();
    (form!.props.onSubmit as (e: Event) => void)(new Event("submit"));
    expect(saved).toBe(true);
  });

  test("renders Prezzi per negozio tab with availability, price rows, and live preview", () => {
    const item = makeItem();
    let removedPlaceId = "";
    let savedPrice = false;
    const preview = previewPrice({
      amount: "3,20",
      quantity: "1",
      quantityUnit: "kg",
      itemUnit: "kg",
    });

    const tree = ItemSheetView({
      item,
      places: [samplePlace, secondPlace],
      tab: "prices",
      name: item.name,
      brand: item.brand ?? "",
      quantity: item.quantity ?? "",
      unit: item.unit,
      state: item.state,
      threshold: "4,00",
      placeId: item.placeId ?? "",
      note: item.note,
      detailError: null,
      priceRows: [
        {
          place: samplePlace,
          price: { cents: 350, observedOn: "2026-11-29", offer: true },
          available: true,
        },
        {
          place: secondPlace,
          price: undefined,
          available: true,
        },
      ],
      pricePlaceId: "p2",
      priceAmount: "3,20",
      priceQuantity: "1",
      priceQuantityUnit: "kg",
      priceOffer: false,
      pricePreview: preview,
      priceError: null,
      unitChanged: false,
      onTabChange: () => {},
      onStateChange: () => {},
      onNameInput: () => {},
      onBrandInput: () => {},
      onQuantityInput: () => {},
      onUnitChange: () => {},
      onThresholdInput: () => {},
      onPlaceIdChange: () => {},
      onNoteInput: () => {},
      onSaveDetails: () => {},
      onArchive: () => {},
      onClose: () => {},
      onSelectPricePlace: () => {},
      onRemovePricePlace: (place) => {
        removedPlaceId = place.id;
      },
      onPriceAmountInput: () => {},
      onPriceQuantityInput: () => {},
      onPriceQuantityUnitChange: () => {},
      onPriceOfferChange: () => {},
      onSavePrice: () => {
        savedPrice = true;
      },
    });

    const nodes = collectNodes(tree);
    expect(textContent(tree)).toContain("Bottega Alfa");
    expect(textContent(tree)).toContain("3,50 €/kg");
    expect(textContent(tree)).toContain("offerta");
    expect(textContent(tree)).toContain("preferito");
    expect(textContent(tree)).toContain("Mercato Beta");
    expect(textContent(tree)).toContain("disponibile");
    expect(textContent(tree)).toContain("3,20 €/kg");

    const removeBtn = nodes.find((n) => n.type === "button" && n.props["aria-label"] === "Rimuovi Mercato Beta");
    expect(removeBtn).toBeDefined();
    (removeBtn!.props.onClick as () => void)();
    expect(removedPlaceId).toBe("p2");

    const savePriceBtn = nodes.find((n) => n.type === "button" && textContent(n) === "Salva prezzo");
    expect(savePriceBtn).toBeDefined();
    (savePriceBtn!.props.onClick as () => void)();
    expect(savedPrice).toBe(true);
  });

  test("archiveItem, saveItemDetails, and saveItemPriceOrAvailability dispatch domain intents", async () => {
    const store = createStore({ clientId: "c1", transport: noopTransport, persistence: createMemoryPersistence() });
    await store.start();
    const addEv = store.dispatch({ type: "add", text: "Olio extra" })[0]!;
    const placeEv = store.dispatch({ type: "addPlace", name: "Bottega Alfa", kind: "store", radius: 100 })[0]!;
    const placeId = placeEv.entityId;
    store.dispatch({ type: "editItem", itemId: addEv.entityId, fields: { unit: "l" } });
    const item = store.getState().domain.items.get(addEv.entityId)!;

    // Save availability (blank amount)
    const availRes = saveItemPriceOrAvailability(store, {
      item,
      placeId,
      amount: "",
      quantity: "1",
      quantityUnit: "l",
      offer: false,
      alreadyLinked: false,
    });
    expect(availRes).toEqual({ ok: true });
    expect(store.getState().domain.available.has(priceKey(item.id, placeId))).toBe(true);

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

  test("renders Quantità input with MAX_TEXT limit and forwards input changes", () => {
    const item = makeItem({ quantity: "500g" });
    let nextQuantity = "";

    const tree = ItemSheetView({
      item,
      places: [samplePlace],
      tab: "details",
      name: item.name,
      brand: item.brand ?? "",
      quantity: item.quantity ?? "",
      unit: item.unit,
      state: item.state,
      threshold: "4,00",
      placeId: item.placeId ?? "",
      note: item.note,
      detailError: null,
      priceRows: [],
      pricePlaceId: "p1",
      priceAmount: "",
      priceQuantity: "1",
      priceQuantityUnit: "kg",
      priceOffer: false,
      pricePreview: { kind: "none" },
      priceError: null,
      unitChanged: false,
      onTabChange: () => {},
      onStateChange: () => {},
      onNameInput: () => {},
      onBrandInput: () => {},
      onQuantityInput: (v) => {
        nextQuantity = v;
      },
      onUnitChange: () => {},
      onThresholdInput: () => {},
      onPlaceIdChange: () => {},
      onNoteInput: () => {},
      onSaveDetails: () => {},
      onArchive: () => {},
      onClose: () => {},
      onSelectPricePlace: () => {},
      onRemovePricePlace: () => {},
      onPriceAmountInput: () => {},
      onPriceQuantityInput: () => {},
      onPriceQuantityUnitChange: () => {},
      onPriceOfferChange: () => {},
      onSavePrice: () => {},
    });

    const nodes = collectNodes(tree);
    const qtyInput = nodes.find((n) => n.type === "input" && n.props.name === "quantity");
    expect(qtyInput).toBeDefined();
    expect(qtyInput!.props.maxLength).toBe(MAX_TEXT);
    expect(qtyInput!.props.value).toBe("500g");
    (qtyInput!.props.onInput as (e: { currentTarget: { value: string } }) => void)({
      currentTarget: { value: "2" },
    });
    expect(nextQuantity).toBe("2");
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
