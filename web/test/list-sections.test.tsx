/** @jsxImportSource preact */
import { describe, expect, test } from "bun:test";
import type { VNode } from "preact";
import type { HomeRow, Item, Place, StoreRow, WatchRow } from "@tamia/domain";
import {
  ElsewhereSection,
  FloatingUndoToast,
  NeededSection,
  RemindersSection,
  WatchlistSection,
} from "../src/components/list-sections.tsx";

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

function makeItem(overrides: Partial<Item> = {}): Item {
  return {
    id: "i1",
    name: "Farina integrale",
    brand: "Molino Verde",
    note: "Tipo 2",
    quantity: null,
    unit: "kg",
    state: "needed",
    placeId: "p1",
    threshold: null,
    boughtAt: null,
    reminderOrder: null,
    ...overrides,
  };
}

const samplePlace: Place = {
  id: "p1",
  name: "Bottega Alfa",
  kind: "store",
  radius: 120,
  position: null,
  favorite: false,
};

describe("NeededSection", () => {
  test("renders Da comprare section with home place/price pill and check/open actions", () => {
    let checkedId = "";
    let openedId = "";
    const rows: HomeRow[] = [
      {
        item: makeItem(),
        place: samplePlace,
        price: { cents: 245, observedOn: "2026-11-29", offer: false },
      },
    ];

    const tree = NeededSection({
      rows,
      emptyMessage: "Niente da comprare.",
      onCheck: (r) => {
        checkedId = r.item.id;
      },
      onOpen: (id) => {
        openedId = id;
      },
    });

    const nodes = collectNodes(tree);
    expect(textContent(tree)).toContain("Da comprare");
    expect(textContent(tree)).toContain("1");
    expect(textContent(tree)).toContain("Farina integrale");
    expect(textContent(tree)).toContain("Molino Verde · Tipo 2");
    expect(textContent(tree)).toContain("Bottega Alfa");
    expect(textContent(tree)).toContain("2,45 €/kg");

    const checkbox = nodes.find((n) => n.type === "input" && n.props.type === "checkbox");
    expect(checkbox).toBeDefined();
    (checkbox!.props.onChange as () => void)();
    expect(checkedId).toBe("i1");

    const openBtn = nodes.find((n) => n.type === "button" && textContent(n).includes("Farina integrale"));
    expect(openBtn).toBeDefined();
    (openBtn!.props.onClick as () => void)();
    expect(openedId).toBe("i1");

    const dragBtn = nodes.find((n) => n.type === "button" && String(n.props["aria-label"] ?? "").startsWith("Trascina"));
    expect(dragBtn).toBeUndefined();
  });

  test("renders store mode missing price action and drag handle when drag props are provided", () => {
    let priceClickedId = "";
    const rows: StoreRow[] = [
      {
        item: makeItem({ id: "i2", name: "Riso Arborio", brand: null, note: undefined }),
        price: null,
        missingPrice: true,
      },
    ];

    const tree = NeededSection({
      rows,
      emptyMessage: "Niente da comprare qui.",
      storeMode: true,
      onCheck: () => {},
      onOpen: () => {},
      onPriceClick: (item) => {
        priceClickedId = item.id;
      },
      dragRowProps: () => ({}),
      dragHandleProps: () => ({ class: "drag-handle" }),
    });

    const nodes = collectNodes(tree);
    expect(textContent(tree)).toContain("Ordine percorso");

    const priceBtn = nodes.find((n) => n.type === "button" && n.props["aria-label"] === "Prezzo mancante Riso Arborio");
    expect(priceBtn).toBeDefined();
    expect(textContent(priceBtn)).toContain("+ Prezzo");
    (priceBtn!.props.onClick as () => void)();
    expect(priceClickedId).toBe("i2");

    const dragBtn = nodes.find((n) => n.type === "button" && n.props["aria-label"] === "Trascina Riso Arborio");
    expect(dragBtn).toBeDefined();
  });

  test("displays non-null item quantity in home and store mode", () => {
    const homeTree = NeededSection({
      rows: [{ item: makeItem({ id: "q1", name: "Latte fresco", quantity: "2" }), place: samplePlace, price: null }],
      emptyMessage: "Niente da comprare.",
      onCheck: () => {},
      onOpen: () => {},
    });
    expect(textContent(homeTree)).toContain("2");

    const storeTree = NeededSection({
      rows: [{ item: makeItem({ id: "q2", name: "Pasta corta", quantity: "500g" }), price: null }],
      emptyMessage: "Niente da comprare qui.",
      storeMode: true,
      onCheck: () => {},
      onOpen: () => {},
    });
    expect(textContent(storeTree)).toContain("500g");
  });

  test("steps positive integer and null quantities and hides stepper for non-numeric quantities", () => {
    const changes: Array<{ id: string; quantity: string | null }> = [];
    const rows: HomeRow[] = [
      { item: makeItem({ id: "s1", name: "Uova", quantity: null }), place: null, price: null },
      { item: makeItem({ id: "s2", name: "Yogurt", quantity: "2" }), place: null, price: null },
      { item: makeItem({ id: "s3", name: "Mele", quantity: "3" }), place: null, price: null },
      { item: makeItem({ id: "s4", name: "Farro", quantity: "500g" }), place: null, price: null },
      { item: makeItem({ id: "s5", name: "Sale", quantity: "0" }), place: null, price: null },
    ];

    const tree = NeededSection({
      rows,
      emptyMessage: "Niente da comprare.",
      onCheck: () => {},
      onOpen: () => {},
      onQuantityChange: (item, quantity) => {
        changes.push({ id: item.id, quantity });
      },
    });

    const nodes = collectNodes(tree);
    const findGroup = (name: string) =>
      nodes.find((n) => n.type === "div" && n.props.role === "group" && n.props["aria-label"] === `Quantità ${name}`);
    const findGroupBtn = (name: string, label: string) => {
      const group = findGroup(name);
      if (!group) return undefined;
      return collectNodes(group).find((n) => n.type === "button" && n.props["aria-label"] === label);
    };

    const eggsDec = findGroupBtn("Uova", "Diminuisci quantità");
    const eggsInc = findGroupBtn("Uova", "Aumenta quantità");
    expect(eggsDec).toBeDefined();
    expect(eggsDec!.props.disabled).toBe(true);
    expect(eggsInc).toBeDefined();
    (eggsInc!.props.onClick as () => void)();

    const yogurtDec = findGroupBtn("Yogurt", "Diminuisci quantità");
    expect(yogurtDec).toBeDefined();
    expect(yogurtDec!.props.disabled).toBe(false);
    (yogurtDec!.props.onClick as () => void)();

    const applesDec = findGroupBtn("Mele", "Diminuisci quantità");
    expect(applesDec).toBeDefined();
    (applesDec!.props.onClick as () => void)();

    expect(changes).toEqual([
      { id: "s1", quantity: "2" },
      { id: "s2", quantity: null },
      { id: "s3", quantity: "2" },
    ]);

    expect(findGroup("Farro")).toBeUndefined();
    expect(textContent(tree)).toContain("500g");

    expect(findGroup("Sale")).toBeUndefined();
    expect(textContent(tree)).toContain("0");
  });

  test("stepper button aria-labels omit the item name so button name queries match only the item", () => {
    const rows: HomeRow[] = [
      { item: makeItem({ id: "b1", name: "Olio di prova", quantity: null }), place: null, price: null },
    ];
    const tree = NeededSection({
      rows,
      emptyMessage: "Niente da comprare.",
      onCheck: () => {},
      onOpen: () => {},
      onQuantityChange: () => {},
    });

    const buttons = collectNodes(tree).filter((n) => n.type === "button");
    const matchingItemName = buttons.filter((n) => {
      const label = String(n.props["aria-label"] ?? "");
      const text = textContent(n);
      return label.toLowerCase().includes("olio di prova") || text.toLowerCase().includes("olio di prova");
    });
    expect(matchingItemName).toHaveLength(1);
    expect(matchingItemName[0]!.props.class).toBe("item-main name");
  });
});

