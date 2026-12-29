/** @jsxImportSource preact */
import { describe, expect, test } from "bun:test";
import { pantryView, type Item, type PantryRow } from "@tamia/domain";
import { ConsumeBar, HomePantrySection, PantryList } from "../src/components/pantry-list.tsx";
import { Toast } from "../src/components/toast.tsx";
import { stockLabel } from "../src/format.ts";
import { pantryActions } from "../src/pantry-actions.ts";
import {
  consumeItems,
  pruneSelection,
  selectedPieces,
  setSelectedPieces,
  toggleSelected,
  type PantrySelection,
} from "../src/pantry-selection.ts";
import { createMemoryPersistence, createStore, type Transport } from "../src/store/index.ts";
import type { ToastAction } from "../src/use-undo-toast.ts";
import { collectNodes, textContent } from "./vnode.ts";

const today = "2026-12-28";
const noop = () => {};

const noopTransport: Transport = {
  push: async () => {},
  pull: async () => ({ events: [], seq: 0, more: false }),
};

function setup() {
  const store = createStore({ clientId: "c1", transport: noopTransport, persistence: createMemoryPersistence() });
  const item = (id: string) => store.getState().domain.items.get(id)!;
  /** An item in catalog with these pantry fields. */
  const stored = (name: string, fields: Partial<Item>) => {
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

describe("pantry selection", () => {
  const row = (id: string, stock: number | null): PantryRow => ({ item: { id } as Item, stock, offersRebuy: false });

  test("toggles one piece in and out, and counts the pieces", () => {
    const one = toggleSelected(selection(), "a");
    expect([...one]).toEqual([["a", 1]]);
    expect(toggleSelected(one, "a").size).toBe(0);
    const two = setSelectedPieces(toggleSelected(one, "b"), "b", 3, 6);
    expect(selectedPieces(two)).toBe(4);
    expect(consumeItems(two)).toEqual([
      { itemId: "a", pieces: 1 },
      { itemId: "b", pieces: 3 },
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

test("what is left of a counted item", () => {
  expect([0, 1, 3].map(stockLabel)).toEqual(["Finito", "Ne resta 1", "Ne restano 3"]);
});

describe("pantry rows", () => {
  const render = (s: ReturnType<typeof setup>, held: PantrySelection = selection()) =>
    PantryList({ view: s.view(), today, selection: held, onToggle: noop, onPieces: noop, onOpen: noop, onRebuy: noop });
  const rowOf = (tree: unknown, id: string) => collectNodes(tree).find((n) => n.props["data-item-id"] === id)!;
  const labels = (node: unknown) => collectNodes(node).flatMap((n) => (n.props["aria-label"] ? [String(n.props["aria-label"])] : []));
  const box = (node: unknown) => collectNodes(node).find((n) => n.props.type === "checkbox")!.props;

  test("an empty pantry says how to start", () => {
    expect(textContent(render(setup()))).toContain("nella scheda «Dispensa»");
  });

  test("shows groups, tags, counts, and no empty group", () => {
    const s = setup();
    const milk = s.stored("Latte", { track: "both", stock: 3, expiresOn: "2026-12-27" });
    const soap = s.stored("Sapone", { track: "count", stock: 0 });
    const jar = s.stored("Miele", { track: "expiry", expiresOn: "2027-06-01" });
    const tree = render(s);
    expect(textContent(tree)).toContain("Da consumare");
    expect(textContent(tree)).toContain("Scorte");
    expect(textContent(tree)).toContain("Più avanti");
    expect(textContent(rowOf(tree, milk))).toContain("Ne restano 3");
    expect(textContent(rowOf(tree, milk))).toContain("Da 1 giorno");
    expect(textContent(rowOf(tree, jar))).toContain("1 giu");
    expect(textContent(rowOf(tree, soap))).toContain("Finito");
    expect(box(rowOf(tree, soap))).toMatchObject({ disabled: true, checked: false, "aria-label": "Seleziona Sapone" });
    expect(String(rowOf(tree, soap).props.class)).toContain("pantry-card--count");
    expect(String(rowOf(tree, milk).props.class)).not.toContain("pantry-card--count");

    s.store.dispatch({ type: "consume", items: [{ itemId: jar, pieces: 1 }] });
    expect(textContent(render(s))).not.toContain("Più avanti");
  });

  test("the stepper is only on a selected row with more than one piece", () => {
    const s = setup();
    const many = s.stored("Yogurt", { track: "count", stock: 6 });
    const last = s.stored("Caffè", { track: "count", stock: 1 });
    const jar = s.stored("Miele", { track: "expiry", expiresOn: "2027-06-01" });
    const stepper = (tree: unknown, id: string) => labels(rowOf(tree, id)).filter((l) => l.startsWith("Un pezzo"));
    expect(stepper(render(s), many)).toEqual([]);
    const tree = render(s, selection([many, 2], [last, 1], [jar, 1]));
    expect(stepper(tree, many)).toEqual(["Un pezzo in meno di Yogurt", "Un pezzo in più di Yogurt"]);
    expect(stepper(tree, last)).toEqual([]);
    expect(stepper(tree, jar)).toEqual([]);
    expect(box(rowOf(tree, many)).checked).toBe(true);
    expect(String(rowOf(tree, many).props.class)).toContain("is-selected");
  });

  test("Ricompra where it is offered, In lista for what is already to buy", () => {
    const s = setup();
    const low = s.stored("Carta", { track: "count", stock: 1, stockMin: 1 });
    const enough = s.stored("Riso", { track: "count", stock: 4 });
    const listed = s.stored("Olio", { track: "count", stock: 0, state: "needed" });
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
    const yogurt = s.stored("Yogurt", { track: "both", stock: 6, expiresOn: "2026-12-30" });
    const jar = s.stored("Miele", { track: "expiry", expiresOn: "2026-12-29" });
    const before = s.store.getState().dispatchCount;
    let done = 0;
    s.actions.consume(selection([yogurt, 4], [jar, 1]), () => done++);
    expect(done).toBe(1);
    expect(s.store.getState().dispatchCount).toBe(before + 1);
    expect(s.offers[0]).toMatchObject({ label: "Consumati 2 articoli", action: undefined });
    expect(s.item(yogurt).stock).toBe(2);
    expect(s.item(jar).expiresOn).toBeNull();
    s.offers[0]!.undo();
    expect(s.item(yogurt).stock).toBe(6);
    expect(s.item(jar).expiresOn).toBe("2026-12-29");
  });

  test("offers Ricompra for the consumed items now low, added together and undone together", () => {
    const s = setup();
    const coffee = s.stored("Caffè", { track: "count", stock: 2, stockMin: 1 });
    const paper = s.stored("Carta", { track: "count", stock: 1, state: "watchlist" });
    const rice = s.stored("Riso", { track: "count", stock: 9 });
    s.actions.consume(selection([coffee, 1], [paper, 1], [rice, 1]), noop);
    s.offers[0]!.action!.run();
    expect(s.offers[1]).toMatchObject({ label: "Da comprare: 2 articoli" });
    expect([coffee, paper, rice].map((id) => s.item(id).state)).toEqual(["needed", "needed", "catalog"]);
    s.offers[1]!.undo();
    expect([coffee, paper, rice].map((id) => s.item(id).state)).toEqual(["catalog", "watchlist", "catalog"]);
    expect(s.item(coffee).stock).toBe(1);
  });

  test("Ricompra leaves out what no longer offers it", () => {
    const s = setup();
    const coffee = s.stored("Caffè", { track: "count", stock: 1, stockMin: 1 });
    s.actions.consume(selection([coffee, 1]), noop);
    expect(s.offers[0]!.label).toBe("Consumato: Caffè");
    s.store.dispatch({ type: "setState", itemId: coffee, state: "needed" });
    s.offers[0]!.action!.run();
    expect(s.offers[1]!.events).toBe(0);
  });
});

describe("Da consumare on Home", () => {
  const render = (view: ReturnType<ReturnType<typeof setup>["view"]>) =>
    HomePantrySection({ view, today, selection: selection(), onToggle: noop, onPieces: noop, onOpen: noop, onRebuy: noop });

  test("lists only what to consume, with the link to the pantry", () => {
    const { stored, view } = setup();
    stored("Yogurt", { track: "expiry", expiresOn: today });
    stored("Riso", { track: "count", stock: 2 });
    const tree = render(view());
    const nodes = collectNodes(tree);
    expect(textContent(tree)).toContain("Yogurt");
    expect(textContent(tree)).not.toContain("Riso");
    expect(nodes.find((n) => n.type === "a")!.props.href).toBe("#/dispensa");
  });

  test("with nothing to consume, lists what is at home, dated or not", () => {
    const { stored, view } = setup();
    stored("Riso", { track: "count", stock: 2 });
    stored("Miele", { track: "expiry", expiresOn: "2030-01-01" });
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
