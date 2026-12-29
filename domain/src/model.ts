/**
 * The event log is the only stored state of Tamia. Every change to an item, a lot, a place,
 * a price or a route position is one event that sets one field. Items, lots, places, prices
 * and routes are derived from the log by the domain module, the same way on the server
 * and on the phones.
 */

import { TRACKS, isShelfDays, isStock, parseLotKey, readBoughtLots, type Lot, type Track } from "./pantry.ts";
import { isCalendarDay, isNoticeDays, isRepeat, type Repeat } from "./schedule.ts";
import { normalizeText } from "./text.ts";

export const ITEM_STATES = ["needed", "watchlist", "reminder", "catalog"] as const;
export type ItemState = (typeof ITEM_STATES)[number];

export const UNITS = ["kg", "l", "piece"] as const;
/** Unit an item is priced in: €/kg, €/l or €/piece. */
export type Unit = (typeof UNITS)[number];

export interface Position {
  lat: number;
  lon: number;
}

/** Latest price of an item at a place: one per item × place × brand, no history. */
export interface PriceValue {
  /** Unit price in euro cents per unit of the item (per kg, per l or per piece). */
  cents: number;
  /** Day the price was observed, `YYYY-MM-DD`. */
  observedOn: string;
  /** The brand as written; missing when the price is not of a given brand. */
  brand?: string;
}

/** A price as it is today: drops what older events carry (`offer`, the removed special offer flag). */
export const currentPrice = (price: PriceValue | null): PriceValue | null =>
  price && { cents: price.cents, observedOn: price.observedOn, ...(price.brand && { brand: price.brand }) };

/** Field values per entity. A field missing from an entity has never been set. */
export interface ItemFields {
  name: string;
  unit: Unit;
  state: ItemState;
  /** Watchlist threshold in euro cents per unit of the item; null when none. */
  threshold: number | null;
  /** Preferred place; null only while the item is tied to no place (see `plan`). */
  placeId: string | null;
  note: string;
  /** Free-text quantity to buy (e.g. "3", "500 g"); null when none. A typed "x2" is saved as "2" (`normalizeQuantity`). */
  quantity: string | null;
  /** When the item was last bought (ms since epoch): the time of the last check of it while needed or in watchlist. */
  boughtAt: number | null;
  /**
   * Manual position on Home, one order for the household shared by the needed, watchlist and reminder
   * sections (independent from the route of a place); null when never ordered by hand.
   */
  homeOrder: number | null;
  /** Legacy order of the reminders on Home, read only while `homeOrder` is null (see `homeOrdered`). */
  reminderOrder: number | null;
  /** Place where the item was last checked in Store mode (`checkAt`), written with that check; null when checked elsewhere or never. */
  checkPlace: string | null;
  /** Day a memo is next due, `YYYY-MM-DD`; null when it has no date. */
  dueOn: string | null;
  /** How a memo repeats; null when it happens once or has no date. */
  repeat: Repeat | null;
  /** Days before `dueOn` from which the memo is to do; 0 is the day itself. */
  noticeDays: number;
  /** Day a repeating memo was last done, `YYYY-MM-DD`; null when never. */
  doneOn: string | null;
  /** When the item became a memo (ms since epoch); while never written, the time of its `state` event (see `project`). */
  reminderSince: number | null;
  /** What the pantry follows of the item; null when never chosen. */
  track: Track | null;
  /** Days before an expiry date from which it is to consume; 0 is the day itself. */
  expiryNoticeDays: number;
  /** Pieces at or under which buying it again is offered; null when none. */
  stockMin: number | null;
  /** Days it lasted when last put away, to suggest the next date. */
  shelfDays: number | null;
  /** When a purchase was last put away or skipped (ms since epoch). */
  putAwayAt: number | null;
  /** The dates written at the shop when the item was checked, each with its pieces, for "Metti via" to take; null when none. */
  boughtExpiry: readonly Lot[] | null;
  /** The count on the list when the item was checked (more than one), to start the pieces at "Metti via" and at the shop; null when none. */
  boughtPieces: number | null;
}

/** What the log holds for an item: its fields, plus the mark that hides it for good (`deleteItem`). */
export interface ItemLogFields extends ItemFields {
  deleted: boolean;
}

export interface PlaceFields {
  name: string;
  /** Null for places with no coordinates: they are never detected by GPS, only chosen by hand. */
  position: Position | null;
  /** Detection radius in metres. */
  radius: number;
  /** True when the place is pinned at the top of the Home chips. */
  favorite: boolean;
}

