import { MAX_TEXT, parseEntry, prependToNote, thresholdFor, type Unit } from "@tamia/domain";

export type LineStatus = "parsed" | "partial" | "unparsed";

export interface ParsedPrice {
  /** Store name as written; null when the line gave a price with no store. */
  store: string | null;
  /** Unit price in euro cents. */
  cents: number;
  offer: boolean;
}

export interface ParsedLine {
  name: string;
  unit: Unit;
  threshold: number | null;
  prices: ParsedPrice[];
  /** Store named with no price (a place to go to, e.g. for a reminder). */
  place: string | null;
  /** What could not be parsed, with a `[brand]` put first (the brand lives in the note). */
  note: string;
  status: LineStatus;
}

const NUM = String.raw`(\d+(?:[.,]\d+)?)`;
const UNIT_WORD = String.raw`(kg|lt|l|pz)\b`;
const toUnit = (word: string): Unit => {
  const w = word.toLowerCase();
  return w === "pz" ? "piece" : w === "lt" ? "l" : (w as Unit);
};
const toCents = (num: string) => Math.round(Number.parseFloat(num.replace(",", ".")) * 100);
const clean = (s: string) => s.replace(/\s+/g, " ").trim();

const MAX_RE = new RegExp(String.raw`\bmax\.?\s*${NUM}\s*(?:€\s*)?(?:(?:\/\s*|al\s+)${UNIT_WORD})?(?:\s*€)?`, "i");
const BRAND_RE = /\[([^\]]*)\]/;
const OFFER_RE = /\boffert[ae]\b/gi;
const PRICE_RE = new RegExp(String.raw`(?:€\s*${NUM}|${NUM}(\s*€)?)`, "g");
const UNIT_RE = new RegExp(String.raw`\s*\/\s*${UNIT_WORD}|\s+al\s+${UNIT_WORD}|\s+(cad)(?:a?uno)?\b`, "iy");
const STORE_RE = /\s*\(([^)]*)\)/y;

interface Candidate {
  start: number;
  end: number;
  cents: number;
  unit: Unit | null;
  store: string | null;
}

/** Finds the prices of a line: `[€] 1,89 [€] [/kg | al kg | cad] [(store)]`. */
function findPrices(text: string): Candidate[] {
  const found: Candidate[] = [];
  PRICE_RE.lastIndex = 0;
  for (let m = PRICE_RE.exec(text); m; m = PRICE_RE.exec(text)) {
    const num = m[1] ?? m[2]!;
    const euro = m[1] !== undefined || m[3] !== undefined;
    let end = m.index + m[0].length;
    UNIT_RE.lastIndex = end;
    const u = UNIT_RE.exec(text);
    const unitWord = u?.[1] ?? u?.[2];
    const unit: Unit | null = u ? (u[3] ? "piece" : toUnit(unitWord!)) : null;
    if (u) end += u[0].length;
    STORE_RE.lastIndex = end;
    const s = STORE_RE.exec(text);
    // A bare decimal counts as a price only when a store follows ("Latte 1,29 (Store A)"): otherwise it is a quantity.
    if (!euro && !u && !(s && /[.,]/.test(num))) continue;
    if (s) end += s[0].length;
    found.push({ start: m.index, end, cents: toCents(num), unit, store: s ? clean(s[1]!) || null : null });
    PRICE_RE.lastIndex = end;
  }
  return found;
}

/**
 * Parses one Keep line of the form `Name [brand] price unit (store)` and its variants.
 * Never throws: what cannot be understood ends up in `note`, and a line with no usable name is `unparsed`.
 */
export function parseLine(raw: string): ParsedLine {
  const original = clean(raw);
  const notes: string[] = [];
  let partial = false;
  let text = original;

  let brand: string | null = null;
  const b = BRAND_RE.exec(text);
  if (b) {
    brand = clean(b[1]!) || null;
    text = text.replace(BRAND_RE, " ");
  }

  const offer = new RegExp(OFFER_RE.source, "i").test(text);
  if (offer) text = text.replace(OFFER_RE, " ");

  let maxText: string | null = null;
  let maxUnit: Unit | null = null;
  const mx = MAX_RE.exec(text);
  if (mx) {
    maxUnit = mx[2] ? toUnit(mx[2]) : null;
    maxText = `max ${mx[1]}${maxUnit ? ` €/${maxUnit === "piece" ? "pz" : maxUnit}` : ""}`;
    text = text.slice(0, mx.index) + " " + text.slice(mx.index + mx[0].length);
  }

  const prices = findPrices(text);
  let rest = "";
  let last = 0;
  for (const p of prices) {
    rest += text.slice(last, p.start) + " ";
    last = p.end;
  }
  rest += text.slice(last);

  const stores: string[] = [];
  rest = rest.replace(/\(([^)]*)\)/g, (_, s: string) => {
    if (clean(s)) stores.push(clean(s));
    return " ";
  });
  // A trailing dash or colon is a leftover separator, not part of the name.
  const name = clean(rest.replace(/[()[\]]/g, " ")).replace(/\s*[-–:,;]+$/, "");

  if (!/\p{L}/u.test(name)) {
    return { name: "", unit: "piece", threshold: null, prices: [], place: null, note: original, status: "unparsed" };
  }

  const priceUnit = prices.find((p) => p.unit)?.unit ?? null;
  const unit: Unit = priceUnit ?? maxUnit ?? "piece";
  if (prices.length > 0 && priceUnit === null) partial = true;

  const kept: ParsedPrice[] = [];
  for (const p of prices) {
    if (p.unit !== null && p.unit !== unit) {
      notes.push(clean(text.slice(p.start, p.end)));
      partial = true;
      continue;
    }
    if (p.store === null) partial = true;
    kept.push({ store: p.store, cents: p.cents, offer });
  }

  let threshold: number | null = null;
  if (maxText) {
    const result = thresholdFor({ unit, note: "" }, parseEntry(`x ${maxText}`).threshold);
    threshold = result.threshold;
    if (result.note) {
      notes.push(result.note);
      partial = true;
    }
  }

  // A store written with no price is the item's place; further ones go to the note.
  const place = stores.shift() ?? null;
  if (place !== null) partial = true;
  if (stores.length > 0) {
    notes.push(...stores.map((s) => `(${s})`));
    partial = true;
  }

  const leftover = notes.join("; ");
  const note = brand ? prependToNote(brand, leftover, MAX_TEXT) : leftover;
  return { name, unit, threshold, prices: kept, place, note, status: partial ? "partial" : "parsed" };
}
