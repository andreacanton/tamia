import { parseEntry, parseMemoEntry, thresholdFor } from "./entry.ts";
import { DomainError } from "./errors.ts";
import {
  DEFAULT_RADIUS_M,
  ITEM_FIELDS,
  MAX_BRAND,
  MAX_CENTS,
  MAX_TEXT,
  UNITS,
  brandKey,
  currentPrice,
  priceKey,
  routeKey,
  type DomainEvent,
  type Entity,
  type ItemFields,
  type ItemState,
  type PlaceFields,
  type Position,
} from "./model.ts";
import {
  DEFAULT_EXPIRY_NOTICE_DAYS,
  MAX_BOUGHT_LOTS,
  MAX_STOCK,
  TRACKS,
  byExpiry,
  fitLots,
  isShelfDays,
  isStock,
  lotKey,
  lotsOf,
  tracksCount,
  tracksExpiry,
  type Lot,
  type Track,
} from "./pantry.ts";
import { unitPrice, type QuantityUnit } from "./price.ts";
import type { DomainState, Item, Place } from "./project.ts";
import { normalizeQuantity, quantityCount } from "./quantity.ts";
import { addInterval, daysBetween, isCalendarDay, isNoticeDays, isRepeat, nextDue, sameRepeat, shortestInterval, type Repeat } from "./schedule.ts";
import { normalizeText } from "./text.ts";
import { fallbackPlace, homeOrderOf, homeView, pricesAt, storeView } from "./views.ts";

export interface PlanContext {
  now: number;
  clientId: string;
  newId(): string;
  /** The author's local calendar day, `YYYY-MM-DD`. */
  today: string;
}

const PANTRY_FIELDS = ["track", "expiryNoticeDays", "stockMin"] as const;
/** The pantry fields edited by hand; `shelfDays` and `putAwayAt` are written only by putting a purchase away. */
type Pantry = Pick<ItemFields, (typeof PANTRY_FIELDS)[number]>;

/** An edit of an item; `lots` replaces all that is at home. */
export type ItemEdit = Partial<ItemFields> & { lots?: readonly Lot[] };

/** The item fields edited in the item sheet, with the lots as it shows them (`lotsOf`); the preferred place is in `saveItem` on its own. */
export type SheetFields = Pick<
  ItemFields,
  "name" | "quantity" | "unit" | "state" | "threshold" | "note" | "dueOn" | "repeat" | "noticeDays" | keyof Pantry
> & { lots: readonly Lot[] };

/** A shelf price as typed; one with no brand (or a blank one) stands on its own next to those of the brands. */
export interface PriceEntry {
  brand?: string;
  amountCents: number;
  quantity: number;
  quantityUnit: QuantityUnit;
  observedOn: string;
}

/** What the item sheet changes at one place. The steps apply in this order: unlink, available, clear, prices. */
export interface PlaceChange {
  placeId: string;
  unlink?: boolean;
  available?: boolean;
  /** Brands whose price is removed; "" is the price with no brand. */
  clear?: readonly string[];
  prices?: readonly PriceEntry[];
}

export type Intent =
  /** Quick add: an item to buy by default, or a memo (`as: "reminder"`), each with its own reading of the text. */
  | { type: "add"; text: string; as?: "needed" | "reminder" }
  | { type: "setState"; itemId: string; state: ItemState }
  | { type: "editItem"; itemId: string; fields: ItemEdit }
  /**
   * Everything the item sheet saves, as one batch or not at all. `opened` holds the fields as they were
   * when the sheet opened: a field still equal to it was not touched by the user and is not written, so
   * a change made meanwhile on another phone survives; of the lots, only the days that differ are written. A change that fits the sheet but no longer the item,
   * as another phone left it, is dropped. For an item that was not a memo, the sheet gives
   * no schedule (`dueOn` and `repeat` null, `noticeDays` 0). `places` applies in order, then `preferredPlaceId`
   * (set only when the user moved the star).
   */
  | { type: "saveItem"; itemId: string; opened: SheetFields; fields: SheetFields; places: readonly PlaceChange[]; preferredPlaceId?: string }
  | { type: "check"; itemId: string }
  /** Takes pieces away from lots at home, several in one batch. The state of the items stays. */
  | { type: "consume"; items: readonly ({ itemId: string } & Lot)[] }
  /**
   * Puts a purchase away as one or more lots, next to those at home: each with its expiry date, how many pieces, or
   * both, which also says what to follow.
   */
  | { type: "putAway"; itemId: string; lots: readonly { expiresOn?: string; pieces?: number }[] }
  /**
   * The dates of what was just bought, written at the shop for "Metti via" to take, each with its pieces; none takes them back. A day
   * written twice is one date with the pieces added.
   */
  | { type: "setBoughtExpiry"; itemId: string; lots: readonly { expiresOn: string; pieces: number }[] }
  /** Leaves a purchase out of what is to put away, this time only. */
  | { type: "skipPutAway"; itemId: string }
  /** Nothing to follow of this item, now and after the next purchases. */
  | { type: "stopTracking"; itemId: string }
  /** Removes an item from every view. The log keeps its history, so an undo brings it back whole. */
  | { type: "deleteItem"; itemId: string }
  /** Check in Store mode, from any section: `index` is the size of the place's cart before this check (see `cartView`). */
  | { type: "checkAt"; itemId: string; placeId: string; index: number }
  | { type: "move"; placeId: string; itemId: string; to: number }
  /** Moves an item to index `to` of its Home section (needed, watchlist or reminders): one order for the household. */
  | { type: "moveHome"; itemId: string; to: number }
  | { type: "undo"; events: DomainEvent[] }
  | { type: "addPlace"; name: string; position?: Position | null; radius?: number; favorite?: boolean }
  | { type: "editPlace"; placeId: string; fields: Partial<PlaceFields> }
  /**
   * Removes a place from every view, with its prices, links and route. An item that preferred it moves to
   * `fallbackPlace`, else has none. The log keeps the history, so an undo brings everything back.
   */
  | { type: "deletePlace"; placeId: string }
  /** Replaces the price of that brand at that place; the other brands keep theirs. */
  | ({ type: "setPrice"; itemId: string; placeId: string } & PriceEntry)
  /** Clears the price of one brand ("" is the one with no brand), or of all of them when `brand` is left out. */
  | { type: "clearPrice"; itemId: string; placeId: string; brand?: string }
  | { type: "setAvailable"; itemId: string; placeId: string; available: boolean }
  /** Clears the prices and the availability at a place; a preferred place hands over to `fallbackPlace`. */
  | { type: "unlinkPlace"; itemId: string; placeId: string };

