/** @jsxImportSource preact */
import { describe, expect, test } from "bun:test";
import type { VNode } from "preact";
import { MAX_CENTS, homeView, priceKey } from "@tamia/domain";
import { formatDay, formatUnitPrice, inputToQuantity, localDay } from "../src/format.ts";
import {
  PriceFields,
  PriceFormError,
  previewPrice,
  priceFormError,
  submitPriceEntry,
} from "../src/components/price-form.tsx";
import { createMemoryServer, createStore, type Store } from "../src/store/index.ts";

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

describe("submitPriceEntry", () => {
  test("saves valid price, reports replacedPrevious false on first save and true on overwrite", () => {
    const { store, itemId } = setup();
    const a = addPlace(store, "Bottega Alfa");
    const item = store.getState().domain.items.get(itemId)!;

    const first = submitPriceEntry(store, {
      item,
      placeId: a.id,
      amount: "2,45",
      quantity: "500",
      quantityUnit: "g",
      offer: true,
    });
    expect(first.ok).toBe(true);
    if (first.ok) {
      expect(first.kind).toBe("price");
      expect(first.replacedPrevious).toBe(false);
      expect(first.events.length).toBeGreaterThan(0);
    }
    expect(priceOf(store, itemId, a.id)).toEqual({ cents: 490, observedOn: localDay(), offer: true });

    const second = submitPriceEntry(store, {
      item,
      placeId: a.id,
      amount: "4,20",
      quantity: "1",
      quantityUnit: "kg",
      offer: false,
    });
    expect(second.ok).toBe(true);
    if (second.ok) {
      expect(second.kind).toBe("price");
      expect(second.replacedPrevious).toBe(true);
      expect(second.events.length).toBeGreaterThan(0);
      expect(priceOf(store, itemId, a.id)).toEqual({ cents: 420, observedOn: localDay(), offer: false });

      const reverted = store.undo(second.events);
      expect(reverted.length).toBeGreaterThan(0);
      expect(priceOf(store, itemId, a.id)).toEqual({ cents: 490, observedOn: localDay(), offer: true });
    }
  });

  test("rejects missing place, invalid preview, blank price when availability is disallowed, and MAX_CENTS overflow", () => {
    const { store, itemId } = setup();
    const a = addPlace(store, "Bottega Alfa");
    const item = store.getState().domain.items.get(itemId)!;

    expect(
      submitPriceEntry(store, {
        item,
        placeId: "",
        amount: "2,00",
        quantity: "1",
        quantityUnit: "kg",
        offer: false,
      }),
    ).toEqual({ ok: false, error: "Seleziona un negozio." });

    const badAmount = submitPriceEntry(store, {
      item,
      placeId: a.id,
      amount: "abc",
      quantity: "1",
      quantityUnit: "kg",
      offer: false,
    });
    expect(badAmount.ok).toBe(false);
    if (!badAmount.ok) expect(badAmount.error).toContain("importo");

    expect(
      submitPriceEntry(store, {
        item,
        placeId: a.id,
        amount: "",
        quantity: "1",
        quantityUnit: "kg",
        offer: false,
      }),
    ).toEqual({ ok: false, error: "Scrivi prezzo e quantità." });

    expect(
      submitPriceEntry(store, {
        item,
        placeId: a.id,
        amount: "2,00",
        quantity: "",
        quantityUnit: "kg",
        offer: false,
      }),
    ).toEqual({ ok: false, error: "Scrivi prezzo e quantità." });

    const tooHigh = submitPriceEntry(store, {
      item,
      placeId: a.id,
      amount: String(MAX_CENTS / 100 + 1),
      quantity: "1",
      quantityUnit: "kg",
      offer: false,
    });
    expect(tooHigh.ok).toBe(false);
    expect(priceOf(store, itemId, a.id)).toBeUndefined();
  });

  test("falls back to availability when allowAvailabilityOnly is true and amount is blank", () => {
    const { store, itemId } = setup();
    const a = addPlace(store, "Bottega Alfa");
    const item = store.getState().domain.items.get(itemId)!;

    const created = submitPriceEntry(store, {
      item,
      placeId: a.id,
      amount: "  ",
      quantity: "1",
      quantityUnit: "kg",
      offer: false,
      allowAvailabilityOnly: true,
      alreadyLinked: false,
    });
    expect(created.ok).toBe(true);
    if (created.ok) {
      expect(created.kind).toBe("availability");
      expect(created.replacedPrevious).toBe(false);
      expect(created.events.length).toBeGreaterThan(0);
    }
    expect(store.getState().domain.available.has(priceKey(itemId, a.id))).toBe(true);

    const logBefore = store.getState().log.length;
    const noop = submitPriceEntry(store, {
      item,
      placeId: a.id,
      amount: "",
      quantity: "1",
      quantityUnit: "kg",
      offer: false,
      allowAvailabilityOnly: true,
      alreadyLinked: true,
    });
    expect(noop).toEqual({ ok: true, kind: "availability", events: [], replacedPrevious: false });
    expect(store.getState().log.length).toBe(logBefore);
  });
});

