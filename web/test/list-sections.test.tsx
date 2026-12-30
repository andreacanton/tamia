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
    dueOn: null,
    repeat: null,
    noticeDays: 0,
    doneOn: null,
    reminderSince: null,
    track: null,
    expiryNoticeDays: 3,
    stockMin: null,
    shelfDays: null,
    putAwayAt: null,
    boughtExpiry: null, boughtPieces: null,
    lots: [],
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
        prices: [],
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

  test("in Store mode counts show from 2 up as \"× N\" and free text as is, with no stepper", () => {
    const tree = NeededSection({
      rows: [
        { item: makeItem({ id: "q1", name: "Pasta corta", quantity: "x3" }), price: null },
        { item: makeItem({ id: "q2", name: "Uova", quantity: "1" }), price: null },
        { item: makeItem({ id: "q3", name: "Farro", quantity: "500 g" }), price: null },
      ],
      emptyMessage: "-",
      storeMode: true,
      onPriceClick: () => {},
      onCheck: () => {},
      onOpen: () => {},
    });
    expect(textContent(tree)).toContain("× 3");
    expect(textContent(tree)).not.toContain("× 1");
    expect(textContent(tree)).toContain("500 g");
    expect(collectNodes(tree).some((n) => /quantità|uno in/i.test(String(n.props["aria-label"] ?? "")))).toBe(false);
  });

  test("on Home rows change the quantity and have no check; a swipe either way archives", () => {
    const steps: [string, number][] = [];
    const opened: string[] = [];
    const row = (id: string, quantity: string | null) => ({ item: makeItem({ id, name: id, quantity }), place: null, price: null });
    const tree = NeededSection({
      rows: [row("uno", null), row("due", "2"), row("tornato", null), row("testo", "500 g")],
      emptyMessage: "-",
      onOpen: (id) => opened.push(id),
      stepper: { stepped: new Set(["tornato"]), onStep: (id, delta) => steps.push([id, delta]) },
      watchlist: { rows: [{ ...row("guarda", null), item: makeItem({ id: "guarda", name: "guarda", state: "watchlist" }) }] },
    });
    const nodes = collectNodes(tree).flatMap((n) => (typeof n.type === "function" ? collectNodes((n.type as (p: unknown) => unknown)(n.props)) : [n]));
    const button = (label: string) => nodes.find((n) => n.type === "button" && n.props["aria-label"] === label);
    expect(nodes.some((n) => n.props.type === "checkbox" || n.props.role === "checkbox")).toBe(false);
    expect(nodes.filter((n) => n.type === "li").map((n) => n.props["data-swipe"])).toEqual(Array(5).fill("archive"));

    // "−" is there from 2 up, or once stepped, when at 1 it is disabled.
    expect(button("Uno in meno di uno")).toBeUndefined();
    expect(button("Uno in meno di due")!.props.disabled).toBe(false);
    expect(button("Uno in meno di tornato")!.props.disabled).toBe(true);
    (button("Uno in più di uno")!.props.onClick as () => void)();
    (button("Uno in meno di due")!.props.onClick as () => void)();
    expect(steps).toEqual([["uno", 1], ["due", -1]]);

    expect(button("Uno in più di testo")).toBeUndefined();
    (button("Quantità di testo: 500 g")!.props.onClick as () => void)();
    expect(opened).toEqual(["testo"]);
    expect(button("Uno in più di guarda")).toBeUndefined();
  });

  test("a row has one meta line, with the price in it on Home", () => {
    const rows: HomeRow[] = [
      { item: makeItem({ id: "m1", name: "Latte", note: "Fresco", quantity: "2" }), place: samplePlace, price: { cents: 129, observedOn: "2026-11-29" } },
      { item: makeItem({ id: "m2", name: "Detersivo", note: "Ricarica" }), place: samplePlace, price: null },
    ];
    const nodes = collectNodes(NeededSection({ rows, emptyMessage: "-", onCheck: () => {}, onOpen: () => {} }));
    const cards = nodes.filter((n) => n.type === "li");
    expect(textContent(cards[0]!)).toContain("Bottega Alfa1,29 €/kg · Fresco");
    expect(collectNodes(cards[1]!).some((n) => n.props.class === "item-side")).toBe(false);
    expect(collectNodes(cards[1]!).some((n) => n.props.class === "store-price-btn")).toBe(false);
  });
});

