import { describe, expect, test } from "bun:test";
import { MAX_TEXT, linkedPlaces, priceKey, pricesAt, type Item } from "@tamia/domain";
import { createMemoryPersistence, createStore, type Transport } from "../src/store/index.ts";
import { QuantityField, placeMeta } from "../src/screens/item-sheet.tsx";
import {
  clearPriceInDraft,
  linkInDraft,
  losesPrices,
  openDraft,
  previewPlaces,
  priceInDraft,
  saveDraft,
  starInDraft,
  unlinkInDraft,
  type ItemDraft,
} from "../src/use-item-draft.ts";
import { collectNodes } from "./vnode.ts";

const noopTransport: Transport = {
  push: async () => {},
  pull: async () => ({ events: [], seq: 0, more: false }),
};

function setup() {
  const store = createStore({ clientId: "c1", transport: noopTransport, persistence: createMemoryPersistence() });
  const itemId = store.dispatch({ type: "add", text: "Olio extra" })[0]!.entityId;
  store.dispatch({ type: "editItem", itemId, fields: { unit: "l" } });
  const [a, b] = ["Bottega Alfa", "Bottega Beta"].map((name) => store.dispatch({ type: "addPlace", name })[0]!.entityId) as [string, string];
  const domain = () => store.getState().domain;
  const item = () => domain().items.get(itemId)!;
  const linked = (opened: Item, draft: ItemDraft) => {
    const preview = previewPlaces(domain(), opened, draft);
    return { places: linkedPlaces(preview, itemId).map((p) => p.id), preferred: preview.items.get(itemId)!.placeId, prices: preview.prices };
  };
  return { store, itemId, a, b, domain, item, linked };
}
const price = (amountCents: number, quantityUnit: "l" | "kg" = "l") => ({ amountCents, quantity: 1, quantityUnit, observedOn: "2026-11-29" });

describe("item draft", () => {
  test("one save writes everything as one batch, and undoing it restores everything", () => {
    const { store, a, item, domain, itemId } = setup();
    const opened = item();
    const draft = priceInDraft({ ...openDraft(opened), name: "Olio extra vergine", quantity: " x2 ", state: "watchlist", threshold: "8,50", note: "Scuro" }, a, price(700));
    const dispatches = store.getState().dispatchCount;
    const res = saveDraft(store, opened, draft);
    if (!res.ok) throw new Error(res.error);
    expect(store.getState().dispatchCount).toBe(dispatches + 1);
    expect(new Set(res.events.map((e) => e.at)).size).toBe(1);
    expect(item()).toMatchObject({ name: "Olio extra vergine", quantity: "2", state: "watchlist", threshold: 850, note: "Scuro", placeId: a });
    expect(domain().prices.get(priceKey(itemId, a))?.cents).toBe(700);
    store.undo(res.events);
    expect(item()).toEqual(opened);
    expect(domain().prices.size).toBe(0);
  });

  test("an untouched draft writes nothing; an invalid one writes nothing and says why", () => {
    const { store, item } = setup();
    const opened = item();
    const log = store.getState().log.length;
    expect(saveDraft(store, opened, openDraft(opened))).toEqual({ ok: true, events: [] });
    expect(saveDraft(store, opened, { ...openDraft(opened), quantity: "a".repeat(MAX_TEXT + 1), note: "x" }).ok).toBe(false);
    expect(saveDraft(store, opened, { ...openDraft(opened), threshold: "abc", note: "x" }).ok).toBe(false);
    expect(store.getState().log.length).toBe(log);
  });

  test("places are only previewed: link, price, star and unlink", () => {
    const { store, a, b, item, domain, linked } = setup();
    const opened = item();
    const log = store.getState().log.length;
    let draft = linkInDraft(openDraft(opened), a);
    draft = priceInDraft(draft, b, price(600));
    expect(linked(opened, draft)).toMatchObject({ places: [a, b], preferred: a });
    draft = starInDraft(domain(), opened, draft, b);
    expect(linked(opened, draft).preferred).toBe(b);
    // Back where it would be anyway: the preferred place is not an edit any more.
    expect(starInDraft(domain(), opened, draft, a).preferredPlaceId).toBeUndefined();
    draft = unlinkInDraft(domain(), opened, draft, b);
    expect(draft.preferredPlaceId).toBeUndefined();
    expect(linked(opened, draft)).toMatchObject({ places: [a], preferred: a });
    draft = unlinkInDraft(domain(), opened, draft, a);
    expect(draft.places).toEqual([]);
    expect(store.getState().log.length).toBe(log);
  });

  test("a place unlinked and linked again without a price loses the old price", () => {
    const { store, a, item, domain, itemId, linked } = setup();
    store.dispatch({ type: "setPrice", itemId, placeId: a, ...price(500) });
    const opened = item();
    const draft = linkInDraft(unlinkInDraft(domain(), opened, openDraft(opened), a), a);
    expect(linked(opened, draft).places).toEqual([a]);
    expect(linked(opened, draft).prices.size).toBe(0);
  });

  test("every brand has its own price in the draft, and the last one removed leaves the place linked", () => {
    const { store, a, item, domain, itemId, linked } = setup();
    store.dispatch({ type: "setPrice", itemId, placeId: a, ...price(500), brand: "Marca Uno" });
    const opened = item();
    const pricesIn = (draft: ItemDraft) => pricesAt(previewPlaces(domain(), opened, draft), itemId, a).map((p) => [p.brand, p.cents]);
    let draft = priceInDraft(openDraft(opened), a, { ...price(400), brand: "Marca Due" });
    draft = priceInDraft(draft, a, { ...price(450), brand: "marca due" });
    expect(pricesIn(draft)).toEqual([["marca due", 450], ["Marca Uno", 500]]);
    // Only one of the two stored or typed prices is replaced in the new unit.
    expect(losesPrices(domain(), opened, priceInDraft({ ...draft, unit: "kg" }, a, { ...price(900, "kg"), brand: "Marca Due" }))).toBe(true);
    draft = clearPriceInDraft(domain(), opened, draft, a, "Marca Uno");
    expect(pricesIn(draft)).toEqual([["marca due", 450]]);
    draft = clearPriceInDraft(domain(), opened, draft, a, "Marca Due");
    expect(pricesIn(draft)).toEqual([]);
    expect(linked(opened, draft).places).toEqual([a]);
    // Priced again after being removed: the new price is the one saved.
    draft = priceInDraft(draft, a, { ...price(480), brand: "Marca Uno" });
    expect(saveDraft(store, opened, draft).ok).toBe(true);
    expect(pricesAt(domain(), itemId, a)).toMatchObject([{ brand: "Marca Uno", cents: 480 }]);
  });

  test("a new unit drops the prices in the old one, and asks only when a stored price is lost", () => {
    const { store, a, b, item, domain, itemId, linked } = setup();
    store.dispatch({ type: "setPrice", itemId, placeId: a, ...price(500) });
    const opened = item();
    const typed = priceInDraft(openDraft(opened), b, price(450));
    expect(losesPrices(domain(), opened, typed)).toBe(false);
    const kg: ItemDraft = { ...typed, unit: "kg" };
    expect(losesPrices(domain(), opened, kg)).toBe(true);
    // B, linked in the draft with a price per litre, stays linked without it; back to litres it returns.
    expect(linked(opened, kg)).toMatchObject({ places: [a, b], preferred: a });
    expect(linked(opened, kg).prices.size).toBe(0);
    expect(linked(opened, { ...kg, unit: "l" }).prices.get(priceKey(itemId, b))?.cents).toBe(450);
    expect(losesPrices(domain(), opened, priceInDraft(kg, a, price(900, "kg")))).toBe(false);
    const res = saveDraft(store, opened, kg);
    expect(res.ok).toBe(true);
    expect(item().unit).toBe("kg");
    expect(domain().prices.size).toBe(0);
  });
});

