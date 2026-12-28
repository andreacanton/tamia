/**
 * The pantry: what is at home of an item, apart from its state. An item can be followed by its expiry date,
 * by the pieces left, or both, and be in the pantry and among the needed ones at the same time.
 */

import type { Item } from "./project.ts";

export const TRACKS = ["expiry", "count", "both", "none"] as const;
/** What is followed of an item; "none" means never ask again. */
export type Track = (typeof TRACKS)[number];

export const MAX_STOCK = 9999;
export const MAX_SHELF_DAYS = 3650;
export const DEFAULT_EXPIRY_NOTICE_DAYS = 3;
/** How long after a purchase it can still be put away. */
export const PUT_AWAY_MS = 7 * 24 * 60 * 60 * 1000;

export const isStock = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= MAX_STOCK;
export const isShelfDays = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 1 && (v as number) <= MAX_SHELF_DAYS;

export const tracksExpiry = (track: Track | null): boolean => track === "expiry" || track === "both";
export const tracksCount = (track: Track | null): boolean => track === "count" || track === "both";

/**
 * Pieces at home of a counted item; null when it is not counted, or its number was lost: one phone stopped
 * counting while another changed the item. With a date left, something is still at home and can be consumed.
 */
export function piecesLeft({ track, stock, expiresOn }: Pick<Item, "track" | "stock" | "expiresOn">): number | null {
  if (!tracksCount(track)) return null;
  return stock ?? (tracksExpiry(track) && expiresOn !== null ? null : 0);
}

/** True when buying a counted item again is offered: at its threshold or with none left, and not already to buy. */
export function offersRebuy(item: Item): boolean {
  const left = piecesLeft(item);
  return left !== null && left <= (item.stockMin ?? 0) && (item.state === "catalog" || item.state === "watchlist");
}
