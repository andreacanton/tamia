/** "Metti via la spesa": what each card asks, and what its buttons write. */
import { addInterval, DomainError, nextExpiry, piecesLeft, tracksCount, tracksExpiry, type DomainEvent, type Item, type PutAwayRow, type Track } from "@tamia/domain";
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

/** One date of a card, with its pieces. */
export interface LotDraft {
  dateOpen: boolean;
  date: string;
  pieces: string;
  /** The duration chosen. */
  days: number | null;
}

/** What is chosen and typed on a card, not written anywhere until "Metti via". */
export interface CardDraft {
  counting: boolean;
  /** One to begin with; "Altra scadenza" adds one. */
  lots: readonly LotDraft[];
  error: string | null;
}

export const newLot = (days: number | null = null): LotDraft => ({ dateOpen: false, date: "", pieces: "1", days });

/** The first date starts from the duration of last time. */
export const initialDraft = (row: Pick<PutAwayRow, "suggestedDays">): CardDraft => ({ counting: false, lots: [newLot(row.suggestedDays)], error: null });

/** The dates a card shows: one only when it asks none, whatever was added before "Conta i pezzi". */
export const shownLots = (row: PutAwayRow, draft: CardDraft): readonly LotDraft[] =>
  cardForm(row.item.track, draft.counting).dates ? draft.lots : draft.lots.slice(0, 1);

/** `days` counts from the day of the tap; `expiresOn` is a date typed by hand. */
export interface EntryLot {
  days?: number;
  expiresOn?: string;
  pieces?: number;
}

export interface PutAwayEntry {
  itemId: string;
  lots: EntryLot[];
}

/**
 * What a card writes at "Metti via", or null while it is not ready: a card that asks dates needs each one chosen; one that
 * only counts is ready with its pieces, which the domain refuses if they are not a number.
 */
export function entryOf(row: PutAwayRow, draft: CardDraft): PutAwayEntry | null {
  const form = cardForm(row.item.track, draft.counting);
  const lots: EntryLot[] = [];
  for (const { pieces: typed, dateOpen, date, days } of shownLots(row, draft)) {
    const pieces = form.pieces ? typedPieces(typed) : undefined;
    if (!form.dates) lots.push({ pieces });
    // "Data…" open is the choice shown: with no date yet, the duration of last time must not be written in its place.
    else if (dateOpen && date !== "") lots.push({ expiresOn: date, pieces });
    else if (!dateOpen && days !== null) lots.push({ days, pieces });
    else return null;
  }
  return { itemId: row.item.id, lots };
}

/** The typed number of pieces; NaN, which the domain refuses, for anything else. */
export const typedPieces = (text: string): number => (/^\d+$/.test(text.trim()) ? Number(text) : Number.NaN);

/** "scade gio 31", or "scaduto da 2 giorni". */
export function expiryLabel(expiresOn: string, today: string): string {
  const { text, tone } = dueTag(expiresOn, today);
  return `${tone === "late" ? "scaduto" : "scade"} ${text.toLowerCase()}`;
}

/** The toast of a put away. Read `item` after it: the date is the nearest at home, and pieces add up. */
export function putAwayLabel(item: Item, today: string): string {
  const left = piecesLeft(item);
  const next = nextExpiry(item);
  return [
    `Messo via: ${item.name}`,
    left === null ? null : stockLabel(left).toLowerCase(),
    next === null ? null : expiryLabel(next, today),
  ]
    .filter(Boolean)
    .join(" · ");
}

/** The ways a card goes away, each with its undo toast. A refusal is thrown. */
export function putAwayActions(store: Store, offer: OfferUndo) {
  const item = (id: string) => store.getState().domain.items.get(id)!;
  return {
    /** Every ready card at once, with one toast and one undo. A card the domain refuses stays, with its message. */
    putAwayMany(entries: PutAwayEntry[]): Map<string, string> {
      const today = localDay();
      const refused = new Map<string, string>();
      const done: string[] = [];
      const events: DomainEvent[] = [];
      for (const { itemId, lots } of entries) {
        try {
          const dated = lots.map(({ days, expiresOn, pieces }) => ({ expiresOn: days === undefined ? expiresOn : addInterval(today, days, "day"), pieces }));
          events.push(...store.dispatch({ type: "putAway", itemId, lots: dated }));
          done.push(itemId);
        } catch (err) {
          refused.set(itemId, err instanceof DomainError ? err.message : "Operazione non riuscita.");
        }
      }
      if (done.length > 0) offer(done.length === 1 ? putAwayLabel(item(done[0]!), today) : `Messi via ${done.length} articoli`, events);
      return refused;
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