/** Weight of the learned route moves this much towards the new check index. */
const EMA_ALPHA = 0.3;

const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);

/** Collects the events of one intent, filling in `prev` from the current state. */
class Emitter {
  readonly events: DomainEvent[] = [];
  constructor(
    readonly state: DomainState,
    readonly ctx: PlanContext,
  ) {}

  set(entity: Entity, entityId: string, field: string, value: unknown): void {
    const event: Record<string, unknown> = {
      id: this.ctx.newId(),
      entity,
      entityId,
      field,
      value,
      at: this.ctx.now,
      clientId: this.ctx.clientId,
    };
    const prev = this.state.get(entity, entityId, field);
    if (prev !== undefined) event.prev = prev;
    this.events.push(event as DomainEvent);
  }

  /** Emits only when `value` differs from `current`. */
  setIfChanged(entity: Entity, entityId: string, field: string, value: unknown, current: unknown): void {
    if (!same(value, current)) this.set(entity, entityId, field, value);
  }
}

function itemOf(state: DomainState, itemId: string): Item {
  const item = state.items.get(itemId);
  if (!item) throw new DomainError("Articolo non trovato.");
  return item;
}

function placeOf(state: DomainState, placeId: string): Place {
  const place = state.places.get(placeId);
  if (!place) throw new DomainError("Posto non trovato.");
  return place;
}

function checkMaxText(value: string, subject: string, adj: "lungo" | "lunga" = "lungo"): string {
  if (value.length > MAX_TEXT) throw new DomainError(`${subject} è troppo ${adj} (massimo ${MAX_TEXT} caratteri).`);
  return value;
}

function checkCents(value: unknown, subject: string, adj: "alto" | "alta" = "alto"): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0) {
    throw new DomainError(`${subject} non è ${adj === "alta" ? "valida" : "valido"}.`);
  }
  if (value > MAX_CENTS) throw new DomainError(`${subject} è troppo ${adj} (massimo ${MAX_CENTS / 100} €).`);
  return value;
}

const cleanName = (name: unknown, emptyMessage: string, subject: string): string => {
  if (typeof name !== "string" || name.trim() === "") throw new DomainError(emptyMessage);
  return checkMaxText(name.trim().replace(/\s+/g, " "), subject);
};

function checkEvents(state: DomainState, ctx: PlanContext, itemId: string): Emitter {
  const item = itemOf(state, itemId);
  const out = new Emitter(state, ctx);
  if (item.state === "reminder" && item.repeat) repeatMemo(out, item, item.repeat);
  else if (item.state === "reminder") setItemState(out, item, "catalog");
  else if (item.state !== "catalog") {
    if (item.state === "needed") setItemState(out, item, "catalog");
    out.set("item", itemId, "boughtAt", ctx.now);
    // A new purchase: the date of the last one is not its date.
    out.setIfChanged("item", itemId, "boughtExpiry", null, item.boughtExpiry);
    // What the list said ("3") is not lost with the quantity: it is the pieces to start from.
    const count = quantityCount(item.quantity);
    out.setIfChanged("item", itemId, "boughtPieces", count !== null && count > 1 ? count : null, item.boughtPieces);
  }
  return out;
}

/** A check of a repeating memo: it stays a memo, moves to its next date and comes back on top of the others. */
function repeatMemo(out: Emitter, item: Item, repeat: Repeat): void {
  const { today } = out.ctx;
  // Always written, even when unchanged: the cart finds a check by this event (see `cartView`).
  out.set("item", item.id, "doneOn", today);
  out.setIfChanged("item", item.id, "dueOn", nextDue(repeat, item.dueOn, today), item.dueOn);
  const orders = [...out.state.items.values()]
    .filter((i) => i.state === "reminder" && i.id !== item.id)
    .map(homeOrderOf)
    .filter((order) => order !== null);
  out.setIfChanged("item", item.id, "homeOrder", orders.length > 0 ? Math.min(...orders) - 1 : 0, item.homeOrder);
}

type Schedule = Pick<ItemFields, "dueOn" | "repeat" | "noticeDays">;
const NO_SCHEDULE: Schedule = { dueOn: null, repeat: null, noticeDays: 0 };

/** One value of a schedule field coming from an edit, checked on its own. */
function scheduleValue(field: keyof Schedule, raw: unknown): unknown {
  if (field === "noticeDays") {
    if (!isNoticeDays(raw)) throw new DomainError("Il preavviso non è valido.");
    return raw;
  }
  if (raw === null) return null;
  if (field === "dueOn") {
    if (!isCalendarDay(raw)) throw new DomainError("La data non è valida.");
    return raw;
  }
  // The anchor is the domain's own: one passed back with the repetition is dropped.
  const { anchor: _, ...repeat } = raw as Repeat;
  if (typeof raw !== "object" || !isRepeat(repeat)) throw new DomainError("La ripetizione non è valida.");
  return repeat;
}

/** The schedule an edit leaves on an item that will be in `state`; undefined when the edit has nothing to write. */
function editedSchedule(item: Item, state: ItemState, edit: Partial<Schedule>): Schedule | undefined {
  if (Object.keys(edit).length === 0) return undefined;
  if (state !== "reminder") {
    if (edit.dueOn || edit.repeat || edit.noticeDays) throw new DomainError("Solo un promemoria può avere una data, una ripetizione o un preavviso.");
    return undefined;
  }
  // What a memo to be has on it is stale: it starts with no schedule.
  const before: Schedule = item.state === "reminder" ? { dueOn: item.dueOn, repeat: item.repeat, noticeDays: item.noticeDays } : NO_SCHEDULE;
  const next = { ...before, ...(edit.dueOn === null && NO_SCHEDULE), ...edit };
  const { dueOn, repeat, noticeDays } = next;
  if (edit.dueOn && edit.dueOn !== before.dueOn && (edit.dueOn < "2000-01-01" || edit.dueOn > "2100-12-31")) {
    throw new DomainError("La data deve essere tra il 2000 e il 2100.");
  }
  if (repeat && !dueOn) throw new DomainError("Per ripetere un promemoria serve una data.");
  if (noticeDays > 0 && !dueOn) throw new DomainError("Per il preavviso serve una data.");
  if (repeat && noticeDays >= shortestInterval(repeat)) throw new DomainError("Il preavviso deve essere più corto della ripetizione.");
  return { ...next, repeat: anchored(repeat, before, dueOn) };
}

