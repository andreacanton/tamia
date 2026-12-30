/**
 * The pantry: what is at home of an item, apart from its state. An item can be followed by its expiry dates,
 * by the pieces left, or both, and be in the pantry and among the needed ones at the same time.
 * What is at home is a set of lots: the pieces of an item that expire on one day, or that have no date.
 */

import type { Item } from "./project.ts";
import { isCalendarDay } from "./schedule.ts";

export const TRACKS = ["expiry", "count", "both", "none"] as const;
/** What is followed of an item; "none" means never ask again. */
export type Track = (typeof TRACKS)[number];

export const MAX_STOCK = 9999;
export const MAX_SHELF_DAYS = 3650;
export const DEFAULT_EXPIRY_NOTICE_DAYS = 3;
/** How long after a purchase it can still be put away. */
export const PUT_AWAY_MS = 7 * 24 * 60 * 60 * 1000;

export const isStock = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= MAX_STOCK;
/** Dates a purchase can be written with at the shop; more would be a typing slip. */
export const MAX_BOUGHT_LOTS = 12;

/**
 * The dates written at the shop for what was just bought: each with its pieces (1 to MAX_STOCK), one per day. A single date from before
 * the pieces were written, a bare day, is read as one piece.
 */
export function readBoughtLots(v: unknown): Lot[] | null | undefined {
  if (v === null) return null;
  if (typeof v === "string") return isCalendarDay(v) ? [{ expiresOn: v, pieces: 1 }] : undefined;
  if (!Array.isArray(v) || v.length < 1 || v.length > MAX_BOUGHT_LOTS) return undefined;
  const days = new Set<string>();
  for (const lot of v) {
    if (typeof lot !== "object" || lot === null) return undefined;
    const { expiresOn, pieces } = lot as Record<string, unknown>;
    if (!isCalendarDay(expiresOn) || !Number.isInteger(pieces) || (pieces as number) < 1 || (pieces as number) > MAX_STOCK || days.has(expiresOn)) return undefined;
    days.add(expiresOn);
  }
  return v.map((l) => ({ expiresOn: (l as Lot).expiresOn, pieces: (l as Lot).pieces }));
}

export const isShelfDays = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 1 && (v as number) <= MAX_SHELF_DAYS;

export const tracksExpiry = (track: Track | null): boolean => track === "expiry" || track === "both";
export const tracksCount = (track: Track | null): boolean => track === "count" || track === "both";

/** The pieces of an item that expire on the same day; `expiresOn` is null for those with no date. */
export interface Lot {
  expiresOn: string | null;
  pieces: number;
}

/**
 * Key of a lot. The day is part of it, so two phones that put different days away offline keep both, and a lot
 * has a single field to lose.
 */
export const lotKey = (itemId: string, expiresOn: string | null) => `${itemId}|${expiresOn ?? ""}`;

/** The parts of a `lotKey`, or null for anything else. */
export function parseLotKey(key: string): { itemId: string; expiresOn: string | null } | null {
  const at = key.lastIndexOf("|");
  const day = key.slice(at + 1);
  if (at < 1 || (day !== "" && !isCalendarDay(day))) return null;
  return { itemId: key.slice(0, at), expiresOn: day || null };
}

/** Earliest date first, no date last. */
export const byExpiry = (a: Pick<Lot, "expiresOn">, b: Pick<Lot, "expiresOn">): number => {
  if (a.expiresOn === b.expiresOn) return 0;
  if (a.expiresOn === null || b.expiresOn === null) return a.expiresOn === null ? 1 : -1;
  return a.expiresOn < b.expiresOn ? -1 : 1;
};

/**
 * `lots` as an item followed by `track` holds them, one per day: with no dates followed all the pieces are one lot,
 * with no pieces counted each date is one pack and what has no date is nothing.
 */
export function fitLots(lots: readonly Lot[], track: Track | null): Lot[] {
  const dates = tracksExpiry(track);
  const counts = tracksCount(track);
  if (!dates && !counts) return [];
  const pieces = new Map<string | null, number>();
  for (const lot of lots) {
    const day = dates ? lot.expiresOn : null;
    if (lot.pieces < 1 || (day === null && !counts)) continue;
    pieces.set(day, counts ? Math.min(MAX_STOCK, (pieces.get(day) ?? 0) + lot.pieces) : 1);
  }
  return [...pieces].map(([expiresOn, n]) => ({ expiresOn, pieces: n })).sort(byExpiry);
}

/** What is at home of an item, by what is followed of it, earliest date first. */
export const lotsOf = (item: Pick<Item, "track" | "lots">): Lot[] => fitLots(item.lots, item.track);

/** Pieces at home of a counted item, whatever their dates; null when it is not counted. */
export const piecesLeft = (item: Pick<Item, "track" | "lots">): number | null =>
  tracksCount(item.track) ? lotsOf(item).reduce((sum, lot) => sum + lot.pieces, 0) : null;

/** The first date something at home expires on; null when nothing has one. */
export const nextExpiry = (item: Pick<Item, "track" | "lots">): string | null => lotsOf(item)[0]?.expiresOn ?? null;

/** True when buying a counted item again is offered: at its threshold or with none left, and not already to buy. */
export function offersRebuy(item: Item): boolean {
  const left = piecesLeft(item);
  return left !== null && left <= (item.stockMin ?? 0) && (item.state === "catalog" || item.state === "watchlist");
}
