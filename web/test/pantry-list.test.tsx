/** @jsxImportSource preact */
import { describe, expect, test } from "bun:test";
import { lotKey, lotsOf, nextExpiry, pantryView, piecesLeft, type Item, type ItemEdit, type PantryRow } from "@tamia/domain";
import { ChooseLotsSheet, ConsumeBar, HomePantrySection, PantryList, whenLabel, type PantryRowControls } from "../src/components/pantry-list.tsx";
import { Toast } from "../src/components/toast.tsx";
import { stockLabel } from "../src/format.ts";
import { pantryActions } from "../src/pantry-actions.ts";
import {
  consumeItems,
  pruneSelection,
  selectedPieces,
  selectFirst,
  setLotPieces,
  setSelectedPieces,
  toggleSelected,
  type PantrySelection,
} from "../src/pantry-selection.ts";
import { createMemoryPersistence, createStore, type Transport } from "../src/store/index.ts";
import type { ToastAction } from "../src/use-undo-toast.ts";
import { collectNodes, textContent } from "./vnode.ts";

const today = "2026-12-28";
const noop = () => {};
const controls: PantryRowControls = { today: "2026-12-28", selection: new Map(), onSelect: noop, onChoose: noop, onStock: noop, onOpen: noop, onRebuy: noop };

const noopTransport: Transport = {
  push: async () => {},
  pull: async () => ({ events: [], seq: 0, more: false }),
};

function setup() {
  const store = createStore({ clientId: "c1", transport: noopTransport, persistence: createMemoryPersistence() });
  const item = (id: string) => store.getState().domain.items.get(id)!;
  /** An item in catalog with these pantry fields. */
  const stored = (name: string, fields: ItemEdit) => {
    const id = store.dispatch({ type: "add", text: name })[0]!.entityId;
    store.dispatch({ type: "editItem", itemId: id, fields: { state: "catalog", ...fields } });
    return id;
  };
  const view = () => pantryView(store.getState().domain, today);
  const rows = () => [...view().toConsume, ...view().stock, ...view().later];
  const offers: { label: string; events: number; action?: ToastAction; undo(): void }[] = [];
  const actions = pantryActions(store, (action) => void action(), (label, events, action) =>
    offers.push({ label, events: events.length, action, undo: () => void store.undo(events) }),
  );
  return { store, item, stored, view, rows, actions, offers };
}

const selection = (...entries: [string, number][]): PantrySelection => new Map(entries);
const DAY = "2026-12-30";

describe("pantry selection", () => {
  const row = (id: string, stock: number | null): PantryRow => ({ key: id, item: { id } as Item, expiresOn: null, stock, offersRebuy: false });

  test("toggles one piece in and out, and counts the pieces", () => {
    const [a, b] = [lotKey("a", null), lotKey("a", DAY)];
    const one = toggleSelected(selection(), a);
    expect([...one]).toEqual([[a, 1]]);
    expect(toggleSelected(one, a).size).toBe(0);
    const two = setSelectedPieces(toggleSelected(one, b), b, 3, 6);
    expect(selectedPieces(two)).toBe(4);
    expect(consumeItems(two)).toEqual([
      { itemId: "a", expiresOn: null, pieces: 1 },
      { itemId: "a", expiresOn: DAY, pieces: 3 },
    ]);
  });

  test("keeps the pieces between 1 and what is at home, only for a selected item", () => {
    const one = selection(["a", 1]);
    expect(setSelectedPieces(one, "a", 0, 6).get("a")).toBe(1);
    expect(setSelectedPieces(one, "a", 9, 6).get("a")).toBe(6);
    expect(setSelectedPieces(one, "b", 2, 6)).toBe(one);
  });

  test("drops what left the view or ran out, and caps the pieces at what is at home now", () => {
    const held = selection(["counted", 4], ["gone", 1], ["finished", 2], ["dated", 1]);
    const pruned = pruneSelection(held, [row("counted", 3), row("finished", 0), row("dated", null)]);
    expect([...pruned]).toEqual([
      ["counted", 3],
      ["dated", 1],
    ]);
    expect(pruneSelection(pruned, [row("counted", 5), row("dated", null)])).toBe(pruned);
  });
});