/** `repeat` with its anchor: a new date or repetition counted from the due day starts a new series. */
function anchored(repeat: Repeat | null, before: Schedule, dueOn: string | null): Repeat | null {
  if (!repeat) return null;
  if (before.repeat && sameRepeat(before.repeat, repeat) && (repeat.from === "done" || dueOn === before.dueOn)) return before.repeat;
  const { every, unit, from } = repeat;
  return from === "due" ? { every, unit, from, anchor: dueOn! } : { every, unit, from };
}

function setSchedule(out: Emitter, item: Item, { dueOn, repeat, noticeDays }: Schedule): void {
  out.setIfChanged("item", item.id, "dueOn", dueOn, item.dueOn);
  out.setIfChanged("item", item.id, "repeat", repeat, item.repeat);
  out.setIfChanged("item", item.id, "noticeDays", noticeDays, item.noticeDays);
}

const checkDateRange = (day: string): void => {
  if (day < "2000-01-01" || day > "2100-12-31") throw new DomainError("La data deve essere tra il 2000 e il 2100.");
};

const checkPieces = (pieces: unknown): void => {
  if (!Number.isInteger(pieces) || (pieces as number) < 1) throw new DomainError("Il numero di pezzi non è valido.");
};

/** One value of a pantry field coming from an edit, checked on its own. */
function pantryValue(field: keyof Pantry, raw: unknown): unknown {
  if (field === "expiryNoticeDays") {
    if (!isNoticeDays(raw)) throw new DomainError("Il preavviso non è valido.");
  } else if (raw !== null) {
    if (field === "track" && !TRACKS.includes(raw as Track)) throw new DomainError("La scelta di cosa seguire non è valida.");
    if (field === "stockMin" && !isStock(raw)) throw new DomainError("La soglia dei pezzi non è valida.");
  }
  return raw;
}

const MAX_STOCK_ERROR = `Il numero di pezzi è troppo alto (massimo ${MAX_STOCK}).`;
const NO_EXPIRY_ERROR = "Per una scadenza va scelto di seguire la scadenza.";
const NO_COUNT_ERROR = "Per contare i pezzi va scelto di seguire la quantità.";

const total = (lots: readonly Lot[]): number => lots.reduce((sum, lot) => sum + lot.pieces, 0);

function checkExpiry(day: unknown): void {
  if (!isCalendarDay(day)) throw new DomainError("La data di scadenza non è valida.");
  checkDateRange(day);
}

/** Writes the lots that change so that `lots` is all there is at home of the item. */
function setLots(out: Emitter, item: Item, lots: readonly Lot[]): void {
  const old = piecesByDay(item.lots);
  const next = piecesByDay(lots);
  for (const day of new Set([...old.keys(), ...next.keys()])) {
    out.setIfChanged("lot", lotKey(item.id, day), "pieces", next.get(day) ?? 0, old.get(day) ?? 0);
  }
}

function piecesByDay(lots: readonly Lot[]): Map<string | null, number> {
  const out = new Map<string | null, number>();
  for (const { expiresOn, pieces } of lots) out.set(expiresOn, (out.get(expiresOn) ?? 0) + pieces);
  return out;
}

/** What `lots` has that an item followed by `track` cannot hold, as a message; null when they fit. */
function misfit(lots: readonly Lot[], track: Track | null): string | null {
  const some = lots.filter((lot) => lot.pieces > 0);
  if (!tracksExpiry(track) && some.some((lot) => lot.expiresOn !== null)) return NO_EXPIRY_ERROR;
  return !tracksCount(track) && some.some((lot) => lot.expiresOn === null) ? NO_COUNT_ERROR : null;
}

/**
 * What an edit of the pantry leaves at home; undefined when it does not say. A new choice of what to follow turns
 * the lots into those it can hold, so that following something again later does not bring back old data.
 */
function editedLots(item: Item, edit: Partial<Pantry>, lots: readonly Lot[] | undefined): Lot[] | undefined {
  const track = edit.track !== undefined ? edit.track : item.track;
  if ((edit.stockMin ?? null) !== null && !tracksCount(track)) throw new DomainError(NO_COUNT_ERROR);
  if (!lots) return edit.track === undefined ? undefined : fitLots(lotsOf(item), track);
  for (const { expiresOn, pieces } of lots) {
    if (!isStock(pieces)) throw new DomainError("Il numero di pezzi non è valido.");
    if (expiresOn !== null && !item.lots.some((lot) => lot.expiresOn === expiresOn)) checkExpiry(expiresOn);
  }
  if (total(lots) > MAX_STOCK) throw new DomainError(MAX_STOCK_ERROR);
  const wrong = misfit(lots, track);
  if (wrong) throw new DomainError(wrong);
  return fitLots(lots, track);
}

/** The lots an item sheet saves over those the item has now: only the days the user changed. Undefined when none. */
function savedLots(item: Item, opened: SheetFields, fields: SheetFields, chosen: Track | null | undefined): readonly Lot[] | undefined {
  const track = chosen !== undefined ? chosen : item.track;
  const follows = (t: Track | null) => tracksExpiry(t) || tracksCount(t);
  // A choice made here, on an item another phone stopped following: what the sheet shows at home goes with it.
  if (chosen !== undefined && follows(opened.track) && !follows(item.track)) return fields.lots;
  const before = piecesByDay(opened.lots);
  const after = piecesByDay(fields.lots);
  const days = [...new Set([...before.keys(), ...after.keys()])].filter((day) => (before.get(day) ?? 0) !== (after.get(day) ?? 0));
  if (days.length === 0) return undefined;
  // What never fitted the sheet is left for `editItem` to refuse.
  if (misfit(fields.lots, fields.track)) return fields.lots;
  const lots = piecesByDay(lotsOf(item));
  for (const expiresOn of days) {
    const pieces = after.get(expiresOn) ?? 0;
    // Dropped when another phone changed what is followed since.
    if (!misfit([{ expiresOn, pieces }], track)) lots.set(expiresOn, pieces);
  }
  return fitLots([...lots].map(([expiresOn, pieces]) => ({ expiresOn, pieces })), track);
}

