/** @jsxImportSource preact */
import { describe, expect, test } from "bun:test";
import { collectNodes, textContent } from "./vnode.ts";
import type { HomeRow, Item, Place, StoreRow } from "@tamia/domain";
import {
  ElsewhereSection,
  FloatingUndoToast,
  NeededSection,
  RemindersSection,
  WatchlistSection,
} from "../src/components/list-sections.tsx";

function makeItem(overrides: Partial<Item> = {}): Item {
  return {
    id: "i1",
    name: "Farina integrale",
    note: "Molino Verde · Tipo 2",
    quantity: null,
    unit: "kg",
    state: "needed",
    placeId: "p1",
    threshold: null,
    boughtAt: null,
    homeOrder: null,
    reminderOrder: null,
    checkPlace: null,
    ...overrides,
  };
}

const samplePlace: Place = {
  id: "p1",
  name: "Bottega Alfa",
 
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
        price: { cents: 245, observedOn: "2026-11-29" },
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
        item: makeItem({ id: "i2", name: "Riso Arborio", note: undefined }),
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
    expect(textContent(priceBtn)).toContain("+ prezzo");
    (priceBtn!.props.onClick as () => void)();
    expect(priceClickedId).toBe("i2");

    const dragBtn = nodes.find((n) => n.type === "button" && n.props["aria-label"] === "Trascina Riso Arborio");
    expect(dragBtn).toBeDefined();
  });

  test("shows counts from 2 up as \"× N\" and free text as is, without a stepper", () => {
    const homeTree = NeededSection({
      rows: [
        { item: makeItem({ id: "q1", name: "Latte fresco", quantity: "2" }), place: samplePlace, price: null },
        { item: makeItem({ id: "q3", name: "Uova bio", quantity: "1" }), place: samplePlace, price: null },
      ],
      emptyMessage: "Niente da comprare.",
      onCheck: () => {},
      onOpen: () => {},
    });
    const badges = collectNodes(homeTree).filter((n) => n.props.class === "qty-badge");
    expect(badges.map(textContent)).toEqual(["× 2"]);

    const storeTree = NeededSection({
      rows: [{ item: makeItem({ id: "q2", name: "Pasta corta", quantity: "x3" }), price: null }],
      emptyMessage: "Niente da comprare qui.",
      storeMode: true,
      onCheck: () => {},
      onOpen: () => {},
    });
    expect(textContent(storeTree)).toContain("× 3");

    const textTree = NeededSection({
      rows: [{ item: makeItem({ id: "q4", name: "Farro", quantity: "500 g" }), price: null }],
      emptyMessage: "Niente da comprare.",
      onCheck: () => {},
      onOpen: () => {},
    });
    expect(textContent(textTree)).toContain("500 g");
  });

  test("rows have no quantity stepper, on Home or in Store mode", () => {
    const rows: HomeRow[] = [
      { item: makeItem({ id: "s1", name: "Uova", quantity: "2" }), place: null, price: null },
      { item: makeItem({ id: "s2", name: "Farro", quantity: "500 g" }), place: null, price: null },
    ];
    for (const tree of [
      NeededSection({ rows, emptyMessage: "-", onCheck: () => {}, onOpen: () => {} }),
      NeededSection({ rows, emptyMessage: "-", storeMode: true, onPriceClick: () => {}, onCheck: () => {}, onOpen: () => {} }),
    ]) {
      const labels = collectNodes(tree).map((n) => String(n.props["aria-label"] ?? ""));
      expect(labels.some((l) => /quantità/i.test(l))).toBe(false);
    }
  });

  test("a row has one meta line, the price on the right and nothing in its place without a price on Home", () => {
    const rows: HomeRow[] = [
      { item: makeItem({ id: "m1", name: "Latte", note: "Fresco", quantity: "2" }), place: samplePlace, price: { cents: 129, observedOn: "2026-11-29" } },
      { item: makeItem({ id: "m2", name: "Detersivo", note: "Ricarica" }), place: samplePlace, price: null },
    ];
    const nodes = collectNodes(NeededSection({ rows, emptyMessage: "-", onCheck: () => {}, onOpen: () => {} }));
    const cards = nodes.filter((n) => n.type === "li");
    expect(textContent(cards[0]!)).toContain("Bottega AlfaFresco");
    expect(textContent(cards[0]!)).toContain("1,29 €/kg");
    expect(collectNodes(cards[1]!).some((n) => n.props.class === "item-side")).toBe(false);
    expect(collectNodes(cards[1]!).some((n) => n.props.class === "store-price-btn")).toBe(false);
  });
});