describe("what is eaten first", () => {
  const row = (day: string | null, stock: number | null): PantryRow => ({ key: lotKey("a", day), item: { id: "a" } as Item, expiresOn: day, stock, offersRebuy: false });
  const lots = [row("2026-12-30", 2), row("2027-01-05", 1), row(null, 3)];

  test("the pieces come from the earliest date on, then the next, then the ones with no date", () => {
    expect([...selectFirst(selection(), lots, 1)]).toEqual([[lotKey("a", "2026-12-30"), 1]]);
    expect([...selectFirst(selection(), lots, 3)]).toEqual([[lotKey("a", "2026-12-30"), 2], [lotKey("a", "2027-01-05"), 1]]);
    expect(selectedPieces(selectFirst(selection(), lots, 99))).toBe(6);
    expect(selectFirst(selection(), lots, 0).size).toBe(0);
  });

  test("choosing again replaces what was chosen of the item and keeps the others", () => {
    const other = lotKey("b", null);
    const held = selection([other, 2], [lotKey("a", null), 3]);
    expect([...selectFirst(held, lots, 1)]).toEqual([[other, 2], [lotKey("a", "2026-12-30"), 1]]);
  });

  test("a date set by hand, between 0 and what it holds", () => {
    const one = lots[1]!;
    expect(setLotPieces(selection(), one, 5).get(one.key)).toBe(1);
    expect(setLotPieces(selection([one.key, 1]), one, 0).size).toBe(0);
    expect(setLotPieces(selection(), lots[0]!, 2).get(lots[0]!.key)).toBe(2);
  });

  test("words for a date", () => {
    expect([whenLabel(today, today), whenLabel("2026-12-29", today), whenLabel("2026-12-30", today), whenLabel("2027-02-01", today), whenLabel("2026-12-20", today), whenLabel(null, today)]).toEqual([
      "oggi",
      "domani",
      "mer 30",
      "1 feb 2027",
      "20 dic",
      "senza data",
    ]);
  });

  test("the sheet shows each date with what is chosen of it", () => {
    const sets: [string, number][] = [];
    const tree = ChooseLotsSheet({ name: "Yogurt", lots, today, selection: selection([lots[0]!.key, 2]), onSet: (r: PantryRow, n: number) => void sets.push([r.key, n]), onClose: noop });
    expect(textContent(tree)).toContain("Yogurt · quali?");
    expect(textContent(tree)).toContain("Fatto · 2 pezzi");
    const plus = collectNodes(tree).find((n) => n.props["aria-label"] === "Un pezzo in più di Yogurt, 5 gen 2027");
    (plus!.props.onClick as () => void)();
    expect(sets).toEqual([[lots[1]!.key, 1]]);
  });
});

test("what is left of a counted item", () => {
  expect([0, 1, 3].map(stockLabel)).toEqual(["Finito", "Ne resta 1", "Ne restano 3"]);
});