function consume(state: DomainState, ctx: PlanContext, items: Extract<Intent, { type: "consume" }>["items"]): DomainEvent[] {
  if (items.length === 0) throw new DomainError("Scegli cosa consumare.");
  if (new Set(items.map((i) => lotKey(i.itemId, i.expiresOn))).size !== items.length) throw new DomainError("Lo stesso articolo è indicato due volte.");
  const out = new Emitter(state, ctx);
  for (const itemId of new Set(items.map((i) => i.itemId))) {
    const item = itemOf(state, itemId);
    const lots = piecesByDay(lotsOf(item));
    for (const { expiresOn, pieces } of items.filter((i) => i.itemId === itemId)) {
      checkPieces(pieces);
      lots.set(expiresOn, Math.max(0, (lots.get(expiresOn) ?? 0) - pieces));
    }
    setLots(out, item, [...lots].map(([expiresOn, pieces]) => ({ expiresOn, pieces })));
  }
  return out.events;
}

/** The last purchase is dealt with, also when the phone that bought it has its clock ahead of this one. */
const setPutAway = (out: Emitter, item: Item): void => {
  out.set("item", item.id, "putAwayAt", Math.max(out.ctx.now, item.boughtAt ?? 0));
  out.setIfChanged("item", item.id, "boughtExpiry", null, item.boughtExpiry);
  out.setIfChanged("item", item.id, "boughtPieces", null, item.boughtPieces);
};

function putAway(state: DomainState, ctx: PlanContext, { itemId, lots }: Extract<Intent, { type: "putAway" }>): DomainEvent[] {
  const item = itemOf(state, itemId);
  if (lots.length === 0 || lots.some((lot) => lot.expiresOn === undefined && lot.pieces === undefined)) {
    throw new DomainError("Scrivi la scadenza o quanti pezzi.");
  }
  for (const { expiresOn, pieces } of lots) {
    if (expiresOn !== undefined) checkExpiry(expiresOn);
    if (pieces !== undefined) checkPieces(pieces);
  }
  const expiry = tracksExpiry(item.track) || lots.some((lot) => lot.expiresOn !== undefined);
  const count = tracksCount(item.track) || lots.some((lot) => lot.pieces !== undefined);
  const track: Track = expiry && count ? "both" : expiry ? "expiry" : "count";
  const added = lots.map(({ expiresOn = null, pieces = 1 }) => ({ expiresOn, pieces })).sort(byExpiry);
  const next = [...lotsOf(item), ...added];
  if (count && total(next) > MAX_STOCK) throw new DomainError(MAX_STOCK_ERROR);
  const out = new Emitter(state, ctx);
  out.setIfChanged("item", item.id, "track", track, item.track);
  setLots(out, item, fitLots(next, track));
  // Of several dates the first: the next proposal errs on the safe side.
  const first = added[0]!.expiresOn;
  const shelfDays = first === null ? null : daysBetween(ctx.today, first);
  if (isShelfDays(shelfDays)) out.setIfChanged("item", item.id, "shelfDays", shelfDays, item.shelfDays);
  setPutAway(out, item);
  return out.events;
}

function stopTracking(state: DomainState, ctx: PlanContext, itemId: string): DomainEvent[] {
  const item = itemOf(state, itemId);
  const out = new Emitter(state, ctx);
  out.setIfChanged("item", itemId, "track", "none", item.track);
  setLots(out, item, []);
  setPutAway(out, item);
  return out.events;
}

function add(state: DomainState, ctx: PlanContext, text: string): DomainEvent[] {
  const parsed = parseEntry(text);
  const name = cleanName(parsed.name, "Scrivi il nome dell'articolo.", "Il nome dell'articolo");
  if (parsed.quantity !== null) checkMaxText(parsed.quantity, "La quantità", "lunga");
  if (parsed.threshold !== null) checkCents(parsed.threshold.cents, "La soglia", "alta");
  const key = normalizeText(name);
  const existing = [...state.items.values()].find((i) => normalizeText(i.name) === key);
  if (existing?.state === "reminder") throw new DomainError("C'è già un promemoria con questo nome.");
  if (existing) {
    const nextThreshold = parsed.threshold ? thresholdFor(existing, parsed.threshold) : null;
    if (nextThreshold) checkMaxText(nextThreshold.note, "La nota", "lunga");
    const out = new Emitter(state, ctx);
    setItemState(out, existing, "needed");
    if (nextThreshold) {
      if (nextThreshold.threshold !== null) out.setIfChanged("item", existing.id, "threshold", nextThreshold.threshold, existing.threshold);
      out.setIfChanged("item", existing.id, "note", nextThreshold.note, existing.note);
    }
    // Already to buy and written again with no quantity: one more. Free text ("500 g") has no "one more".
    const count = existing.state === "needed" && !parsed.threshold ? quantityCount(existing.quantity) : null;
    const quantity = parsed.quantity ?? (count === null ? null : String(count + 1));
    if (quantity !== null) out.setIfChanged("item", existing.id, "quantity", quantity, existing.quantity);
    return out.events;
  }
  const id = ctx.newId();
  const unit = parsed.threshold?.unit ?? "piece";
  const out = new Emitter(state, ctx);
  out.set("item", id, "name", name);
  out.set("item", id, "unit", unit);
  out.set("item", id, "state", "needed");
  out.set("item", id, "threshold", parsed.threshold?.cents ?? null);
  out.set("item", id, "note", "");
  out.set("item", id, "quantity", parsed.quantity);
  return out.events;
}

/**
 * Quick add of a memo, on the memo of that name if there is one: an article of that name is another thing and
 * is never turned into a memo. A repetition in the text sets it and the first date, one repetition from today;
 * without one, a memo is left as it is.
 */
function addMemo(state: DomainState, ctx: PlanContext, text: string): DomainEvent[] {
  const parsed = parseMemoEntry(text);
  const name = cleanName(parsed.name, "Scrivi il nome del promemoria.", "Il nome del promemoria");
  const { repeat } = parsed;
  const dueOn = repeat && addInterval(ctx.today, repeat.every, repeat.unit);
  const key = normalizeText(name);
  const existing = [...state.items.values()].find((i) => normalizeText(i.name) === key);
  if (existing && existing.state !== "reminder") throw new DomainError("C'è già un articolo con questo nome.");
  if (existing) {
    if (!repeat) return [];
    // The text says how often, not from which day: a memo keeps its own choice, and its notice while it fits.
    const from = existing.repeat?.from || repeat.from;
    const noticeDays = existing.noticeDays < shortestInterval(repeat) ? existing.noticeDays : 0;
    return editItem(state, ctx, existing.id, { state: "reminder", dueOn, repeat: { ...repeat, from }, noticeDays });
  }
  const id = ctx.newId();
  const out = new Emitter(state, ctx);
  out.set("item", id, "name", name);
  out.set("item", id, "unit", "piece");
  out.set("item", id, "state", "reminder");
  out.set("item", id, "threshold", null);
  out.set("item", id, "note", "");
  out.set("item", id, "quantity", null);
  out.set("item", id, "reminderSince", ctx.now);
  if (repeat) {
    out.set("item", id, "dueOn", dueOn);
    out.set("item", id, "repeat", repeat);
  }
  return out.events;
}

