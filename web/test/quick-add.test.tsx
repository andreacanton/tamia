/** @jsxImportSource preact */
import { describe, expect, test } from "bun:test";
import type { VNode } from "preact";
import { MAX_CENTS, MAX_TEXT } from "@tamia/domain";
import { createMemoryPersistence, createStore, type Transport } from "../src/store/index.ts";
import {
  QuickAddPopover,
  quickAddMatches,
  reactivateQuickAddItem,
  submitQuickAdd,
} from "../src/components/quick-add.tsx";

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
    return textContent((vnode.props as { children?: unknown } | undefined)?.children);
  }
  return "";
}

describe("quickAddMatches", () => {
  test("sorts catalog items first and attaches lowest price across places", async () => {
    const store = createStore({ clientId: "c1", transport: noopTransport, persistence: createMemoryPersistence() });
    await store.start();

    store.dispatch({ type: "addPlace", name: "Supermercato Nord", kind: "store", radius: 100 });
    store.dispatch({ type: "addPlace", name: "Bottega Centro", kind: "store", radius: 100 });
    const places = [...store.getState().domain.places.values()];
    const north = places.find((p) => p.name === "Supermercato Nord")!;
    const center = places.find((p) => p.name === "Bottega Centro")!;

    store.dispatch({ type: "add", text: "Succo di mela" });
    store.dispatch({ type: "add", text: "Succo di pera" });
    const items = [...store.getState().domain.items.values()];
    const apple = items.find((i) => i.name === "Succo di mela")!;
    const pear = items.find((i) => i.name === "Succo di pera")!;

    // Archive apple juice to catalog, keep pear juice active
    store.dispatch({ type: "editItem", itemId: apple.id, fields: { unit: "l" } });
    store.dispatch({ type: "setState", itemId: apple.id, state: "catalog" });
    store.dispatch({ type: "setPrice", itemId: apple.id, placeId: north.id, amountCents: 240, quantity: 1, quantityUnit: "l", offer: false, observedOn: "2026-11-29" });
    store.dispatch({ type: "setPrice", itemId: apple.id, placeId: center.id, amountCents: 195, quantity: 1, quantityUnit: "l", offer: false, observedOn: "2026-11-29" });

    const matches = quickAddMatches(store.getState().domain, "Succo max 2,00");
    expect(matches.map((m) => m.item.name)).toEqual(["Succo di mela", "Succo di pera"]);
    expect(matches[0]!.bestPrice).toEqual({ placeName: "Bottega Centro", cents: 195 });
    expect(matches[1]!.bestPrice).toBeNull();
  });
});

describe("QuickAddPopover", () => {
  test("renders Riattiva for catalog items, Già in lista for active items, and Crea action", async () => {
    const store = createStore({ clientId: "c1", transport: noopTransport, persistence: createMemoryPersistence() });
    await store.start();

    store.dispatch({ type: "addPlace", name: "Mercato Sud", kind: "store", radius: 100 });
    const place = [...store.getState().domain.places.values()][0]!;

    store.dispatch({ type: "add", text: "Pane integrale" });
    store.dispatch({ type: "add", text: "Pane bianco" });
    const items = [...store.getState().domain.items.values()];
    const whole = items.find((i) => i.name === "Pane integrale")!;

    store.dispatch({ type: "editItem", itemId: whole.id, fields: { unit: "kg" } });
    store.dispatch({ type: "setState", itemId: whole.id, state: "catalog" });
    store.dispatch({ type: "setPrice", itemId: whole.id, placeId: place.id, amountCents: 320, quantity: 1, quantityUnit: "kg", offer: false, observedOn: "2026-11-29" });

    const matches = quickAddMatches(store.getState().domain, "Pane");
    let selectedId: string | null = null;
    let created = false;

    const tree = QuickAddPopover({
      text: "Pane",
      matches,
      showAll: false,
      onShowAll: () => {},
      onSelect: (item) => {
        selectedId = item.id;
      },
      onCreate: () => {
        created = true;
      },
    });

    const nodes = collectNodes(tree);
    const fullText = textContent(tree);
    expect(fullText).toContain("Nel catalogo");
    expect(fullText).toContain("Riattiva");
    expect(fullText).toContain("Già in lista");
    expect(fullText).toContain("Mercato Sud · 3,20 €/kg");
    expect(fullText).toContain("Nessun prezzo salvato");
    expect(fullText).toContain('Crea "Pane"');

    const firstItemBtn = nodes.find((n) => n.type === "button" && n.props.class === "popover-item");
    expect(firstItemBtn).toBeDefined();
    (firstItemBtn!.props.onClick as () => void)();
    expect(selectedId as string | null).toBe(whole.id);

    const createBtn = nodes.find((n) => n.type === "button" && n.props.class === "popover-create");
    expect(createBtn).toBeDefined();
    (createBtn!.props.onClick as () => void)();
    expect(created).toBe(true);
  });
});