describe("pantry rows", () => {
  const render = (s: ReturnType<typeof setup>, held: PantrySelection = selection(), calls: Partial<PantryRowControls> = {}) =>
    PantryList({ view: s.view(), ...controls, selection: held, ...calls });
  const rowOf = (tree: unknown, id: string) => collectNodes(tree).find((n) => n.props["data-item-id"] === id)!;
  const labels = (node: unknown) => collectNodes(node).flatMap((n) => (n.props["aria-label"] ? [String(n.props["aria-label"])] : []));
  const box = (node: unknown) => collectNodes(node).find((n) => n.props.type === "checkbox")!.props;

  test("an empty pantry says how to start", () => {
    expect(textContent(render(setup()))).toContain("nella scheda «Dispensa»");
  });

  test("shows groups, tags, counts, and no empty group", () => {
    const s = setup();
    const milk = s.stored("Latte", { track: "both", lots: [{ expiresOn: "2026-12-27", pieces: 3 }] });
    const soap = s.stored("Sapone", { track: "count", lots: [] });
    const jar = s.stored("Miele", { track: "expiry", lots: [{ expiresOn: "2027-06-01", pieces: 1 }] });
    const tree = render(s);
    expect(textContent(tree)).toContain("Da consumare");
    expect(textContent(tree)).toContain("Scorte");
    expect(textContent(tree)).toContain("Più avanti");
    expect(textContent(rowOf(tree, milk))).toContain("Ne restano 3");
    expect(textContent(rowOf(tree, milk))).toContain("Da 1 giorno");
    expect(textContent(rowOf(tree, jar))).toContain("1 giu");
    expect(textContent(rowOf(tree, soap))).toContain("Finito");
    // A counted item with no dates has its pieces on the row, not a checkbox.
    expect(collectNodes(rowOf(tree, soap)).some((n) => n.props.type === "checkbox")).toBe(false);
    expect(labels(rowOf(tree, soap))).toContain("Un pezzo in più di Sapone");
    expect(String(rowOf(tree, soap).props.class)).toContain("pantry-card--count");
    expect(String(rowOf(tree, milk).props.class)).not.toContain("pantry-card--count");

    s.store.dispatch({ type: "consume", items: [{ itemId: jar, expiresOn: "2027-06-01", pieces: 1 }] });
    expect(textContent(render(s))).not.toContain("Più avanti");
  });

  test("the stepper is only on a selected row with more than one piece", () => {
    const s = setup();
    const many = s.stored("Yogurt", { track: "both", lots: [{ expiresOn: DAY, pieces: 6 }] });
    const last = s.stored("Miele", { track: "expiry", lots: [{ expiresOn: "2027-06-01", pieces: 1 }] });
    const stepper = (tree: unknown, id: string) => labels(rowOf(tree, id)).filter((l) => l.startsWith("Un pezzo"));
    expect(stepper(render(s), many)).toEqual([]);
    const tree = render(s, selection([lotKey(many, DAY), 2], [lotKey(last, "2027-06-01"), 1]));
    expect(stepper(tree, many)).toEqual(["Un pezzo in meno di Yogurt", "Un pezzo in più di Yogurt"]);
    expect(stepper(tree, last)).toEqual([]);
    expect(box(rowOf(tree, many)).checked).toBe(true);
    expect(String(rowOf(tree, many).props.class)).toContain("is-selected");
  });

  test("an item is one row, whatever its dates: one piece from the first, the others said date by date", () => {
    const s = setup();
    const id = s.stored("Yogurt", { track: "both", stockMin: 7, lots: [{ expiresOn: today, pieces: 1 }, { expiresOn: DAY, pieces: 2 }, { expiresOn: "2027-02-01", pieces: 4 }] });
    const picked: [string, number][] = [];
    const calls = { onSelect: (lots: PantryRow[], total: number) => void picked.push([lots.map((l) => l.expiresOn).join(), total]) };
    const tree = render(s, selection(), calls);
    const rows = collectNodes(tree).filter((n) => n.props["data-item-id"] === id);
    // In "Da consumare" only: its later dates are not a second row.
    expect(rows).toHaveLength(1);
    expect(textContent(rows[0])).toContain("7 in casa · 3 date");
    expect(textContent(rows[0])).toContain("Oggi");
    (box(rows[0]!).onChange as () => void)();
    expect(picked).toEqual([[`${today},${DAY},2027-02-01`, 1]]);
    // Bought again once.
    expect(labels(rows[0]!)).toContain("Ricompra Yogurt");

    const chosen = render(s, selection([lotKey(id, today), 1], [lotKey(id, DAY), 2]));
    expect(textContent(rowOf(chosen, id))).toContain("1 × oggi, 2 × mer 30");
    expect(labels(rowOf(chosen, id))).toContain("Scegli quali di Yogurt");
    expect(textContent(rowOf(chosen, id)).match(/3/g)).not.toBeNull();
  });

  test("counted with no dates: − takes one away at once, + adds one", () => {
    const s = setup();
    const id = s.stored("Caffè", { track: "count", lots: [{ expiresOn: null, pieces: 2 }] });
    const stock: [string, number][] = [];
    const tree = render(s, selection(), { onStock: (itemId: string, delta: 1 | -1) => void stock.push([itemId, delta]) });
    const buttons = collectNodes(rowOf(tree, id)).filter((n) => n.type === "button" && String(n.props["aria-label"]).startsWith("Un pezzo"));
    (buttons[0]!.props.onClick as () => void)();
    (buttons[1]!.props.onClick as () => void)();
    expect(stock).toEqual([[id, -1], [id, 1]]);
    s.actions.step(id, -1);
    expect(piecesLeft(s.item(id))).toBe(1);
    expect(s.offers[0]!.label).toBe("Consumato: Caffè");
    s.actions.step(id, 1);
    s.actions.step(id, 1);
    expect(piecesLeft(s.item(id))).toBe(3);
    expect(s.offers[2]!.label).toBe("Caffè: ne restano 3");
    s.offers[2]!.undo();
    expect(piecesLeft(s.item(id))).toBe(2);
  });

  test("Ricompra where it is offered, In lista for what is already to buy", () => {
    const s = setup();
    const low = s.stored("Carta", { track: "count", lots: [{ expiresOn: null, pieces: 1 }], stockMin: 1 });
    const enough = s.stored("Riso", { track: "count", lots: [{ expiresOn: null, pieces: 4 }] });
    const listed = s.stored("Olio", { track: "count", lots: [], state: "needed" });
    const tree = render(s);
    expect(labels(rowOf(tree, low))).toContain("Ricompra Carta");
    expect(labels(rowOf(tree, enough))).not.toContain("Ricompra Riso");
    expect(labels(rowOf(tree, listed))).not.toContain("Ricompra Olio");
    expect(textContent(rowOf(tree, listed))).toContain("In lista");
  });

  test("the bar only with a selection, the toast with its second action first", () => {
    expect(ConsumeBar({ pieces: 0, onConsume: noop, onClear: noop })).toBeNull();
    expect(textContent(ConsumeBar({ pieces: 4, onConsume: noop, onClear: noop }))).toContain("Consuma 4");
    const toast = Toast({ children: "Consumato: Riso", actionLabel: "Annulla", onAction: noop, extra: { label: "Ricompra", run: noop } });
    expect(collectNodes(toast).filter((n) => n.type === "button").map((n) => textContent(n))).toEqual(["Ricompra", "Annulla"]);
  });
});