function editItem(state: DomainState, ctx: PlanContext, itemId: string, fields: ItemEdit): DomainEvent[] {
  const item = itemOf(state, itemId);
  const movingToCatalog = fields.state === "catalog" && item.state !== "catalog";
  const changes: [string, unknown][] = [];
  const scheduleEdit: Record<string, unknown> = {};
  const pantryEdit: Record<string, unknown> = {};
  for (const [field, raw] of Object.entries(fields)) {
    if (raw === undefined || field === "lots") continue;
    if (!(ITEM_FIELDS as string[]).includes(field)) throw new DomainError("Campo dell'articolo sconosciuto.");
    if (field === "dueOn" || field === "repeat" || field === "noticeDays") {
      scheduleEdit[field] = scheduleValue(field, raw);
      continue;
    }
    if ((PANTRY_FIELDS as readonly string[]).includes(field)) {
      pantryEdit[field] = pantryValue(field as keyof Pantry, raw);
      continue;
    }
    if (field === "shelfDays" || field === "putAwayAt" || field === "boughtExpiry" || field === "boughtPieces") throw new DomainError("Questo dato si scrive solo mettendo via la spesa.");
    if (field === "doneOn") throw new DomainError("L'ultima volta si scrive solo spuntando il promemoria.");
    if (field === "reminderSince") throw new DomainError("La data di creazione del promemoria non si può modificare.");
    if (field === "checkPlace") throw new DomainError("Il luogo della spunta si scrive solo spuntando in un luogo.");
    let value: unknown = raw;
    if (field === "name") value = cleanName(raw, "Il nome dell'articolo non può essere vuoto.", "Il nome dell'articolo");
    if (field === "note") {
      if (typeof raw !== "string") throw new DomainError("La nota non è valida.");
      value = checkMaxText(raw, "La nota", "lunga");
    }
    if (field === "unit" && !UNITS.includes(raw as never)) throw new DomainError("Unità non valida.");
    if (field === "placeId" && raw !== null) placeOf(state, raw as string);
    if (field === "placeId" && raw === null && item.placeId !== null && isTiedToPlaces(state, itemId)) {
      throw new DomainError("Un articolo con luoghi collegati ha sempre un luogo preferito.");
    }
    if (field === "threshold" && raw !== null) value = checkCents(raw, "La soglia", "alta");
    if (field === "quantity") {
      if (raw !== null && typeof raw !== "string") throw new DomainError("Quantità non valida.");
      if (movingToCatalog) continue;
      const quantity = normalizeQuantity(raw);
      value = quantity === null ? null : checkMaxText(quantity, "La quantità", "lunga");
    }
    changes.push([field, value]);
  }
  const nextState = fields.state ?? item.state;
  const schedule = editedSchedule(item, nextState, scheduleEdit as Partial<Schedule>);
  changes.push(...Object.entries(pantryEdit));
  const lots = editedLots(item, pantryEdit as Partial<Pantry>, fields.lots);
  const out = new Emitter(state, ctx);
  for (const [field, value] of changes) {
    if (field !== "state") out.setIfChanged("item", itemId, field, value, item[field as keyof ItemFields]);
  }
  if (lots) setLots(out, item, lots);
  // Last, and writing the schedule once: entering or leaving the memos resets it, unless the edit sets it.
  if (fields.state !== undefined) setItemState(out, item, fields.state, schedule);
  else if (schedule) setSchedule(out, item, schedule);
  return out.events;
}

/**
 * New weights that make `order` strict after moving the item at index `to` there, where `weights`
 * are the current weights in that order (undefined when unset). It writes the fewest weights: the
 * moved item alone when it fits strictly between its new neighbours, otherwise the smallest
 * contiguous run around it. Unweighted items stay unweighted unless a weighted item would otherwise
 * sort before them. Returns the index and new weight of each item in the run.
 */
function weightRun(weights: (number | undefined)[], to: number): { index: number; weight: number }[] {
  const isFixed = (k: number) => k !== to && weights[k] !== undefined;
  let lastWeighted = to;
  weights.forEach((w, k) => {
    if (w !== undefined) lastWeighted = Math.max(lastWeighted, k);
  });
  // Unweighted items before a weighted one must get a weight, or they would sort after it.
  let first = to;
  let last = to;
  for (let k = 0; k <= lastWeighted; k++) {
    if (k !== to && weights[k] === undefined) {
      first = Math.min(first, k);
      last = Math.max(last, k);
    }
  }
  const strictOutside = (s: number, e: number) => {
    let prev: number | undefined;
    for (let k = 0; k <= lastWeighted; k++) {
      if (k >= s && k <= e) continue;
      const w = weights[k]!;
      if (prev !== undefined && w <= prev) return false;
      prev = w;
    }
    return true;
  };
  let run: [number, number] | null = null;
  for (let len = last - first + 1; len <= lastWeighted + 1 && !run; len++) {
    for (let s = Math.max(0, last - len + 1); s <= first && s + len - 1 <= lastWeighted; s++) {
      if (strictOutside(s, s + len - 1)) {
        run = [s, s + len - 1];
        break;
      }
    }
  }
  const [s, e] = run ?? [0, lastWeighted];
  const left = s > 0 && isFixed(s - 1) ? weights[s - 1]! : undefined;
  const right = e < lastWeighted ? weights[e + 1]! : undefined;
  const count = e - s + 1;
  const out: { index: number; weight: number }[] = [];
  for (let k = s; k <= e; k++) {
    const j = k - s;
    const weight =
      left !== undefined && right !== undefined
        ? left + ((right - left) * (j + 1)) / (count + 1)
        : left !== undefined
          ? left + j + 1
          : right !== undefined
            ? right - (count - j)
            : j;
    out.push({ index: k, weight });
  }
  return out;
}