/** What the log holds for a place: its fields, plus the mark that hides it for good (`deletePlace`). */
export interface PlaceLogFields extends PlaceFields {
  deleted: boolean;
}

/** Keyed by `lotKey(itemId, expiresOn)`: the pieces at home that expire that day, apart from the `quantity` to buy; 0 when none. */
export interface LotFields {
  pieces: number;
}

/** Keyed by `priceKey(itemId, placeId, brand)`. Null clears the price. */
export interface PriceFields {
  price: PriceValue | null;
}

/** Keyed by `routeKey(itemId, placeId)`: lower weight comes first in that place's route. Null clears it (undo of a first weight). */
export interface RouteFields {
  weight: number | null;
}

/** Keyed by `priceKey(itemId, placeId)`: whether the item is sold at the place, regardless of any price. */
export interface AvailabilityFields {
  available: boolean;
}

export interface EntityFields {
  item: ItemLogFields;
  lot: LotFields;
  place: PlaceLogFields;
  price: PriceFields;
  route: RouteFields;
  availability: AvailabilityFields;
}

export type Entity = keyof EntityFields;
export const ENTITIES = ["item", "lot", "place", "price", "route", "availability"] as const satisfies readonly Entity[];

export const DEFAULT_RADIUS_M = 100;
/** Radii offered by the place editor, in metres. Validation still accepts any radius from 10 to 5000. */
export const RADIUS_STEPS = [50, 100, 150, 200] as const;

/** The step closest to `radius`; a radius halfway between two steps goes to the smaller one. */
export function nearestRadiusStep(radius: number): number {
  let best: number = RADIUS_STEPS[0];
  for (const step of RADIUS_STEPS) if (Math.abs(step - radius) < Math.abs(best - radius)) best = step;
  return best;
}

/** What tells two brands of an item apart: case, accents and spacing do not count. "" is no brand. */
export const brandKey = (brand: string | undefined): string => normalizeText(brand ?? "");

/**
 * Key of a price. Without a brand it is item × place, as before brands existed, so older prices are the
 * ones with no brand. The brand is part of the key, so two phones that add the same one offline write one price.
 */
export const priceKey = (itemId: string, placeId: string, brand?: string) => {
  const key = brandKey(brand);
  return key === "" ? `${itemId}|${placeId}` : `${itemId}|${placeId}|${key}`;
};
export const routeKey = (itemId: string, placeId: string) => `${itemId}|${placeId}`;

type EventOf<E extends Entity> = {
  [F in keyof EntityFields[E]]: {
    entity: E;
    field: F;
    value: EntityFields[E][F];
    /** Value of the field before this change, as the author saw it; used by undo. Undefined when the field was never set. */
    prev?: EntityFields[E][F];
  };
}[keyof EntityFields[E]];

/**
 * One field change. Conflicts resolve per field: the event with the greatest
 * `(at, clientId, id)` wins, whatever order events arrive in.
 */
export type DomainEvent = {
  /** Unique id generated by the client (UUID); retries with the same id are ignored. */
  id: string;
  entityId: string;
  /** Time of the change on the author's device, ms since epoch. */
  at: number;
  /** Stable id of the device that made the change. */
  clientId: string;
  /** Tailscale login of the author; set by the server, never trusted from the client. */
  author?: string;
  /** Position in the server log; set by the server. */
  seq?: number;
} & { [E in Entity]: EventOf<E> }[Entity];

export const MAX_TEXT = 500;
export const MAX_CENTS = 100_000_000;
export const MAX_BRAND = 60;
/** Two ids and a brand (its normalized form can be longer than what was typed). */
const MAX_PRICE_KEY = 400;
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isText = (v: unknown, min = 0): v is string => typeof v === "string" && v.length >= min && v.length <= MAX_TEXT;
const isId = (v: unknown): v is string => typeof v === "string" && v.length >= 1 && v.length <= 100;
const isCents = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= MAX_CENTS;
const isDay = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);
const oneOf = <T extends string>(list: readonly T[]) => (v: unknown): v is T => list.includes(v as T);
const nullable = (check: (v: unknown) => boolean) => (v: unknown) => v === null || check(v);
const isTime = (v: unknown): v is number => Number.isInteger(v) && (v as number) > 0;

const isPosition = (v: unknown): v is Position =>
  isObj(v) && Number.isFinite(v.lat) && Number.isFinite(v.lon) && Math.abs(v.lat as number) <= 90 && Math.abs(v.lon as number) <= 180;