describe("priceFormError and PriceFormError", () => {
  test("preview error takes precedence over submit error", () => {
    const previewErr = previewPrice({ amount: "abc", quantity: "1", quantityUnit: "kg", itemUnit: "kg" });
    expect(priceFormError(previewErr, "Errore invio")).toBe(
      previewErr.kind === "error" ? previewErr.message : "",
    );
    expect(priceFormError({ kind: "none" }, "Errore invio")).toBe("Errore invio");
    expect(priceFormError({ kind: "ok", amountCents: 100, quantity: 1, unitCents: 100 }, null)).toBeNull();
  });

  test("PriceFormError renders alert paragraph only when an error is active", () => {
    const previewErr = previewPrice({ amount: "0", quantity: "1", quantityUnit: "kg", itemUnit: "kg" });
    const withPreviewErr = PriceFormError({ preview: previewErr, error: "Errore invio" });
    const nodes1 = collectNodes(withPreviewErr);
    expect(nodes1.length).toBe(1);
    expect(nodes1[0]!.type).toBe("p");
    expect(nodes1[0]!.props.role).toBe("alert");
    expect(nodes1[0]!.props.class).toBe("error");
    expect(textContent(withPreviewErr)).toBe("Il prezzo deve essere maggiore di zero");

    const withSubmitErr = PriceFormError({ preview: { kind: "none" }, error: "Seleziona un negozio." });
    expect(textContent(withSubmitErr)).toBe("Seleziona un negozio.");

    const empty = PriceFormError({ preview: { kind: "none" }, error: null });
    expect(empty).toBeNull();
  });
});

describe("PriceFields", () => {
  test("renders .qp-fields-grid with prefixed names, Quantità for multi-unit items, and forwards changes", () => {
    let nextAmount = "";
    let nextQuantity = "";
    let nextUnit = "";

    const tree = PriceFields({
      itemUnit: "kg",
      amount: "2,50",
      quantity: "500",
      quantityUnit: "g",
      onAmountInput: (v) => {
        nextAmount = v;
      },
      onQuantityInput: (v) => {
        nextQuantity = v;
      },
      onQuantityUnitChange: (u) => {
        nextUnit = u;
      },
      namePrefix: "qp",
      amountLabel: "Prezzo (€)",
      amountPlaceholder: "es. 3,49",
      autoFocus: true,
    });

    const nodes = collectNodes(tree);
    expect(nodes[0]!.props.class).toBe("qp-fields-grid");
    expect(textContent(tree)).toContain("Prezzo (€)");
    expect(textContent(tree)).toContain("Quantità");
    expect(textContent(tree)).toContain("Unità");

    const amountInput = nodes.find((n) => n.type === "input" && n.props.name === "qp-amount");
    const qtyInput = nodes.find((n) => n.type === "input" && n.props.name === "qp-quantity");
    const unitSelect = nodes.find((n) => n.type === "select" && n.props.name === "qp-unit");

    expect(amountInput).toBeDefined();
    expect(amountInput!.props.placeholder).toBe("es. 3,49");
    expect(amountInput!.props.autofocus).toBe(true);
    expect(qtyInput).toBeDefined();
    expect(unitSelect).toBeDefined();
    expect(unitSelect!.props.disabled).toBe(false);

    (amountInput!.props.onInput as (e: { currentTarget: { value: string } }) => void)({ currentTarget: { value: "3,10" } });
    (qtyInput!.props.onInput as (e: { currentTarget: { value: string } }) => void)({ currentTarget: { value: "250" } });
    (unitSelect!.props.onChange as (e: { currentTarget: { value: string } }) => void)({ currentTarget: { value: "kg" } });

    expect(nextAmount).toBe("3,10");
    expect(nextQuantity).toBe("250");
    expect(nextUnit).toBe("kg");
  });

  test("uses Pezzi label and disables unit select for piece items", () => {
    const tree = PriceFields({
      itemUnit: "piece",
      amount: "",
      quantity: "1",
      quantityUnit: "piece",
      onAmountInput: () => {},
      onQuantityInput: () => {},
      onQuantityUnitChange: () => {},
      namePrefix: "price",
      amountLabel: "Scaffale (€)",
      amountPlaceholder: "Facoltativo",
    });

    const nodes = collectNodes(tree);
    expect(textContent(tree)).toContain("Scaffale (€)");
    expect(textContent(tree)).toContain("Pezzi");

    const amountInput = nodes.find((n) => n.type === "input" && n.props.name === "price-amount");
    const unitSelect = nodes.find((n) => n.type === "select" && n.props.name === "price-unit");
    expect(amountInput).toBeDefined();
    expect(amountInput!.props.autofocus).toBeUndefined();
    expect(unitSelect).toBeDefined();
    expect(unitSelect!.props.disabled).toBe(true);
  });
});