/** The ids of `ids` with `itemId` moved to index `to`, or null when it is already there. */
function reorder(ids: string[], itemId: string, to: number): string[] | null {
  if (!Number.isInteger(to) || to < 0 || to >= ids.length) throw new DomainError("Posizione non valida.");
  const from = ids.indexOf(itemId);
  if (to === from) return null;
  const order = [...ids];
  order.splice(from, 1);
  order.splice(to, 0, itemId);
  return order;
}

/** Moves an item to index `to` of the route order of a place, writing the fewest route weights (see `weightRun`). */
function move(state: DomainState, ctx: PlanContext, i: Extract<Intent, { type: "move" }>): DomainEvent[] {
  itemOf(state, i.itemId);
  placeOf(state, i.placeId);
  const ids = storeView(state, i.placeId, ctx.today).needed.map((r) => r.item.id);
  if (!ids.includes(i.itemId)) return [];
  const order = reorder(ids, i.itemId, i.to);
  if (!order) return [];
  const weights = order.map((id) => state.routes.get(routeKey(id, i.placeId)));
  const out = new Emitter(state, ctx);
  for (const { index, weight } of weightRun(weights, i.to))
    out.setIfChanged("route", routeKey(order[index]!, i.placeId), "weight", weight, weights[index]);
  return out.events;
}

/**
 * Moves an item to index `to` of its Home section, writing the fewest `homeOrder` values (see `weightRun`).
 * The current weights are the Home orders (`homeOrderOf`, legacy `reminderOrder` included), so a legacy
 * order that is kept is copied into `homeOrder` only when its item is part of the rewritten run.
 */
function moveHome(state: DomainState, ctx: PlanContext, i: Extract<Intent, { type: "moveHome" }>): DomainEvent[] {
  const item = itemOf(state, i.itemId);
  const view = homeView(state, ctx.today);
  const rows = item.state === "needed" ? view.needed : item.state === "watchlist" ? view.watchlist : item.state === "reminder" ? view.reminders : null;
  if (!rows) throw new DomainError("L'articolo non è nella lista di casa.");
  // An upcoming memo has no place to be moved in.
  if (!rows.some((r) => r.item.id === i.itemId)) return [];
  const order = reorder(rows.map((r) => r.item.id), i.itemId, i.to);
  if (!order) return [];
  const items = order.map((id) => state.items.get(id)!);
  const weights = items.map((it) => homeOrderOf(it) ?? undefined);
  const out = new Emitter(state, ctx);
  for (const { index, weight } of weightRun(weights, i.to)) out.setIfChanged("item", order[index]!, "homeOrder", weight, items[index]!.homeOrder);
  return out.events;
}

/**
 * Emits a change of state; an item entering a Home section loses its Home order, so it goes after the
 * ordered items (also the legacy reminder order when it becomes a reminder), and an item moving to the
 * catalog clears its quantity. A check keeps the order, so undoing it puts the item back in its place.
 * Entering or leaving the memos resets the schedule (`schedule` overrides the reset); `doneOn` stays.
 */
function setItemState(out: Emitter, item: Item, state: ItemState, schedule?: Schedule): void {
  const entering = state === "reminder" && item.state !== "reminder";
  const leaving = state !== "reminder" && item.state === "reminder";
  out.setIfChanged("item", item.id, "state", state, item.state);
  if (state !== item.state && state !== "catalog") out.setIfChanged("item", item.id, "homeOrder", null, item.homeOrder);
  if (state === "reminder" && item.state !== "reminder") out.setIfChanged("item", item.id, "reminderOrder", null, item.reminderOrder);
  if (state === "catalog" && item.state !== "catalog") out.setIfChanged("item", item.id, "quantity", null, item.quantity);
  if (entering) out.set("item", item.id, "reminderSince", out.ctx.now);
  // Its age so far, so that an undo does not make it look new.
  if (leaving && out.state.get("item", item.id, "reminderSince") === undefined) out.set("item", item.id, "reminderSince", item.reminderSince);
  const next = schedule ?? (entering || leaving ? NO_SCHEDULE : undefined);
  if (next) setSchedule(out, item, next);
}

function undo(state: DomainState, ctx: PlanContext, events: DomainEvent[]): DomainEvent[] {
  // When one field was changed several times, only its oldest change is undone, so the field returns to where it started.
  const ordered = [...events].sort((a, b) => a.at - b.at || (a.clientId < b.clientId ? -1 : a.clientId > b.clientId ? 1 : 0) || (a.id < b.id ? -1 : 1));
  const seen = new Set<string>();
  const out = new Emitter(state, ctx);
  for (const e of ordered) {
    const key = `${e.entity}\u0000${e.entityId}\u0000${e.field}`;
    if (seen.has(key)) continue;
    seen.add(key);
    if (e.prev !== undefined) out.set(e.entity, e.entityId, e.field, e.entity === "price" ? currentPrice(e.prev) : e.prev);
    else if (e.field === "deleted") out.set(e.entity, e.entityId, "deleted", false);
    else if (e.entity === "item" && e.field === "state") out.set("item", e.entityId, "state", "catalog");
    else if (e.entity === "item" && e.field === "quantity" && e.value !== null) out.set("item", e.entityId, "quantity", null);
    else if (e.entity === "item" && e.field === "boughtAt" && e.value !== null) out.set("item", e.entityId, "boughtAt", null);
    else if (e.entity === "route" && e.field === "weight") out.set("route", e.entityId, "weight", null);
    else if (e.entity === "item" && (e.field === "homeOrder" || e.field === "reminderOrder")) out.set("item", e.entityId, e.field, null);
    else if (e.entity === "item" && (e.field === "placeId" || e.field === "checkPlace") && e.value !== null) out.set("item", e.entityId, e.field, null);
    else if (e.entity === "item" && (e.field === "dueOn" || e.field === "repeat" || e.field === "doneOn") && e.value !== null)
      out.set("item", e.entityId, e.field, null);
    else if (e.entity === "item" && e.field === "noticeDays" && e.value !== 0) out.set("item", e.entityId, e.field, 0);
    else if (
      e.entity === "item" &&
      (e.field === "track" || e.field === "stockMin" || e.field === "shelfDays" || e.field === "putAwayAt" || e.field === "boughtExpiry" || e.field === "boughtPieces") &&
      e.value !== null
    )
      out.set("item", e.entityId, e.field, null);
    else if (e.entity === "item" && e.field === "expiryNoticeDays" && e.value !== DEFAULT_EXPIRY_NOTICE_DAYS)
      out.set("item", e.entityId, e.field, DEFAULT_EXPIRY_NOTICE_DAYS);
    // `reminderSince` stays: written when a memo leaves, it keeps its age.
    else if (e.entity === "lot" && e.value !== 0) out.set("lot", e.entityId, "pieces", 0);
    else if (e.entity === "price" && e.value !== null) out.set("price", e.entityId, "price", null);
    else if (e.entity === "availability" && e.value === true) out.set("availability", e.entityId, "available", false);
  }
  return out.events;
}