describe("what is left at home on the rows to buy", () => {
  const counted = (id: string, pieces: number, extra: Partial<Item> = {}) => ({
    item: makeItem({ id, name: id, note: "Nota", track: "count", lots: [{ expiresOn: null, pieces }], ...extra }),
    place: null,
    price: null,
  });
  const rows = [counted("a", 1), counted("b", 3, { note: "", quantity: "2" }), counted("c", 0), counted("d", 4, { track: "expiry" })];
  const watched = [counted("w", 2, { state: "watchlist" })];
  const base = { emptyMessage: "-", onCheck: () => {}, onOpen: () => {} };
  const metas = (...trees: unknown[]) =>
    collectNodes(trees)
      .filter((n) => n.type === "li")
      .map((li) => textContent(collectNodes(li).find((n) => n.props.class === "item-meta")));

  test("is on the meta line of counted items on Home, apart from the quantity to buy", () => {
    expect(metas(NeededSection({ ...base, rows, watchlist: { rows: watched, onCheck: () => {} } }))).toEqual(["Ne resta 1 · Nota", "Ne restano 3", "Finito · Nota", "Nota", "Ne restano 2"]);
  });

  test("stands next to the brand of the price shown", () => {
    const priced = { ...counted("a", 1), price: { cents: 250, observedOn: "2026-03-01", brand: "Marca A" } };
    expect(metas(NeededSection({ ...base, rows: [priced] }))).toEqual(["Ne resta 1 · 2,50 €/kg · Marca A · Nota"]);
  });

  test("is not in Store mode", () => {
    const store = { storeMode: true, onPriceClick: () => {} };
    const shown = metas(NeededSection({ ...base, ...store, rows }), WatchlistSection({ ...base, ...store, rows: watched }));
    expect(shown.join()).not.toMatch(/Ne rest|Finito/);
  });
});

describe("WatchlistSection", () => {
  test("renders watchlist cards with the threshold as reference only", () => {
    let checkedId = "";
    const rows: StoreRow[] = [
      {
        item: makeItem({ id: "w1", name: "Olio extra", state: "watchlist", unit: "l", threshold: 800 }),
        price: { cents: 690, observedOn: "2026-11-29" },
        prices: [{ cents: 690, observedOn: "2026-11-29" }],
        missingPrice: false,
      },
      {
        item: makeItem({ id: "w2", name: "Caffè macinato", state: "watchlist", unit: "kg", threshold: 1200 }),
        price: null,
        prices: [],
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

describe("NeededSection with watchlist rows (Home)", () => {
  const watched = (id: string, name: string) => ({ item: makeItem({ id, name, state: "watchlist" }), place: null, price: null });

  test("lists them after the needed rows, under one heading that counts only the needed ones", () => {
    const checked: string[] = [];
    const opened: string[] = [];
    const tree = NeededSection({
      rows: [{ item: makeItem({ id: "n1", name: "Pane" }), place: null, price: null }],
      emptyMessage: "-",
      onCheck: () => {},
      onOpen: (id) => opened.push(id),
      dragHandleProps: (i) => ({ class: "drag-handle", title: `needed ${i}` }),
      watchlist: {
        rows: [watched("w1", "Olio"), watched("w2", "Aceto")],
        onCheck: (r) => checked.push(r.item.id),
        dragHandleProps: (i) => ({ class: "drag-handle", title: `watchlist ${i}` }),
      },
    });
    const nodes = collectNodes(tree);
    expect(textContent(tree)).not.toContain("Da tenere d'occhio");
    expect(nodes.filter((n) => n.type === "ul")).toHaveLength(1);
    expect(nodes.filter((n) => n.type === "li").map((n) => n.props["data-item-id"])).toEqual(["n1", "w1", "w2"]);
    expect(textContent(nodes.find((n) => String(n.props.class).startsWith("section-count")))).toBe("1");
    // Each kind of row is reordered among its own: the indexes restart.
    expect(nodes.flatMap((n) => (n.type === "button" && n.props.class === "drag-handle" ? [n.props.title] : []))).toEqual(["needed 0", "watchlist 0", "watchlist 1"]);

    (nodes.find((n) => n.props.role === "checkbox" && n.props["aria-label"] === "Spunta Olio")!.props.onClick as () => void)();
    (nodes.find((n) => n.type === "button" && textContent(n) === "Aceto")!.props.onClick as () => void)();
    expect(checked).toEqual(["w1"]);
    expect(opened).toEqual(["w2"]);
  });

  test("shows the empty card only when there are neither needed nor watchlist rows", () => {
    const card = (rows: ReturnType<typeof watched>[]) =>
      collectNodes(
        NeededSection({ rows: [], emptyMessage: "Tutto preso!", onCheck: () => {}, onOpen: () => {}, watchlist: { rows, onCheck: () => {} } }),
      ).some((n) => n.props.class === "empty-card");
    expect(card([])).toBe(true);
    expect(card([watched("w1", "Olio")])).toBe(false);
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
      title: "Da ricordare",
      rows,
      today: "2026-12-28",
      onCheck: () => {},
      onOpen: () => {},
      dragRowProps: () => ({}),
      dragHandleProps: () => ({ class: "drag-handle" }),
    });
    const homeNodes = collectNodes(homeTree);
    expect(textContent(homeTree)).toContain("Da ricordare");
    expect(textContent(homeTree)).toContain("Bottega Alfa");
    expect(textContent(homeTree)).toContain("Formato grande");
    expect(homeNodes.some((n) => n.type === "button" && n.props["aria-label"] === "Trascina Sacchetti compost")).toBe(true);

    const storeTree = RemindersSection({
      title: "Memo",
      rows: [{ item: rows[0]!.item, place: null, price: null }],
      today: "2026-12-28",
      onCheck: () => {},
      onOpen: () => {},
    });
    const storeNodes = collectNodes(storeTree);
    expect(textContent(storeTree)).toContain("Memo");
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