describe("submitQuickAdd and reactivateQuickAddItem", () => {
  test("parses max X thresholds on submit and reactivates catalog items with undo", async () => {
    const store = createStore({ clientId: "c1", transport: noopTransport, persistence: createMemoryPersistence() });
    await store.start();

    const err = submitQuickAdd(store, "Biscotti secchi max 2,50");
    expect(err).toBeNull();
    const item = [...store.getState().domain.items.values()][0]!;
    expect(item.name).toBe("Biscotti secchi");
    expect(item.threshold).toBe(250);
    expect(item.state).toBe("needed");

    store.dispatch({ type: "setState", itemId: item.id, state: "catalog" });
    let offeredLabel = "";
    const ok = reactivateQuickAddItem(store, store.getState().domain.items.get(item.id)!, (label) => {
      offeredLabel = label;
    });
    expect(ok).toBeNull();
    expect(store.getState().domain.items.get(item.id)!.state).toBe("needed");
    expect(offeredLabel).toContain("Biscotti secchi");
  });

  test("reactivates a catalog item with trailing quantity and includes it in undo", async () => {
    const store = createStore({ clientId: "c1", transport: noopTransport, persistence: createMemoryPersistence() });
    await store.start();

    store.dispatch({ type: "add", text: "Farina integrale" });
    const item = [...store.getState().domain.items.values()][0]!;
    store.dispatch({ type: "setState", itemId: item.id, state: "catalog" });

    let undoEvents: Parameters<typeof store.undo>[0] | null = null;
    const err = reactivateQuickAddItem(
      store,
      store.getState().domain.items.get(item.id)!,
      (_label, events) => {
        undoEvents = events;
      },
      "Farina integrale 2",
    );
    expect(err).toBeNull();
    const reactivated = store.getState().domain.items.get(item.id)!;
    expect(reactivated.state).toBe("needed");
    expect(reactivated.quantity).toBe("2");

    expect(undoEvents).not.toBeNull();
    store.undo(undoEvents!);
    const undone = store.getState().domain.items.get(item.id)!;
    expect(undone.state).toBe("catalog");
    expect(undone.quantity).toBeNull();
  });

  test("rejects over-long trailing quantity without changing state and dispatches atomically", async () => {
    const store = createStore({ clientId: "c1", transport: noopTransport, persistence: createMemoryPersistence() });
    await store.start();

    store.dispatch({ type: "add", text: "Farina integrale" });
    const item = [...store.getState().domain.items.values()][0]!;
    store.dispatch({ type: "setState", itemId: item.id, state: "catalog" });

    const countBefore = store.getState().dispatchCount;
    const tooLong = `Farina integrale ${"9".repeat(501)}`;
    const err = reactivateQuickAddItem(store, store.getState().domain.items.get(item.id)!, () => {}, tooLong);
    expect(err).not.toBeNull();
    expect(store.getState().domain.items.get(item.id)!.state).toBe("catalog");
    expect(store.getState().dispatchCount).toBe(countBefore);

    const ok = reactivateQuickAddItem(store, store.getState().domain.items.get(item.id)!, () => {}, "Farina integrale 3");
    expect(ok).toBeNull();
    expect(store.getState().dispatchCount).toBe(countBefore + 1);
  });

  test("submitQuickAdd surfaces domain errors for over-long names and over-max thresholds", async () => {
    const store = createStore({ clientId: "c1", transport: noopTransport, persistence: createMemoryPersistence() });
    await store.start();

    expect(submitQuickAdd(store, "a".repeat(MAX_TEXT + 1))).not.toBeNull();
    expect(submitQuickAdd(store, `Riso max ${MAX_CENTS / 100 + 1}`)).not.toBeNull();
    expect(store.getState().domain.items.size).toBe(0);
  });
});
