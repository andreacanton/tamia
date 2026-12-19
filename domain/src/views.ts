import { priceKey, routeKey, type DomainEvent, type PriceValue } from "./model.ts";
import type { DomainState, Item, Place } from "./project.ts";
import { compareByName, normalizeText } from "./text.ts";

/**
 * Places an item is linked to: its preferred place, every place with a price for it and every place
 * marked as available, sorted by name. An item with no linked place can be bought anywhere.
 */
export function linkedPlaces(state: DomainState, itemId: string): Place[] {
  const item = state.items.get(itemId);
  if (!item) return [];
  return [...state.places.values()]
    .filter((p) => p.id === item.placeId || state.prices.has(priceKey(itemId, p.id)) || state.available.has(priceKey(itemId, p.id)))
    .sort(compareByName);
}

export interface BestPrice {
  place: Place;
  price: PriceValue;
}

/** Lowest recorded unit price for an item across all places (but `exclude`), or null if none. */
export function bestPrice(state: DomainState, itemId: string, exclude?: string): BestPrice | null {
  let best: BestPrice | null = null;
  for (const place of state.places.values()) {
    if (place.id === exclude) continue;
    const price = state.prices.get(priceKey(itemId, place.id));
    if (price && (!best || price.cents < best.price.cents)) {
      best = { place, price };
    }
  }
  return best;
}

/**
 * The place that stands in for a missing preferred place: the one with the lowest price, else the
 * first available place by name, else null. `exclude` leaves one place out (the one being unlinked).
 */
export function fallbackPlace(state: DomainState, itemId: string, exclude?: string): Place | null {
  const best = bestPrice(state, itemId, exclude);
  if (best) return best.place;
  return linkedPlaces(state, itemId).find((p) => p.id !== exclude && state.available.has(priceKey(itemId, p.id))) ?? null;
}

/** Preferred place if set, else `fallbackPlace` (only for items not yet given one, see `plan`). */
export function suggestedPlace(state: DomainState, itemId: string): Place | null {
  const item = state.items.get(itemId);
  if (!item) return null;
  const preferred = item.placeId ? state.places.get(item.placeId) : undefined;
  return preferred ?? fallbackPlace(state, itemId);
}

const priceAt = (state: DomainState, itemId: string, placeId: string): PriceValue | null =>
  state.prices.get(priceKey(itemId, placeId)) ?? null;

const itemsIn = (state: DomainState, itemState: Item["state"]) =>
  [...state.items.values()].filter((i) => i.state === itemState).sort(compareByName);

/** Reminders in their Home order: ordered by hand ascending (ties by name), then the never ordered ones by name. */
const reminders = (state: DomainState) => {
  const all = itemsIn(state, "reminder");
  const ordered = all.filter((i) => i.reminderOrder !== null).sort((a, b) => a.reminderOrder! - b.reminderOrder! || compareByName(a, b));
  return [...ordered, ...all.filter((i) => i.reminderOrder === null)];
};

export interface HomeRow {
  item: Item;
  place: Place | null;
  /** Price at the suggested place. */
  price: PriceValue | null;
}

export interface HomeView {
  needed: HomeRow[];
  watchlist: HomeRow[];
  reminders: HomeRow[];
}

export function homeView(state: DomainState): HomeView {
  const row = (item: Item): HomeRow => {
    const place = suggestedPlace(state, item.id);
    return { item, place, price: place ? priceAt(state, item.id, place.id) : null };
  };
  return {
    needed: itemsIn(state, "needed").map(row),
    watchlist: itemsIn(state, "watchlist").map(row),
    reminders: reminders(state).map(row),
  };
}

export interface StoreRow {
  item: Item;
  /** Price at this place. */
  price: PriceValue | null;
  missingPrice: boolean;
}

export interface WatchRow extends StoreRow {
  belowThreshold: boolean;
}

export interface ElsewhereRow {
  item: Item;
  place: Place | null;
}

export interface StoreView {
  needed: StoreRow[];
  elsewhere: ElsewhereRow[];
  watchlist: WatchRow[];
  reminders: { item: Item }[];
}

export function storeView(state: DomainState, placeId: string): StoreView {
  const priced = (item: Item): StoreRow => {
    const price = priceAt(state, item.id, placeId);
    return { item, price, missingPrice: price === null };
  };
  const needed = itemsIn(state, "needed");
  const isHere = (i: Item) => {
    const linked = linkedPlaces(state, i.id);
    return linked.length === 0 || linked.some((p) => p.id === placeId);
  };
  const here = needed.filter(isHere);
  const weight = (i: Item) => state.routes.get(routeKey(i.id, placeId));
  const weighted = here.filter((i) => weight(i) !== undefined).sort((a, b) => weight(a)! - weight(b)! || compareByName(a, b));
  const unweighted = here.filter((i) => weight(i) === undefined);
  return {
    needed: [...weighted, ...unweighted].map(priced),
    elsewhere: needed
      .filter((i) => !isHere(i))
      .map((item) => ({ item, place: suggestedPlace(state, item.id) })),
    watchlist: itemsIn(state, "watchlist")
      .map((item) => {
        const row = priced(item);
        return { ...row, belowThreshold: row.price !== null && item.threshold !== null && row.price.cents <= item.threshold };
      })
      .sort((a, b) => Number(b.belowThreshold) - Number(a.belowThreshold) || compareByName(a.item, b.item)),
    reminders: reminders(state)
      .filter((i) => i.placeId === placeId)
      .map((item) => ({ item })),
  };
}

const newerFirst = (a: DomainEvent, b: DomainEvent) =>
  b.at - a.at || (a.clientId < b.clientId ? 1 : a.clientId > b.clientId ? -1 : 0) || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0);

/**
 * The latest check events, newest first, one per item: an `item.state → catalog` event while the item
 * is still in the catalog, or the winning `item.boughtAt` event while it is still on the watchlist.
 * Checks that were undone or superseded are left out, and so are items created straight in catalog
 * (a state event with no `prev` is a creation, not a check).
 */
export function recentlyChecked(events: Iterable<DomainEvent>, limit: number): DomainEvent[] {
  const winners = new Map<string, DomainEvent>();
  for (const e of events) {
    if (e.entity !== "item" || (e.field !== "state" && e.field !== "boughtAt")) continue;
    const key = `${e.entityId}\u0000${e.field}`;
    const current = winners.get(key);
    if (!current || newerFirst(e, current) < 0) winners.set(key, e);
  }
  const checks: DomainEvent[] = [];
  for (const e of winners.values()) {
    const state = winners.get(`${e.entityId}\u0000state`)?.value;
    if (e.field === "state" ? e.value === "catalog" && e.prev !== undefined : e.value !== null && state === "watchlist") checks.push(e);
  }
  return checks.sort(newerFirst).slice(0, limit);
}

const MAX_RESULTS = 20;

/** Items whose name or brand contains the query, any state, name prefix first. */
export function search(state: DomainState, query: string): Item[] {
  const q = normalizeText(query);
  if (q === "") return [];
  const rank = (item: Item): number => {
    const name = normalizeText(item.name);
    const brand = item.brand ? normalizeText(item.brand) : "";
    if (name.startsWith(q)) return 0;
    if (name.includes(q)) return 1;
    if (brand.startsWith(q)) return 2;
    if (brand.includes(q)) return 3;
    return -1;
  };
  return [...state.items.values()]
    .map((item) => ({ item, rank: rank(item) }))
    .filter((r) => r.rank >= 0)
    .sort((a, b) => a.rank - b.rank || compareByName(a.item, b.item))
    .slice(0, MAX_RESULTS)
    .map((r) => r.item);
}
