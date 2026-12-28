/** @jsxImportSource preact */
import { describe, expect, test } from "bun:test";
import { collectNodes, textContent } from "./vnode.ts";
import { addInterval, MAX_CENTS, MAX_TEXT, type DomainEvent } from "@tamia/domain";
import { localDay } from "../src/format.ts";
import { createMemoryPersistence, createStore, type Transport } from "../src/store/index.ts";
import {
  memoAddedLabel,
  QuickAddPopover,
  quickAddDefault,
  quickAddMatches,
  reactivateQuickAddItem,
  submitQuickAdd,
} from "../src/components/quick-add.tsx";

const noopTransport: Transport = {
  push: async () => {},
  pull: async () => ({ events: [], seq: 0, more: false }),
};

describe("quickAddMatches", () => {
  test("sorts catalog items first and attaches lowest price across places", async () => {
    const store = createStore({ clientId: "c1", transport: noopTransport, persistence: createMemoryPersistence() });
    await store.start();

    store.dispatch({ type: "addPlace", name: "Supermercato Nord", radius: 100 });
    store.dispatch({ type: "addPlace", name: "Bottega Centro", radius: 100 });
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
    store.dispatch({ type: "setPrice", itemId: apple.id, placeId: north.id, amountCents: 240, quantity: 1, quantityUnit: "l", observedOn: "2026-11-29" });
    store.dispatch({ type: "setPrice", itemId: apple.id, placeId: center.id, amountCents: 195, quantity: 1, quantityUnit: "l", observedOn: "2026-11-29" });

    const matches = quickAddMatches(store.getState().domain, "Succo max 2,00");
    expect(matches.map((m) => m.item.name)).toEqual(["Succo di mela", "Succo di pera"]);
    expect(matches[0]!.bestPrice?.place.name).toBe("Bottega Centro");
    expect(matches[0]!.bestPrice?.price.cents).toBe(195);
    expect(matches[1]!.bestPrice).toBeNull();
  });
});

