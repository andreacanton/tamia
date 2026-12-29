import { brandKey, priceKey, routeKey, type DomainEvent, type PriceValue } from "./model.ts";
import { PUT_AWAY_MS, byExpiry, lotKey, lotsOf, offersRebuy, tracksCount, tracksExpiry } from "./pantry.ts";
import type { DomainState, Item, Place } from "./project.ts";
import { isDue, noticeStart } from "./schedule.ts";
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

/** The price of every brand of an item at a place, lowest first. */
export const pricesAt = (state: DomainState, itemId: string, placeId: string): readonly PriceValue[] =>
  state.brandPrices.get(priceKey(itemId, placeId)) ?? [];

/** The brands an item has a price for, at any place, in alphabetical order. */
export function brandsOf(state: DomainState, itemId: string): string[] {
  const brands = new Map<string, string>();
  for (const placeId of state.places.keys())
    for (const { brand } of pricesAt(state, itemId, placeId)) if (brand && !brands.has(brandKey(brand))) brands.set(brandKey(brand), brand);
  return [...brands].sort(([a], [b]) => (a < b ? -1 : 1)).map(([, brand]) => brand);
}

const itemsIn = (state: DomainState, itemState: Item["state"]) =>
  [...state.items.values()].filter((i) => i.state === itemState).sort(compareByName);

/**
 * The Home order of an item: `homeOrder`, else for a reminder the legacy `reminderOrder` (a stale one
 * left on an item that is no longer a reminder is ignored), else null when never ordered by hand.
 */
export const homeOrderOf = (item: Item): number | null => item.homeOrder ?? (item.state === "reminder" ? item.reminderOrder : null);

/** Items of one Home section in their Home order: ordered by hand ascending (ties by name), then the never ordered ones by name. */
const homeOrdered = (state: DomainState, itemState: Exclude<Item["state"], "catalog">) => {
  const all = itemsIn(state, itemState);
  const ordered = all.filter((i) => homeOrderOf(i) !== null).sort((a, b) => homeOrderOf(a)! - homeOrderOf(b)! || compareByName(a, b));
  return [...ordered, ...all.filter((i) => homeOrderOf(i) === null)];
};

export interface HomeRow {
  item: Item;
  place: Place | null;
  /** Lowest price at the suggested place. */
  price: PriceValue | null;
}

/** Earlier day first, no date last, ties by name. */
const byDueOn = (a: Item, b: Item) => {
  if (a.dueOn === b.dueOn) return compareByName(a, b);
  if (a.dueOn === null || b.dueOn === null) return a.dueOn === null ? 1 : -1;
  return a.dueOn < b.dueOn ? -1 : 1;
};

/** The memos in their order: the ones ordered by hand, then the never ordered ones by date, the undated last. */
const memoOrdered = (state: DomainState) => {
  const all = homeOrdered(state, "reminder");
  const ordered = all.filter((i) => homeOrderOf(i) !== null);
  return [...ordered, ...all.slice(ordered.length).sort(byDueOn)];
};

const homeRow = (state: DomainState) => (item: Item): HomeRow => {
  const place = suggestedPlace(state, item.id);
  return { item, place, price: place ? priceAt(state, item.id, place.id) : null };
};

export interface MemoView {
  /** To do on the day: undated memos and dated ones from their notice day, in their order. */
  due: HomeRow[];
  /** The others, by date. */
  upcoming: HomeRow[];
}

export function memoView(state: DomainState, today: string): MemoView {
  const memos = memoOrdered(state);
  return {
    due: memos.filter((i) => isDue(i, today)).map(homeRow(state)),
    upcoming: memos.filter((i) => !isDue(i, today)).sort(byDueOn).map(homeRow(state)),
  };
}

export interface HomeView {
  needed: HomeRow[];
  watchlist: HomeRow[];
  /** The memos to do (`memoView().due`). */
  reminders: HomeRow[];
  upcoming: HomeRow[];
}

export function homeView(state: DomainState, today: string): HomeView {
  const { due, upcoming } = memoView(state, today);
  return {
    needed: homeOrdered(state, "needed").map(homeRow(state)),
    watchlist: homeOrdered(state, "watchlist").map(homeRow(state)),
    reminders: due,
    upcoming,
  };
}

/** One lot: an item has a row for each date, so that what is consumed is exactly what is chosen. */
export interface PantryRow {
  /** `lotKey` of the lot. */
  key: string;
  item: Item;
  expiresOn: string | null;
  /** Pieces of the lot; 0 on the only row of a counted item with nothing at home, null when it is not counted. */
  stock: number | null;
  /** On the first row of the item only: it is bought again once. */
  offersRebuy: boolean;
}