describe("WatchlistSection", () => {
  test("renders amber watchlist cards and highlights items below threshold", () => {
    let checkedId = "";
    const rows: WatchRow[] = [
      {
        item: makeItem({ id: "w1", name: "Olio extra", state: "watchlist", unit: "l", threshold: 800 }),
        price: { cents: 690, observedOn: "2026-11-29", offer: true },
        missingPrice: false,
        belowThreshold: true,
      },
      {
        item: makeItem({ id: "w2", name: "Caffè macinato", state: "watchlist", unit: "kg", threshold: 1200 }),
        price: null,
        missingPrice: true,
        belowThreshold: false,
      },
    ];

    const tree = WatchlistSection({
      rows,
      storeMode: true,
      onCheck: (r) => {
        checkedId = r.item.id;
      },
      onOpen: () => {},
      onPriceClick: () => {},
    });

    const nodes = collectNodes(tree);
    expect(textContent(tree)).toContain("Da tenere d'occhio");
    expect(textContent(tree)).toContain("Solo se conviene");
    expect(textContent(tree)).toContain("Sotto soglia!");
    expect(textContent(tree)).toContain("max 8,00 €/l");
    expect(textContent(tree)).toContain("6,90 €/l");
    expect(textContent(tree)).toContain("+ Prezzo");

    const cards = nodes.filter((n) => n.type === "li");
    expect(String(cards[0]?.props.class)).toContain("item-card--watchlist");
    expect(String(cards[0]?.props.class)).toContain("is-below");

    const checkBtn = nodes.find((n) => n.type === "button" && n.props.role === "checkbox" && n.props["aria-label"] === "Spunta Olio extra");
    expect(checkBtn).toBeDefined();
    (checkBtn!.props.onClick as () => void)();
    expect(checkedId).toBe("w1");
  });
});

