import { ITEM_STATES, UNITS, type ItemState, type Unit } from "@tamia/domain";
import { parseLine, type LineStatus, type ParsedPrice } from "./parse-line.ts";

export interface ReviewEntry {
  /** Original line, kept for the reviewer. Never printed by the script. */
  text: string;
  name: string;
  brand: string | null;
  unit: Unit;
  state: ItemState;
  /** Euro cents per unit of the item; null when none. */
  threshold: number | null;
  prices: ParsedPrice[];
  /** Store named with no price: becomes the item's preferred place. */
  place: string | null;
  note: string;
  status: LineStatus;
}

export interface Review {
  version: 1;
  /** `YYYY-MM-DD` used as observation day of every price. */
  observedOn: string;
  entries: ReviewEntry[];
}

export interface ExportLine {
  text: string;
  checked: boolean;
}

/** Reads a Google Takeout Keep note: a checklist (`listContent`) or plain `textContent`. */
export function readTakeout(json: unknown): { lines: ExportLine[]; editedOn: string | null } {
  if (typeof json !== "object" || json === null) throw new Error("the export is not a Keep note");
  const note = json as Record<string, unknown>;
  const lines: ExportLine[] = [];
  if (Array.isArray(note.listContent)) {
    for (const row of note.listContent) {
      const r = (row ?? {}) as Record<string, unknown>;
      if (typeof r.text === "string" && r.text.trim() !== "") lines.push({ text: r.text, checked: r.isChecked === true });
    }
  } else if (typeof note.textContent === "string") {
    for (const text of note.textContent.split(/\r?\n/)) if (text.trim() !== "") lines.push({ text, checked: false });
  } else {
    throw new Error("the export has neither listContent nor textContent");
  }
  const usec = Number(note.userEditedTimestampUsec);
  const editedOn = Number.isFinite(usec) && usec > 0 ? new Date(usec / 1000).toISOString().slice(0, 10) : null;
  return { lines, editedOn };
}

/** Builds the review file content from the export lines. */
export function buildReview(lines: ExportLine[], observedOn: string): Review {
  const entries = lines.map(({ text, checked }): ReviewEntry => {
    const p = parseLine(text);
    const state: ItemState = checked ? "catalog" : p.threshold !== null ? "watchlist" : "needed";
    return { text: text.trim(), ...p, state };
  });
  return { version: 1, observedOn, entries };
}

/** Counts printed by the first pass: numbers only. */
export function reviewCounts(review: Review) {
  const stores = new Set<string>();
  let prices = 0;
  for (const e of review.entries) {
    for (const p of e.prices) {
      if (p.store) stores.add(p.store.toLowerCase());
      prices++;
    }
    if (e.place) stores.add(e.place.toLowerCase());
  }
  const by = (s: LineStatus) => review.entries.filter((e) => e.status === s).length;
  return {
    lines: review.entries.length,
    parsed: by("parsed"),
    partial: by("partial"),
    unparsed: by("unparsed"),
    stores: stores.size,
    prices,
  };
}

const MAX_TEXT = 500;
const isCents = (v: unknown) => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= 100_000_000;
const isText = (v: unknown, min = 0) => typeof v === "string" && v.length >= min && v.length <= MAX_TEXT;

/** Validates a reviewed file. Errors name the entry index and the field, never the content. */
export function validateReview(input: unknown): { review: Review } | { errors: string[] } {
  const errors: string[] = [];
  const o = (input ?? {}) as Record<string, unknown>;
  if (o.version !== 1) errors.push("version must be 1");
  if (typeof o.observedOn !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(o.observedOn)) errors.push("observedOn must be YYYY-MM-DD");
  if (!Array.isArray(o.entries)) return { errors: [...errors, "entries must be an array"] };
  o.entries.forEach((raw, i) => {
    const e = (raw ?? {}) as Record<string, unknown>;
    const bad = (field: string) => errors.push(`entry ${i}: invalid ${field}`);
    if (!isText(e.name, 1) || (e.name as string).trim() === "") bad("name (empty: fix or remove the entry)");
    if (e.brand !== null && !isText(e.brand, 1)) bad("brand");
    if (!UNITS.includes(e.unit as Unit)) bad("unit");
    if (!ITEM_STATES.includes(e.state as ItemState)) bad("state");
    if (e.threshold !== null && !isCents(e.threshold)) bad("threshold");
    if (!isText(e.note)) bad("note");
    if (e.place !== null && !isText(e.place, 1)) bad("place");
    if (!Array.isArray(e.prices)) return bad("prices");
    e.prices.forEach((p: Record<string, unknown>, j) => {
      if (p?.store !== null && !isText(p?.store, 1)) errors.push(`entry ${i}: invalid price ${j} store`);
      if (!isCents(p?.cents)) errors.push(`entry ${i}: invalid price ${j} cents`);
      if (typeof p?.offer !== "boolean") errors.push(`entry ${i}: invalid price ${j} offer`);
    });
  });
  return errors.length > 0 ? { errors } : { review: o as unknown as Review };
}
