/** "Metti via la spesa": what each card asks, and what its buttons write. */
import { addInterval, tracksCount, tracksExpiry, type Item, type Track } from "@tamia/domain";
import { dueTag, localDay, stockLabel } from "./format.ts";
import type { Store } from "./store/index.ts";
import type { OfferUndo } from "./use-undo-toast.ts";

/** One week, two weeks and a fixed 30 days for "1 mese", so that the same choice is proposed next time. */
const DURATIONS = [3, 7, 14, 30] as const;
const DURATION_LABELS = new Map<number, string>([
  [3, "3 giorni"],
  [7, "1 settimana"],
  [14, "2 settimane"],
  [30, "1 mese"],
]);

export interface DurationChoice {
  days: number;
  label: string;
  /** The one of last time. */
  proposed: boolean;
}

export const durationLabel = (days: number): string => DURATION_LABELS.get(days) ?? (days === 1 ? "1 giorno" : `${days} giorni`);

/** The duration buttons of a card: the proposed one first, then the other usual ones. */
export function durationChoices(suggestedDays: number | null): DurationChoice[] {
  const days = suggestedDays === null ? [...DURATIONS] : [suggestedDays, ...DURATIONS.filter((d) => d !== suggestedDays)];
  return days.map((d) => ({ days: d, label: durationLabel(d), proposed: d === suggestedDays }));
}

/** What a card asks. `counting` is "Conta i pezzi" tapped on an item never chosen: nothing is written until it is put away. */
export function cardForm(track: Track | null, counting: boolean) {
  const unset = track === null;
  return {
    pieces: tracksCount(track) || (unset && counting),
    dates: tracksExpiry(track) || (unset && !counting),
    /** Where something is already followed, it is stopped from the item sheet. */
    choosing: unset,
  };
}

/** The typed number of pieces; NaN, which the domain refuses, for anything else. */
export const typedPieces = (text: string): number => (/^\d+$/.test(text.trim()) ? Number(text) : Number.NaN);

/** "scade gio 31", or "scaduto da 2 giorni". */
export function expiryLabel(expiresOn: string, today: string): string {
  const { text, tone } = dueTag(expiresOn, today);
  return `${tone === "late" ? "scaduto" : "scade"} ${text.toLowerCase()}`;
}

/** The toast of a put away. Read `item` after it: an older, nearer date stands, and pieces add up. */
export function putAwayLabel(item: Item, today: string): string {
  return [
    `Messo via: ${item.name}`,
    tracksCount(item.track) ? stockLabel(item.stock ?? 0).toLowerCase() : null,
    tracksExpiry(item.track) && item.expiresOn !== null ? expiryLabel(item.expiresOn, today) : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

/** The three ways a card goes away, each with its undo toast. A refusal is thrown. */
export function putAwayActions(store: Store, offer: OfferUndo) {
  const item = (id: string) => store.getState().domain.items.get(id)!;
  return {
    /** `days` counts from the day of the tap; `expiresOn` is a date typed by hand. */
    putAway(itemId: string, { days, expiresOn, pieces }: { days?: number; expiresOn?: string; pieces?: number }) {
      const today = localDay();
      const date = days === undefined ? expiresOn : addInterval(today, days, "day");
      const events = store.dispatch({ type: "putAway", itemId, expiresOn: date, pieces });
      offer(putAwayLabel(item(itemId), today), events);
    },
    skip(itemId: string) {
      const name = item(itemId).name;
      offer(`Saltato: ${name}`, store.dispatch({ type: "skipPutAway", itemId }));
    },
    stop(itemId: string) {
      const name = item(itemId).name;
      offer(`Non seguito: ${name}`, store.dispatch({ type: "stopTracking", itemId }));
    },
  };
}

export type PutAwayActions = ReturnType<typeof putAwayActions>;