describe("QuickAddPopover", () => {
  test("renders Riattiva for catalog items, Già in lista for active items, and both create choices", async () => {
    const store = createStore({ clientId: "c1", transport: noopTransport, persistence: createMemoryPersistence() });
    await store.start();

    store.dispatch({ type: "addPlace", name: "Mercato Sud", radius: 100 });
    const place = [...store.getState().domain.places.values()][0]!;

    store.dispatch({ type: "add", text: "Pane integrale" });
    store.dispatch({ type: "add", text: "Pane bianco" });
    const items = [...store.getState().domain.items.values()];
    const whole = items.find((i) => i.name === "Pane integrale")!;

    store.dispatch({ type: "editItem", itemId: whole.id, fields: { unit: "kg" } });
    store.dispatch({ type: "setState", itemId: whole.id, state: "catalog" });
    store.dispatch({ type: "setPrice", itemId: whole.id, placeId: place.id, amountCents: 320, quantity: 1, quantityUnit: "kg", observedOn: "2026-11-29" });

    const matches = quickAddMatches(store.getState().domain, "Pane");
    let selectedId: string | null = null;
    const created: string[] = [];

    const tree = QuickAddPopover({
      text: "Pane",
      matches,
      showAll: false,
      target: "needed",
      today: "2026-12-28",
      onShowAll: () => {},
      onSelect: (item) => {
        selectedId = item.id;
      },
      onCreate: (as) => {
        created.push(as);
      },
    });

    const nodes = collectNodes(tree);
    const fullText = textContent(tree);
    expect(fullText).toContain("Nel catalogo");
    expect(fullText).toContain("Riattiva");
    expect(fullText).toContain("Già in lista");
    expect(fullText).toContain("Mercato Sud · 3,20 €/kg");
    expect(fullText).toContain("Nessun prezzo salvato");
    expect(fullText).toContain("Da comprare · PaneMemo · Pane");

    const firstItemBtn = nodes.find((n) => n.type === "button" && n.props.class === "popover-item");
    expect(firstItemBtn).toBeDefined();
    (firstItemBtn!.props.onClick as () => void)();
    expect(selectedId as string | null).toBe(whole.id);

    const createBtns = nodes.filter((n) => n.type === "button" && String(n.props.class).startsWith("popover-create"));
    expect(createBtns.map((n) => n.props.class)).toEqual(["popover-create popover-create--default", "popover-create"]);
    for (const btn of createBtns) (btn.props.onClick as () => void)();
    expect(created).toEqual(["needed", "reminder"]);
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

  test("an item to buy that was a repeating memo offers its undo, which gives the schedule back", async () => {
    const store = createStore({ clientId: "c1", transport: noopTransport, persistence: createMemoryPersistence() });
    await store.start();
    submitQuickAdd(store, "Filtri ogni 3 mesi", "reminder");
    const item = () => [...store.getState().domain.items.values()][0]!;
    const { dueOn, repeat } = item();
    const offers: [string, DomainEvent[]][] = [];
    submitQuickAdd(store, "filtri", "needed", (label, events) => void offers.push([label, events]));
    expect(item()).toMatchObject({ state: "needed", dueOn: null, repeat: null });
    expect(offers.map(([label]) => label)).toEqual(["Filtri: Da comprare"]);
    store.undo(offers[0]![1]);
    expect(item()).toMatchObject({ state: "reminder", dueOn, repeat });
  });

  test("submitQuickAdd surfaces domain errors for over-long names and over-max thresholds", async () => {
    const store = createStore({ clientId: "c1", transport: noopTransport, persistence: createMemoryPersistence() });
    await store.start();

    expect(submitQuickAdd(store, "a".repeat(MAX_TEXT + 1))).not.toBeNull();
    expect(submitQuickAdd(store, `Riso max ${MAX_CENTS / 100 + 1}`)).not.toBeNull();
    expect(store.getState().domain.items.size).toBe(0);
  });
});

describe("quick add of a memo", () => {
  async function newStore(...texts: string[]) {
    const store = createStore({ clientId: "c1", transport: noopTransport, persistence: createMemoryPersistence() });
    await store.start();
    for (const text of texts) store.dispatch({ type: "add", text });
    return store;
  }
  const only = (store: Awaited<ReturnType<typeof newStore>>) => [...store.getState().domain.items.values()][0]!;

  test("Memo is the default on the Memo screen and for a text ending in a repetition", () => {
    expect(quickAddDefault("Filtri")).toBe("needed");
    expect(quickAddDefault("Filtri ogni tanto")).toBe("needed");
    expect(quickAddDefault("Filtri ogni 3 mesi")).toBe("reminder");
    expect(quickAddDefault("Filtri", true)).toBe("reminder");
  });

  test("matches are searched by the memo name, keeping its numbers", async () => {
    const store = await newStore("Filtri", "Interno");
    const names = (text: string, memoScreen = false) =>
      quickAddMatches(store.getState().domain, text, quickAddDefault(text, memoScreen)).map((m) => m.item.name);
    expect(names("Filtri ogni 3 mesi")).toEqual(["Filtri"]);
    expect(names("Interno 3")).toEqual(["Interno"]);
    expect(names("Interno 3", true)).toEqual([]);
  });

  test("the popover lists the default first, with the repetition and first date of the memo", async () => {
    const store = await newStore("Pulire i filtri");
    store.dispatch({ type: "setState", itemId: only(store).id, state: "catalog" });
    const text = "Pulire i filtri ogni 3 mesi";
    const tree = QuickAddPopover({
      text,
      matches: quickAddMatches(store.getState().domain, text),
      showAll: false,
      target: "reminder",
      today: "2026-12-28",
      onShowAll: () => {},
      onSelect: () => {},
      onCreate: () => {},
    });
    expect(textContent(tree)).toContain(
      "Memo · Pulire i filtriogni 3 mesi, la prima volta il 28 mar 2027Da comprare · Pulire i filtri ogni 3 mesi",
    );
    // The catalog match goes where Enter would.
    expect(textContent(tree)).toContain("Nessun prezzo salvatoMemo");
    expect(textContent(tree)).not.toContain("Riattiva");
  });

  test("the toast of a memo", () => {
    expect(memoAddedLabel({ name: "Filtri", dueOn: "2027-03-28" }, "2027-01-01")).toBe("Memo: Filtri · la prima volta il 28 mar");
    expect(memoAddedLabel({ name: "Orlo", dueOn: null }, "2027-01-01")).toBe("Memo: Orlo");
  });

  test("submit offers the undo of a memo, and nothing for an item to buy or an unchanged memo", async () => {
    const store = await newStore();
    const offers: { label: string; events: Parameters<typeof store.undo>[0] }[] = [];
    const offer = (label: string, events: Parameters<typeof store.undo>[0]) => offers.push({ label, events });

    expect(submitQuickAdd(store, "Latte", "needed", offer)).toBeNull();
    expect(submitQuickAdd(store, "Orlo", "reminder", offer)).toBeNull();
    expect(submitQuickAdd(store, "Orlo", "reminder", offer)).toBeNull();
    expect(offers.map((o) => o.label)).toEqual(["Memo: Orlo"]);
    store.undo(offers[0]!.events);
    expect(Object.fromEntries([...store.getState().domain.items.values()].map((i) => [i.name, i.state]))).toEqual({ Latte: "needed", Orlo: "catalog" });
  });

  test("a catalog match reactivated as a memo takes the typed repetition, not a quantity", async () => {
    const store = await newStore("Filtri");
    store.dispatch({ type: "setState", itemId: only(store).id, state: "catalog" });
    let label = "";
    let events: Parameters<typeof store.undo>[0] = [];
    const offer = (l: string, e: Parameters<typeof store.undo>[0]) => {
      label = l;
      events = e;
    };

    expect(reactivateQuickAddItem(store, only(store), offer, "Filt ogni 3 mesi", "reminder")).toBeNull();
    const due = addInterval(localDay(), 3, "month");
    expect(only(store)).toMatchObject({ state: "reminder", dueOn: due, repeat: { every: 3, unit: "month", from: "done" }, quantity: null });
    expect(label).toBe(memoAddedLabel(only(store), localDay()));
    store.undo(events);
    expect(only(store)).toMatchObject({ state: "catalog", dueOn: null, repeat: null });

    expect(reactivateQuickAddItem(store, only(store), offer, "Filtri 3", "reminder")).toBeNull();
    expect(only(store)).toMatchObject({ state: "reminder", dueOn: null, repeat: null, quantity: null });
    expect(label).toBe("Memo: Filtri");
  });
});