/** `offer` is a legacy flag: old events and phones running an older version still send it, the projection ignores it. */
const isPrice = (v: unknown): v is PriceValue =>
  isObj(v) &&
  isCents(v.cents) &&
  isDay(v.observedOn) &&
  (v.brand === undefined || (isText(v.brand, 1) && v.brand.length <= MAX_BRAND)) &&
  (v.offer === undefined || typeof v.offer === "boolean");

const FIELD_CHECKS: { [E in Entity]: { [F in keyof EntityFields[E]]: (v: unknown) => boolean } } = {
  item: {
    name: (v) => isText(v, 1),
    unit: oneOf(UNITS),
    state: oneOf(ITEM_STATES),
    threshold: nullable(isCents),
    placeId: nullable(isId),
    note: (v) => isText(v),
    quantity: nullable((v) => isText(v, 1)),
    boughtAt: nullable(isTime),
    homeOrder: (v) => v === null || Number.isFinite(v),
    reminderOrder: (v) => v === null || Number.isFinite(v),
    checkPlace: nullable(isId),
    dueOn: nullable(isCalendarDay),
    repeat: nullable(isRepeat),
    noticeDays: isNoticeDays,
    doneOn: nullable(isCalendarDay),
    reminderSince: nullable(isTime),
    track: nullable(oneOf(TRACKS)),
    expiryNoticeDays: isNoticeDays,
    stockMin: nullable(isStock),
    shelfDays: nullable(isShelfDays),
    putAwayAt: nullable(isTime),
    boughtExpiry: (v) => readBoughtLots(v) !== undefined,
    boughtPieces: nullable(isStock),
    deleted: (v) => typeof v === "boolean",
  },
  lot: { pieces: isStock },
  place: {
    name: (v) => isText(v, 1),
    position: nullable(isPosition),
    radius: (v) => Number.isInteger(v) && (v as number) >= 10 && (v as number) <= 5000,
    favorite: (v) => typeof v === "boolean",
    deleted: (v) => typeof v === "boolean",
  },
  price: { price: nullable(isPrice) },
  route: { weight: (v) => v === null || Number.isFinite(v) },
  availability: { available: (v) => typeof v === "boolean" },
};

/** The fields an item has today (legacy fields and the deletion mark aside). */
export const ITEM_FIELDS = Object.keys(FIELD_CHECKS.item).filter((field) => field !== "deleted") as (keyof ItemFields)[];

/**
 * Fields that are no longer part of an entity but still pass validation, so the log keeps its
 * history and a phone running an older version can still sync. The projection ignores them.
 * `item.brand` moved into the note; `place.kind` (store or other) was dropped: every place works the same way.
 */
const LEGACY_FIELD_CHECKS: { [E in Entity]?: Record<string, (v: unknown) => boolean> } = {
  item: { brand: nullable((v) => isText(v, 1)) },
  place: { kind: oneOf(["store", "other"]) },
};

function isEntityId(entity: unknown, id: unknown): boolean {
  if (entity === "price") return isText(id, 1) && id.length <= MAX_PRICE_KEY;
  if (entity === "lot") return isText(id, 1) && isId(parseLotKey(id)?.itemId);
  return isId(id);
}

/**
 * Checks an event received from outside (a client, a file). Returns the event without
 * `author` and `seq`, which only the server sets, or an error message.
 */
export function validateEvent(input: unknown): { event: DomainEvent } | { error: string } {
  if (!isObj(input)) return { error: "event must be an object" };
  const { id, entity, entityId, field, value, prev, at, clientId } = input;
  if (!isId(id)) return { error: "invalid id" };
  if (!isEntityId(entity, entityId)) return { error: "invalid entityId" };
  if (!isId(clientId)) return { error: "invalid clientId" };
  if (!Number.isInteger(at) || (at as number) <= 0) return { error: "invalid at" };
  if (!oneOf(ENTITIES)(entity)) return { error: "unknown entity" };
  const checks = { ...LEGACY_FIELD_CHECKS[entity], ...FIELD_CHECKS[entity] } as Record<string, (v: unknown) => boolean>;
  if (typeof field !== "string" || !Object.hasOwn(checks, field)) return { error: `unknown field for ${entity}` };
  const check = checks[field]!;
  if (!check(value)) return { error: `invalid value for ${entity}.${field}` };
  if (prev !== undefined && !check(prev)) return { error: `invalid prev for ${entity}.${field}` };
  const event = { id, entity, entityId, field, value, at, clientId } as DomainEvent;
  if (prev !== undefined) (event as { prev?: unknown }).prev = prev;
  return { event };
}