describe("WatchlistSection", () => {
  test("renders watchlist cards with the threshold as reference only", () => {
    let checkedId = "";
    const rows: StoreRow[] = [
      {
        item: makeItem({ id: "w1", name: "Olio extra", state: "watchlist", unit: "l", threshold: 800 }),
        price: { cents: 690, observedOn: "2026-11-29" },
        missingPrice: false,
      },
      {
        item: makeItem({ id: "w2", name: "Caffè macinato", state: "watchlist", unit: "kg", threshold: 1200 }),
        price: null,
        missingPrice: true,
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
    expect(textContent(tree)).toContain("max 8,00 €");
    expect(textContent(tree)).not.toContain("Sotto soglia");
    expect(textContent(tree)).not.toContain("max 8,00 €/l");
    expect(textContent(tree)).toContain("6,90 €/l");
    expect(textContent(tree)).toContain("+ prezzo");

    const checkBtn = nodes.find((n) => n.type === "button" && n.props.role === "checkbox" && n.props["aria-label"] === "Spunta Olio extra");
    expect(checkBtn).toBeDefined();
    (checkBtn!.props.onClick as () => void)();
    expect(checkedId).toBe("w1");
  });
  test("on Home shows price and \"max X €\" with no badge, nothing when there is no price, and drag handles", () => {
    const rows: (HomeRow)[] = [
      {
        item: makeItem({ id: "w1", name: "Olio extra", state: "watchlist", unit: "l", threshold: 900 }),
        place: samplePlace,
        price: { cents: 850, observedOn: "2026-11-29" },
      },
      {
        item: makeItem({ id: "w2", name: "Caffè macinato", state: "watchlist", unit: "kg", threshold: 1200, placeId: null }),
        place: null,
        price: null,
      },
    ];
    const tree = WatchlistSection({
      rows,
      onCheck: () => {},
      onOpen: () => {},
      dragRowProps: () => ({}),
      dragHandleProps: () => ({ class: "drag-handle" }),
    });
    const nodes = collectNodes(tree);
    const cards = nodes.filter((n) => n.type === "li");
    const first = textContent(cards[0]!);
    expect(first).toContain("8,50 €/l");
    expect(first).toContain("max 9,00 €");
    expect(first).not.toContain("max 9,00 €/l");
    expect(first).not.toContain("Sotto soglia!");
    expect(first).not.toContain("offerta");
    expect(String(cards[0]!.props.class)).not.toContain("is-below");
    expect(textContent(cards[1]!)).toBe("Caffè macinatomax 12,00 €");
    expect(nodes.some((n) => n.type === "span" && n.props.class === "item-max")).toBe(true);
    for (const name of ["Olio extra", "Caffè macinato"])
      expect(nodes.some((n) => n.type === "button" && n.props["aria-label"] === `Trascina ${name}`)).toBe(true);
  });
});

describe("RemindersSection", () => {
  test("renders reminders with drag handle in home mode and without handle in store mode", () => {
    const rows: HomeRow[] = [
      {
        item: makeItem({ id: "r1", name: "Sacchetti compost", state: "reminder", note: "Formato grande" }),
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
      onCheck: () => {},
      onOpen: () => {},
    });
    const storeNodes = collectNodes(storeTree);
    expect(textContent(storeTree)).toContain("Sacchetti compost");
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
  test("renders the status toast with Annulla and calls onUndo", () => {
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