function addPlace(state: DomainState, ctx: PlanContext, i: Extract<Intent, { type: "addPlace" }>): DomainEvent[] {
  const name = cleanName(i.name, "Scrivi il nome del posto.", "Il nome del posto");
  const radius = i.radius ?? DEFAULT_RADIUS_M;
  checkRadius(radius);
  const id = ctx.newId();
  const out = new Emitter(state, ctx);
  out.set("place", id, "name", name);
  out.set("place", id, "position", i.position ? { lat: i.position.lat, lon: i.position.lon } : null);
  out.set("place", id, "radius", radius);
  out.set("place", id, "favorite", i.favorite ?? false);
  return out.events;
}

function checkRadius(radius: number) {
  if (!Number.isInteger(radius) || radius < 10 || radius > 5000) throw new DomainError("Il raggio deve essere tra 10 e 5000 metri.");
}

function editPlace(state: DomainState, ctx: PlanContext, placeId: string, fields: Partial<PlaceFields>): DomainEvent[] {
  const place = placeOf(state, placeId);
  const changes: [string, unknown][] = [];
  for (const [field, raw] of Object.entries(fields)) {
    if (raw === undefined) continue;
    let value: unknown = raw;
    if (field === "name") value = cleanName(raw, "Il nome del posto non può essere vuoto.", "Il nome del posto");
    if (field === "radius") checkRadius(raw as number);
    if (field === "position" && raw) value = { lat: (raw as Position).lat, lon: (raw as Position).lon };
    changes.push([field, value]);
  }
  const out = new Emitter(state, ctx);
  for (const [field, value] of changes) out.setIfChanged("place", placeId, field, value, place[field as keyof PlaceFields]);
  return out.events;
}

function deletePlace(state: DomainState, ctx: PlanContext, placeId: string): DomainEvent[] {
  placeOf(state, placeId);
  const out = new Emitter(state, ctx);
  out.set("place", placeId, "deleted", true);
  // An item with no other place needs no event: the projection drops a deleted preferred place.
  for (const item of state.items.values()) {
    const next = item.placeId === placeId ? fallbackPlace(state, item.id, placeId) : null;
    if (next) out.set("item", item.id, "placeId", next.id);
  }
  return out.events;
}

/** True when the item has a price or an availability at some place. */
function isTiedToPlaces(state: DomainState, itemId: string): boolean {
  return [...state.places.keys()].some((placeId) => {
    const key = priceKey(itemId, placeId);
    return state.prices.has(key) || state.available.has(key);
  });
}

/** An item tied to its first place makes that place its preferred one. */
function preferIfNone(out: Emitter, item: Item, placeId: string): void {
  if (item.placeId === null) out.set("item", item.id, "placeId", placeId);
}

/** Clears the prices of an item at a place: those of `brand` only, when given. */
function clearPrices(out: Emitter, itemId: string, placeId: string, brand?: string): void {
  for (const price of pricesAt(out.state, itemId, placeId)) {
    if (brand === undefined || brandKey(brand) === brandKey(price.brand)) out.set("price", priceKey(itemId, placeId, price.brand), "price", null);
  }
}

function unlinkPlace(state: DomainState, ctx: PlanContext, i: Extract<Intent, { type: "unlinkPlace" }>): DomainEvent[] {
  const item = itemOf(state, i.itemId);
  placeOf(state, i.placeId);
  const key = priceKey(i.itemId, i.placeId);
  const out = new Emitter(state, ctx);
  clearPrices(out, i.itemId, i.placeId);
  if (state.available.has(key)) out.set("availability", key, "available", false);
  if (item.placeId === i.placeId) out.set("item", item.id, "placeId", fallbackPlace(state, item.id, i.placeId)?.id ?? null);
  return out.events;
}

function setPrice(state: DomainState, ctx: PlanContext, i: Extract<Intent, { type: "setPrice" }>): DomainEvent[] {
  const item = itemOf(state, i.itemId);
  placeOf(state, i.placeId);
  const cents = unitPrice(i.amountCents, i.quantity, i.quantityUnit, item.unit);
  if (cents === null) throw new DomainError("L'unità indicata non è compatibile con quella dell'articolo.");
  checkCents(cents, "Il prezzo");
  const brand = (i.brand ?? "").trim().replace(/\s+/g, " ");
  if (brand.length > MAX_BRAND) throw new DomainError(`La marca è troppo lunga (massimo ${MAX_BRAND} caratteri).`);
  const key = priceKey(i.itemId, i.placeId, brand);
  const out = new Emitter(state, ctx);
  const price = { cents, observedOn: i.observedOn, ...(brandKey(brand) !== "" && { brand }) };
  out.setIfChanged("price", key, "price", price, state.get("price", key, "price") ?? null);
  preferIfNone(out, item, i.placeId);
  return out.events;
}

/** The time of the steps inside `saveItem`: later than any real event, so that each step sees the ones before it. */
const STEP_AT = Number.MAX_SAFE_INTEGER - 1_000_000;

/**
 * One batch for a whole item sheet. It plans the single changes as their own intents, each on the state
 * left by the previous ones, then keeps one event per field: its last value, with the `prev` it had
 * before the save. A field that ends where it started is left out.
 */