export interface PantryView {
  /** Expired or within its notice, by date. */
  toConsume: PantryRow[];
  /** The counted pieces with no date, and the counted items with none left, by name. */
  stock: PantryRow[];
  /** With a date not yet within notice, counted or not, by date. */
  later: PantryRow[];
  /** How many items are followed, also the ones with nothing at home now. */
  tracked: number;
}

export function pantryView(state: DomainState, today: string): PantryView {
  const tracked = [...state.items.values()]
    .filter((i) => i.state !== "reminder" && (tracksExpiry(i.track) || tracksCount(i.track)))
    .sort(compareByName);
  const rows = tracked.flatMap((item): PantryRow[] => {
    const lots = lotsOf(item);
    const counted = tracksCount(item.track);
    if (lots.length === 0 && counted) lots.push({ expiresOn: null, pieces: 0 });
    return lots.map(({ expiresOn, pieces }) => ({ key: lotKey(item.id, expiresOn), item, expiresOn, stock: counted ? pieces : null, offersRebuy: false }));
  });
  // Already by name, which the sort keeps within a day.
  const dated = rows.filter((r) => r.expiresOn !== null).sort(byExpiry);
  const isSoon = (r: PantryRow) => today >= noticeStart(r.expiresOn!, r.item.expiryNoticeDays);
  const toConsume = dated.filter(isSoon);
  const stock = rows.filter((r) => r.expiresOn === null);
  const later = dated.filter((r) => !isSoon(r));
  const seen = new Set<string>();
  for (const r of [...toConsume, ...stock, ...later]) {
    r.offersRebuy = !seen.has(r.item.id) && offersRebuy(r.item);
    seen.add(r.item.id);
  }
  return { toConsume, stock, later, tracked: tracked.length };
}

export interface PutAwayRow {
  item: Item;
  boughtAt: number;
  /** How many days it lasted last time; null the first time. */
  suggestedDays: number | null;
}

/** The recent purchases still to put away, newest first. */
export function putAwayView(state: DomainState, now: number): PutAwayRow[] {
  return [...state.items.values()]
    .filter(
      (i) =>
        i.boughtAt !== null &&
        i.boughtAt > (i.putAwayAt ?? 0) &&
        now - i.boughtAt <= PUT_AWAY_MS &&
        i.state !== "needed" &&
        i.state !== "reminder" &&
        i.track !== "none",
    )
    .sort((a, b) => b.boughtAt! - a.boughtAt! || compareByName(a, b))
    .map((item) => ({ item, boughtAt: item.boughtAt!, suggestedDays: item.shelfDays }));
}

export interface StoreRow {
  item: Item;
  /** Lowest price at this place. */
  price: PriceValue | null;
  /** The price of every brand at this place, lowest first. */
  prices: readonly PriceValue[];
  missingPrice: boolean;
}

export interface ElsewhereRow {
  item: Item;
  place: Place | null;
}

export interface StoreView {
  needed: StoreRow[];
  elsewhere: ElsewhereRow[];
  watchlist: StoreRow[];
  reminders: { item: Item }[];
}

export function storeView(state: DomainState, placeId: string, today: string): StoreView {
  const priced = (item: Item): StoreRow => {
    const price = priceAt(state, item.id, placeId);
    return { item, price, prices: pricesAt(state, item.id, placeId), missingPrice: price === null };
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
    watchlist: itemsIn(state, "watchlist").filter(isHere).map(priced),
    // A repeating memo shows only when due; the others whenever one is at the place.
    reminders: memoOrdered(state)
      .filter((i) => i.placeId === placeId && (i.repeat === null || isDue(i, today)))
      .map((item) => ({ item })),
  };
}

const newerFirst = (a: DomainEvent, b: DomainEvent) =>
  b.at - a.at || (a.clientId < b.clientId ? 1 : a.clientId > b.clientId ? -1 : 0) || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0);

/** A visit to a place lasts while its checks follow each other with no gap longer than this. */
export const VISIT_GAP_MS = 2 * 60 * 60 * 1000;

export interface CartRow {
  item: Item;
  /** Price at this place. */
  price: PriceValue | null;
  /** Time of the check that put the item in the cart. */
  checkedAt: number;
  /**
   * The events of that check (state and quantity, `boughtAt`, or a repeating memo's `doneOn`, next date and
   * Home order; route weight, `checkPlace`): putting the item back undoes exactly these.
   */
  events: DomainEvent[];
}

/**
 * The shared cart of a place, newest check first: the items whose winning check was a Store mode check
 * (`checkAt`) at this place, still checked (the winning `item.state` event is that check's or, for a
 * check of a watchlist item or a repeating memo, which leaves them where they are, the winning `item.boughtAt`
 * or `item.doneOn` event is), and checked
 * during the current visit. A visit is the run of Store mode checks at this place (put back ones included)
 * with no gap over `VISIT_GAP_MS`, ending less than `VISIT_GAP_MS` before `now`; a longer gap starts a new one. Checks by every device count, so
 * everyone at the place sees the same cart. Its size is the route index of the next check there.
 */