describe("pantry actions", () => {
  test("consuming writes one batch, and its undo brings all back", () => {
    const s = setup();
    const yogurt = s.stored("Yogurt", { track: "both", lots: [{ expiresOn: "2026-12-30", pieces: 6 }] });
    const jar = s.stored("Miele", { track: "expiry", lots: [{ expiresOn: "2026-12-29", pieces: 1 }] });
    const before = s.store.getState().dispatchCount;
    let done = 0;
    s.actions.consume(selection([lotKey(yogurt, "2026-12-30"), 4], [lotKey(jar, "2026-12-29"), 1]), () => done++);
    expect(done).toBe(1);
    expect(s.store.getState().dispatchCount).toBe(before + 1);
    expect(s.offers[0]).toMatchObject({ label: "Consumati 2 articoli", action: undefined });
    expect(piecesLeft(s.item(yogurt))).toBe(2);
    expect(nextExpiry(s.item(jar))).toBeNull();
    s.offers[0]!.undo();
    expect(piecesLeft(s.item(yogurt))).toBe(6);
    expect(nextExpiry(s.item(jar))).toBe("2026-12-29");
  });

  test("two dates of one item are one item in the toast", () => {
    const s = setup();
    const id = s.stored("Yogurt", { track: "both", lots: [{ expiresOn: today, pieces: 1 }, { expiresOn: DAY, pieces: 2 }] });
    s.actions.consume(selection([lotKey(id, today), 1], [lotKey(id, DAY), 1]), noop);
    expect(s.offers[0]!.label).toBe("Consumato: Yogurt");
    expect(lotsOf(s.item(id))).toEqual([{ expiresOn: DAY, pieces: 1 }]);
  });

  test("offers Ricompra for the consumed items now low, added together and undone together", () => {
    const s = setup();
    const coffee = s.stored("Caffè", { track: "count", lots: [{ expiresOn: null, pieces: 2 }], stockMin: 1 });
    const paper = s.stored("Carta", { track: "count", lots: [{ expiresOn: null, pieces: 1 }], state: "watchlist" });
    const rice = s.stored("Riso", { track: "count", lots: [{ expiresOn: null, pieces: 9 }] });
    s.actions.consume(selection(...[coffee, paper, rice].map((id): [string, number] => [lotKey(id, null), 1])), noop);
    s.offers[0]!.action!.run();
    expect(s.offers[1]).toMatchObject({ label: "Da comprare: 2 articoli" });
    expect([coffee, paper, rice].map((id) => s.item(id).state)).toEqual(["needed", "needed", "catalog"]);
    s.offers[1]!.undo();
    expect([coffee, paper, rice].map((id) => s.item(id).state)).toEqual(["catalog", "watchlist", "catalog"]);
    expect(piecesLeft(s.item(coffee))).toBe(1);
  });

  test("Ricompra leaves out what no longer offers it", () => {
    const s = setup();
    const coffee = s.stored("Caffè", { track: "count", lots: [{ expiresOn: null, pieces: 1 }], stockMin: 1 });
    s.actions.consume(selection([lotKey(coffee, null), 1]), noop);
    expect(s.offers[0]!.label).toBe("Consumato: Caffè");
    s.store.dispatch({ type: "setState", itemId: coffee, state: "needed" });
    s.offers[0]!.action!.run();
    expect(s.offers[1]!.events).toBe(0);
  });
});

