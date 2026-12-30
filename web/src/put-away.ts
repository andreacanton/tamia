/** "Metti via la spesa": what each card asks, and what its buttons write. */
import { DomainError, isCalendarDay, nextExpiry, piecesLeft, tracksCount, tracksExpiry, type DomainEvent, type Item, type PutAwayRow, type Track } from "@tamia/domain";
import { dueTag, localDay, stockLabel } from "./format.ts";
import type { Store } from "./store/index.ts";
import type { OfferUndo } from "./use-undo-toast.ts";

/**
 * A date as typed on the pack: "3", "3/1", "3/1/27" or "3/1/2027", with "/", "." "-" or a space between the parts. What is missing
 * is the nearest day to come: no month is this month or the next, no year is this year or the next. Null for anything else.
 */
export function parseTypedDay(text: string, today: string): string | null {
  // A separator left at the end is the one added while typing: "3/1/" is "3/1".
  const parts = text.trim().replace(/[\/.\- ]+$/, "").split(/[\/.\- ]+/);
  if (parts.length < 1 || parts.length > 3 || parts.some((p) => !/^\d{1,4}$/.test(p))) return null;
  const [dd, mm, yy] = parts as [string, string | undefined, string | undefined];
  const [ty, tm] = today.split("-").map(Number) as [number, number];
  const day = Number(dd);
  const pad = (n: number) => String(n).padStart(2, "0");
  const make = (y: number, m: number): string | null => {
    const iso = `${y}-${pad(m)}-${pad(day)}`;
    return m >= 1 && m <= 12 && day >= 1 && isCalendarDay(iso) && new Date(`${iso}T00:00:00Z`).getUTCDate() === day ? iso : null;
  };
  if (yy !== undefined) {
    if (yy.length === 3) return null;
    return make(yy.length === 2 ? 2000 + Number(yy) : Number(yy), Number(mm));
  }
  const nearest = (candidates: (string | null)[]) => candidates.find((c) => c !== null && c >= today) ?? null;
  if (mm !== undefined) return nearest([make(ty, Number(mm)), make(ty + 1, Number(mm))]);
  return nearest([0, 1, 2].map((k) => make(tm + k > 12 ? ty + 1 : ty, ((tm - 1 + k) % 12) + 1)));
}

/** What the field shows while empty and as it fills: the digits typed replace the zeros. */
export const DATE_TEMPLATE = "00/00";

/**
 * The field after a key. Day and month are always two digits, so "0301" is enough: a "/" follows each pair by itself, and a "/" typed
 * after one digit pads it with a zero ("3/" is "03/"). What comes after is the year, two or four digits; anything else is dropped.
 * The "/" is added at the end only when typing forward one character, so that backspace can go back over it; a deletion is left as it is,
 * and a paste is laid out without one.
 */
export function typeDate(before: string, after: string): string {
  if (after.length < before.length) return after;
  const limits = [2, 2, 4];
  const segs = [""];
  for (const ch of after) {
    const i = segs.length - 1;
    if (/\d/.test(ch)) {
      if (segs[i]!.length < limits[i]!) segs[i] += ch;
      else if (i < 2) segs.push(ch);
    } else if (/[\/.\- ]/.test(ch) && i < 2 && segs[i] !== "") {
      segs[i] = segs[i]!.padStart(2, "0");
      segs.push("");
    }
  }
  const typingForward = after.length === before.length + 1 && after.startsWith(before);
  const last = segs.length - 1;
  if (typingForward && last < 2 && segs[last]!.length === 2) segs.push("");
  return segs.join("/");
}

/**
 * What the grey behind the field shows after the text typed: the zeros still to write, or, once the date can be read, the day it
 * leads to ("05/" shows "01/2027", the month and the year worked out). Nothing once a year is written.
 */
export function ghostOf(text: string, today: string): string {
  const typedYear = (text.trim().split(/[\/.\- ]+/)[2]?.length ?? 0) > 0;
  if (typedYear || text.length >= DATE_TEMPLATE.length + 6) return "";
  const day = parseTypedDay(text, today);
  if (day !== null) {
    const [y, m, d] = day.split("-");
    const full = `${d}/${m}/${y}`;
    if (full.startsWith(text)) return full.slice(text.length);
  }
  return DATE_TEMPLATE.slice(text.length);
}

/** The date as it is typed back into the field: "3/1/2027". */
export const typedDay = (isoDay: string): string => {
  const [y, m, d] = isoDay.split("-").map(Number) as [number, number, number];
  return `${d}/${m}/${y}`;
};

/**
 * What a card asks. `counting` is "Conta i pezzi" tapped on an item never chosen: it adds the pieces to the dates, which
 * become optional. Nothing is written until it is put away.
 */
export function cardForm(track: Track | null, counting: boolean) {
  const unset = track === null;
  return {
    pieces: tracksCount(track) || (unset && counting),
    dates: tracksExpiry(track) || unset,
    /** With no date chosen, only the pieces are followed. */
    optionalDate: unset && counting,
    /** Where something is already followed, it is stopped from the item sheet. */
    choosing: unset,
  };
}

/** One date of a card, with its pieces; the date is as typed. */
export interface LotDraft {
  text: string;
  pieces: string;
}

/** What is chosen and typed on a card, not written anywhere until "Metti via". */
export interface CardDraft {
  counting: boolean;
  /** One to begin with; "Altra data" adds one. */
  lots: readonly LotDraft[];
  error: string | null;
}

export const newLot = (text = ""): LotDraft => ({ text, pieces: "1" });

/**
 * The dates written at the shop are there, each with its pieces; nothing else is proposed: the date is on the pack. Pieces written for an
 * item never chosen mean it is counted too, or they would be lost.
 */
export function initialDraft(row: Pick<PutAwayRow, "item">): CardDraft {
  const bought = row.item.boughtExpiry;
  // What the list said ("3") is the pieces to start from, and means it is counted too.
  const listed = row.item.boughtPieces;
  if (bought === null) return { counting: listed !== null && row.item.track === null, lots: [listed === null ? newLot() : { ...newLot(), pieces: String(listed) }], error: null };
  return {
    counting: row.item.track === null && bought.some((l) => l.pieces > 1),
    lots: bought.map((l) => ({ text: typedDay(l.expiresOn!), pieces: String(l.pieces) })),
    error: null,
  };
}

export interface EntryLot {
  expiresOn?: string;
  pieces?: number;
}

export interface PutAwayEntry {
  itemId: string;
  lots: EntryLot[];
}

/**
 * What a card writes at "Metti via", or null while it is not ready: a card that asks dates needs each one written and read, but for the
 * first where it is optional; one that only counts is ready with its pieces, which the domain refuses if they are not a number.
 */
export function entryOf(row: PutAwayRow, draft: CardDraft, today: string = localDay()): PutAwayEntry | null {
  const form = cardForm(row.item.track, draft.counting);
  const lots: EntryLot[] = [];
  for (const [i, { pieces: typed, text }] of draft.lots.entries()) {
    const pieces = form.pieces ? typedPieces(typed) : undefined;
    if (!form.dates) lots.push({ pieces });
    else if (text.trim() !== "") {
      const day = parseTypedDay(text, today);
      if (day === null) return null;
      lots.push({ expiresOn: day, pieces });
    } else if (form.optionalDate && i === 0) lots.push({ pieces });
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
          events.push(...store.dispatch({ type: "putAway", itemId, lots }));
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