describe("RemindersSection", () => {
  test("renders indigo reminders with drag handle in home mode and without handle in store mode", () => {
    const rows: HomeRow[] = [
      {
        item: makeItem({ id: "r1", name: "Sacchetti compost", state: "reminder", brand: null, note: "Formato grande" }),
        place: samplePlace,
        price: null,
      },
    ];

    const homeTree = RemindersSection({
      rows,
      onCheck: () => {},
      onOpen: () => {},
      dragRowProps: () => ({}),
      dragHandleProps: () => ({ class: "drag-handle" }),
    });
    const homeNodes = collectNodes(homeTree);
    expect(textContent(homeTree)).toContain("Promemoria");
    expect(textContent(homeTree)).toContain("Bottega Alfa");
    expect(textContent(homeTree)).toContain("Formato grande");
    expect(homeNodes.some((n) => n.type === "button" && n.props["aria-label"] === "Trascina Sacchetti compost")).toBe(true);

    const storeTree = RemindersSection({
      rows: [{ item: rows[0]!.item, place: null, price: null }],
      storeMode: true,
      onCheck: () => {},
      onOpen: () => {},
    });
    const storeNodes = collectNodes(storeTree);
    expect(textContent(storeTree)).toContain("Filtrati per luogo");
    expect(storeNodes.some((n) => n.type === "button" && String(n.props["aria-label"] ?? "").startsWith("Trascina"))).toBe(false);
  });
});

describe("ElsewhereSection", () => {
  test("returns null when empty and renders collapsible details when populated", () => {
    expect(ElsewhereSection({ rows: [] })).toBeNull();

    const tree = ElsewhereSection({
      rows: [{ item: makeItem({ id: "e1", name: "Pane di segale" }), place: samplePlace }],
    });
    const nodes = collectNodes(tree);
    expect(nodes.some((n) => n.type === "details" && String(n.props.class).includes("elsewhere"))).toBe(true);
    expect(textContent(tree)).toContain("Per altri luoghi");
    expect(textContent(tree)).toContain("Pane di segale");
    expect(textContent(tree)).toContain("Bottega Alfa");
  });
});

describe("FloatingUndoToast", () => {
  test("renders floating status toast above quick-add bar and calls onUndo", () => {
    expect(FloatingUndoToast({ toast: null, onUndo: () => {} })).toBeNull();

    let undone = false;
    const tree = FloatingUndoToast({
      toast: { label: "Spuntato: Farina integrale", events: [], at: 1 },
      onUndo: () => {
        undone = true;
      },
    });
    const nodes = collectNodes(tree);
    const status = nodes.find((n) => n.props.role === "status");
    expect(status).toBeDefined();
    expect(textContent(status)).toContain("Spuntato: Farina integrale");

    const undoBtn = nodes.find((n) => n.type === "button" && textContent(n).trim() === "Annulla");
    expect(undoBtn).toBeDefined();
    (undoBtn!.props.onClick as () => void)();
    expect(undone).toBe(true);
  });
});