describe("Da consumare on Home", () => {
  const render = (view: ReturnType<ReturnType<typeof setup>["view"]>) =>
    HomePantrySection({ view, ...controls });

  test("lists only what to consume, with the link to the pantry", () => {
    const { stored, view } = setup();
    stored("Yogurt", { track: "expiry", lots: [{ expiresOn: today, pieces: 1 }] });
    stored("Riso", { track: "count", lots: [{ expiresOn: null, pieces: 2 }] });
    const tree = render(view());
    const nodes = collectNodes(tree);
    expect(textContent(tree)).toContain("Yogurt");
    expect(textContent(tree)).not.toContain("Riso");
    expect(nodes.find((n) => n.type === "a")!.props.href).toBe("#/dispensa");
  });

  test("with nothing to consume, lists what is at home, dated or not", () => {
    const { stored, view } = setup();
    stored("Riso", { track: "count", lots: [{ expiresOn: null, pieces: 2 }] });
    stored("Miele", { track: "expiry", lots: [{ expiresOn: "2030-01-01", pieces: 1 }] });
    const tree = render(view());
    expect(textContent(tree)).toContain("In dispensa");
    expect(textContent(tree)).toContain("Riso");
    expect(textContent(tree)).toContain("Miele");
    expect(textContent(tree)).not.toContain("Da consumare");
    expect(collectNodes(tree).find((n) => n.type === "a")!.props.href).toBe("#/dispensa");
  });

  test("with nothing tracked, is a button to add to the pantry", () => {
    const { stored, view } = setup();
    stored("Pane", { track: "none" });
    const tree = render(view());
    expect(textContent(tree)).toContain("Aggiungi a dispensa");
    expect(collectNodes(tree).find((n) => n.props.class === "pantry-add")!.props.href).toBe("#/dispensa");
  });
});