export function cartView(state: DomainState, log: readonly DomainEvent[], placeId: string, now: number): CartRow[] {
  // The events of one intent share its time and device, so they identify the check's batch.
  const batchKey = (e: DomainEvent, itemId = e.entityId) => `${e.at}\u0000${e.clientId}\u0000${itemId}`;
  const winners = new Map<string, DomainEvent>();
  // Undoing a check can write back an older `boughtAt` or `doneOn` together with `checkPlace`: only a purchase recorded at its
  // own time is a check, and only a day that does not go back.
  const isCheck = (e: DomainEvent) => {
    if (e.entity !== "item") return false;
    if (e.field === "state") return e.value === "catalog";
    if (e.field === "boughtAt") return e.value === e.at;
    return e.field === "doneOn" && typeof e.value === "string" && (e.prev == null || e.prev <= e.value);
  };
  const checkBatches = new Set<string>();
  /** The checks that moved their item to the catalog. */
  const moved = new Set<string>();
  for (const e of log) {
    if (e.entity !== "item" || (e.field !== "state" && e.field !== "boughtAt" && e.field !== "doneOn" && e.field !== "checkPlace")) continue;
    if (isCheck(e)) checkBatches.add(batchKey(e));
    if (isCheck(e) && e.field === "state") moved.add(batchKey(e));
    const key = `${e.entityId}\u0000${e.field}`;
    const current = winners.get(key);
    if (!current || newerFirst(e, current) < 0) winners.set(key, e);
  }
  // Every check made here, also the ones put back or superseded since: together they make the visits.
  const checkTimes = log
    .filter((e) => e.entity === "item" && e.field === "checkPlace" && e.value === placeId && checkBatches.has(batchKey(e)))
    .map((e) => e.at)
    .sort((a, b) => b - a);
  const latest = checkTimes[0];
  if (latest === undefined || now - latest > VISIT_GAP_MS) return [];
  let start = latest;
  for (const at of checkTimes) {
    if (start - at > VISIT_GAP_MS) break;
    start = at;
  }
  const candidates: { item: Item; check: DomainEvent }[] = [];
  for (const check of winners.values()) {
    if (check.field !== "checkPlace" || check.value !== placeId || check.at < start) continue;
    const item = state.items.get(check.entityId);
    if (!item || item.state === "needed") continue;
    // A needed item also records its purchase: moved elsewhere by hand since, it is no longer checked.
    const field = item.state === "catalog" || moved.has(batchKey(check)) ? "state" : item.state === "watchlist" ? "boughtAt" : "doneOn";
    const checked = winners.get(`${check.entityId}\u0000${field}`);
    if (!checked || !isCheck(checked) || batchKey(checked) !== batchKey(check)) continue;
    candidates.push({ item, check });
  }
  candidates.sort((a, b) => newerFirst(a.check, b.check));
  const rows: CartRow[] = [];
  const byBatch = new Map<string, CartRow>();
  for (const { item, check } of candidates) {
    const row: CartRow = { item, price: priceAt(state, item.id, placeId), checkedAt: check.at, events: [] };
    rows.push(row);
    byBatch.set(batchKey(check), row);
  }
  const routeSuffix = routeKey("", placeId);
  for (const e of log) {
    const itemId =
      e.entity === "item" ? e.entityId : e.entity === "route" && e.entityId.endsWith(routeSuffix) ? e.entityId.slice(0, -routeSuffix.length) : null;
    if (itemId !== null) byBatch.get(batchKey(e, itemId))?.events.push(e);
  }
  return rows;
}

const MAX_RESULTS = 20;

/** Items whose name, brands or note contain the query, any state: name prefix first, then name, then brand or note. */
export function search(state: DomainState, query: string): Item[] {
  const q = normalizeText(query);
  if (q === "") return [];
  const rank = (item: Item): number => {
    const name = normalizeText(item.name);
    if (name.startsWith(q)) return 0;
    if (name.includes(q)) return 1;
    if (normalizeText(item.note).includes(q) || brandsOf(state, item.id).some((b) => brandKey(b).includes(q))) return 2;
    return -1;
  };
  return [...state.items.values()]
    .map((item) => ({ item, rank: rank(item) }))
    .filter((r) => r.rank >= 0)
    .sort((a, b) => a.rank - b.rank || compareByName(a.item, b.item))
    .slice(0, MAX_RESULTS)
    .map((r) => r.item);
}