test("placeMeta says the preferred place and how old the price is", () => {
  const seen = (observedOn: string) => ({ cents: 100, observedOn });
  expect(placeMeta({ price: seen("2026-03-20"), starred: true }, "2026-03-20")).toBe("Preferito · aggiornato oggi");
  expect(placeMeta({ price: seen("2026-03-19"), starred: false }, "2026-03-20")).toBe("Aggiornato ieri");
  expect(placeMeta({ price: seen("2026-03-05"), starred: false }, "2026-03-20")).toBe("Aggiornato 2 settimane fa");
  expect(placeMeta({ price: seen("2025-12-20"), starred: false }, "2026-03-20")).toBe("Aggiornato 3 mesi fa");
  expect(placeMeta({ price: seen("2024-12-20"), starred: false }, "2026-03-20")).toBe("Aggiornato più di un anno fa");
  expect(placeMeta({ price: null, starred: false }, "2026-03-20")).toBe("Nessun prezzo");
});

test("QuantityField steps the draft count and disables − and + on free text", () => {
  const field = (value: string) => {
    const changes: string[] = [];
    const nodes = collectNodes(QuantityField({ value, onChange: (next) => changes.push(next) }));
    const btn = (label: string) => nodes.find((n) => n.type === "button" && n.props["aria-label"] === label)!;
    const input = nodes.find((n) => n.type === "input")!;
    return { changes, input, dec: btn("Diminuisci quantità"), inc: btn("Aumenta quantità") };
  };
  const click = (n: { props: Record<string, unknown> }) => (n.props.onClick as () => void)();

  const empty = field("");
  expect(empty.dec.props.disabled).toBe(true);
  click(empty.inc);
  expect(empty.changes).toEqual(["2"]);

  const two = field("x2");
  expect(two.input.props.value).toBe("x2");
  click(two.dec);
  click(two.inc);
  expect(two.changes).toEqual(["", "3"]);

  const text = field("500 g");
  expect(text.dec.props.disabled).toBe(true);
  expect(text.inc.props.disabled).toBe(true);
  (text.input.props.onInput as (e: unknown) => void)({ currentTarget: { value: "600 g" } });
  expect(text.changes).toEqual(["600 g"]);
});