function saveItem(state: DomainState, ctx: PlanContext, i: Extract<Intent, { type: "saveItem" }>): DomainEvent[] {
  const { itemId } = i;
  const item = itemOf(state, itemId);
  const batch = new Map<string, DomainEvent>();
  let current = state;
  let at = STEP_AT;
  const step = (intent: Intent) => {
    const events = plan(current, intent, { ...ctx, now: ++at });
    current = current.with(events);
    for (const e of events) {
      const key = `${e.entity}\u0000${e.entityId}\u0000${e.field}`;
      const first = batch.get(key);
      const { prev: _, ...rest } = e;
      const prev = first ? first.prev : e.prev;
      // A time written as a value is the step's fake one: the real one goes in its place.
      const value = e.field === "reminderSince" && e.value === at ? ctx.now : e.value;
      batch.set(key, { ...rest, value, at: ctx.now, ...(prev !== undefined && { prev }) } as DomainEvent);
    }
  };

  const changed = Object.fromEntries(
    Object.entries(i.fields).filter(([field, value]) =>
      field === "lots" ? false : field === "repeat" ? !sameRepeat(value as Repeat | null, i.opened.repeat) : value !== i.opened[field as keyof SheetFields],
    ),
  ) as Partial<SheetFields>;
  // Only a memo has a schedule, also when another phone moved the item elsewhere first.
  if ((changed.state ?? item.state) !== "reminder") {
    delete changed.dueOn;
    delete changed.repeat;
    delete changed.noticeDays;
  }
  if ((changed.state ?? item.state) === "reminder") {
    for (const field of PANTRY_FIELDS) delete changed[field];
  } else {
    // Dropped only when the sheet itself was consistent: what never fitted it is left for `editItem` to refuse.
    const track = changed.track !== undefined ? changed.track : item.track;
    if (!tracksCount(track) && tracksCount(i.fields.track)) delete changed.stockMin;
    changed.lots = savedLots(item, i.opened, i.fields, changed.track);
  }
  // "x2" typed over "2" is no change; the catalog has no quantity, also when another phone moved the item there first.
  if (changed.state === "catalog" || (changed.quantity !== undefined && normalizeQuantity(changed.quantity) === i.opened.quantity)) delete changed.quantity;
  step({ type: "editItem", itemId, fields: changed });
  // Units never convert into each other: a price in the old unit means nothing in the new one.
  if (changed.unit !== undefined && changed.unit !== item.unit) {
    for (const placeId of state.places.keys()) step({ type: "clearPrice", itemId, placeId });
  }
  for (const { placeId, unlink, available, clear = [], prices = [] } of i.places) {
    if (unlink) step({ type: "unlinkPlace", itemId, placeId });
    if (available) step({ type: "setAvailable", itemId, placeId, available });
    for (const brand of clear) step({ type: "clearPrice", itemId, placeId, brand });
    for (const price of prices) step({ type: "setPrice", itemId, placeId, ...price });
  }
  if (i.preferredPlaceId !== undefined) step({ type: "editItem", itemId, fields: { placeId: i.preferredPlaceId } });

  return [...batch.values()].filter((e) => !same(e.value, e.prev ?? (e.entity === "availability" ? false : e.entity === "lot" ? 0 : null)));
}

/** Turns a user action into the events that realise it, each carrying `prev` from the current state. */
export function plan(state: DomainState, intent: Intent, ctx: PlanContext): DomainEvent[] {
  switch (intent.type) {
    case "add":
      return intent.as === "reminder" ? addMemo(state, ctx, intent.text) : add(state, ctx, intent.text);
    case "setState": {
      const item = itemOf(state, intent.itemId);
      const out = new Emitter(state, ctx);
      setItemState(out, item, intent.state);
      return out.events;
    }
    case "editItem":
      return editItem(state, ctx, intent.itemId, intent.fields);
    case "saveItem":
      return saveItem(state, ctx, intent);
    case "deleteItem": {
      itemOf(state, intent.itemId);
      const out = new Emitter(state, ctx);
      out.set("item", intent.itemId, "deleted", true);
      return out.events;
    }
    case "check":
      return checkEvents(state, ctx, intent.itemId).events;
    case "checkAt": {
      placeOf(state, intent.placeId);
      const out = checkEvents(state, ctx, intent.itemId);
      const key = routeKey(intent.itemId, intent.placeId);
      const old = state.routes.get(key);
      out.set("route", key, "weight", old === undefined ? intent.index : EMA_ALPHA * intent.index + (1 - EMA_ALPHA) * old);
      // Always written, even when unchanged: the cart finds a check by this event's time (see `cartView`).
      out.set("item", intent.itemId, "checkPlace", intent.placeId);
      return out.events;
    }
    case "consume":
      return consume(state, ctx, intent.items);
    case "putAway":
      return putAway(state, ctx, intent);
    case "setBoughtExpiry": {
      const item = itemOf(state, intent.itemId);
      if (intent.lots.length > MAX_BOUGHT_LOTS) throw new DomainError("Troppe date: ne bastano poche.");
      for (const { expiresOn, pieces } of intent.lots) {
        checkExpiry(expiresOn);
        checkPieces(pieces);
        if (pieces < 1) throw new DomainError("Il numero di pezzi non è valido.");
      }
      const merged = fitLots(intent.lots, "both");
      if (total(merged) > MAX_STOCK) throw new DomainError(MAX_STOCK_ERROR);
      const out = new Emitter(state, ctx);
      out.setIfChanged("item", item.id, "boughtExpiry", merged.length === 0 ? null : merged, item.boughtExpiry);
      return out.events;
    }
    case "skipPutAway": {
      const out = new Emitter(state, ctx);
      setPutAway(out, itemOf(state, intent.itemId));
      return out.events;
    }
    case "stopTracking":
      return stopTracking(state, ctx, intent.itemId);
    case "move":
      return move(state, ctx, intent);
    case "moveHome":
      return moveHome(state, ctx, intent);
    case "undo":
      return undo(state, ctx, intent.events);
    case "addPlace":
      return addPlace(state, ctx, intent);
    case "editPlace":
      return editPlace(state, ctx, intent.placeId, intent.fields);
    case "deletePlace":
      return deletePlace(state, ctx, intent.placeId);
    case "setPrice":
      return setPrice(state, ctx, intent);
    case "setAvailable": {
      const item = itemOf(state, intent.itemId);
      placeOf(state, intent.placeId);
      const key = priceKey(intent.itemId, intent.placeId);
      const out = new Emitter(state, ctx);
      out.setIfChanged("availability", key, "available", intent.available, state.available.has(key));
      if (intent.available) preferIfNone(out, item, intent.placeId);
      return out.events;
    }
    case "unlinkPlace":
      return unlinkPlace(state, ctx, intent);
    case "clearPrice": {
      itemOf(state, intent.itemId);
      placeOf(state, intent.placeId);
      const out = new Emitter(state, ctx);
      clearPrices(out, intent.itemId, intent.placeId, intent.brand);
      return out.events;
    }
  }
}
