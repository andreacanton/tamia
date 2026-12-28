import { quantityCount, type PriceValue, type QuantityUnit, type Repeat, type RepeatUnit, type Unit } from "@tamia/domain";

/** Row label of a quantity: "× 2" from 2 up, free text as is, nothing for 1 (or no quantity). */
export function quantityLabel(quantity: string | null): string | null {
  const count = quantityCount(quantity);
  if (count === null) return quantity!.trim();
  return count >= 2 ? `× ${count}` : null;
}

/**
 * The quantity after one stepper step (`delta` 1 or -1): 1 is stored as no quantity (null).
 * Returns undefined when the text is not a count, or the step would go below 1.
 */
export function stepQuantity(quantity: string | null, delta: 1 | -1): string | null | undefined {
  const count = quantityCount(quantity);
  if (count === null) return undefined;
  const next = count + delta;
  if (next < 1) return undefined;
  return next === 1 ? null : String(next);
}

const UNIT_LABELS: Record<Unit, string> = { kg: "kg", l: "l", piece: "pz" };

export const unitLabel = (unit: Unit): string => UNIT_LABELS[unit];

/** 900 -> "9,00 €" */
export function formatEuro(cents: number): string {
  return `${(cents / 100).toFixed(2).replace(".", ",")} €`;
}

/** 900, "l" -> "max 9,00 €/l" */
export function formatThreshold(cents: number, unit: Unit): string {
  return `max ${formatEuro(cents)}/${unitLabel(unit)}`;
}

/** 900 -> "max 9,00 €": the watchlist threshold on a Home row. */
export function formatMax(cents: number): string {
  return `max ${formatEuro(cents)}`;
}

/** Text of the threshold input: 900 -> "9,00", null -> "". */
export function centsToInput(cents: number | null): string {
  return cents === null ? "" : (cents / 100).toFixed(2).replace(".", ",");
}

/** "9,00" or "9.5" -> cents; "" -> null; anything else -> undefined. */
export function inputToCents(text: string): number | null | undefined {
  const t = text.trim().replace(/\s*€$/, "").replace(",", ".");
  if (t === "") return null;
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return undefined;
  return Math.round(Number(t) * 100);
}

const QUANTITY_UNIT_LABELS: Record<QuantityUnit, string> = { g: "g", kg: "kg", ml: "ml", cl: "cl", l: "l", piece: "pz" };

export const quantityUnitLabel = (unit: QuantityUnit): string => QUANTITY_UNIT_LABELS[unit];

/** 378, "kg" -> "3,78 €/kg" */
export function formatUnitPrice(cents: number, unit: Unit): string {
  return `${formatEuro(cents)}/${unitLabel(unit)}`;
}

/**
 * The brands behind the prices at a place: "Marca A" when there is one price, "Marca A 2,40 € · Marca B 3,10 €"
 * when there are more. Null when no price has a brand.
 */
export function brandsLabel(prices: readonly PriceValue[]): string | null {
  if (!prices.some((p) => p.brand)) return null;
  if (prices.length === 1) return prices[0]!.brand!;
  return prices.map((p) => `${p.brand ?? NO_BRAND} ${formatEuro(p.cents)}`).join(" · ");
}

export const NO_BRAND = "Senza marca";

/** "2026-11-13" -> "13/11/2026" */
export function formatDay(isoDay: string): string {
  const [y, m, d] = isoDay.split("-");
  return `${d}/${m}/${y}`;
}

/** How long ago a price was seen, in calendar days: "oggi", "ieri", "3 giorni fa", "2 settimane fa", "4 mesi fa". */
export function formatAgo(isoDay: string, today: string = localDay()): string {
  const days = Math.round((Date.parse(today) - Date.parse(isoDay)) / 86_400_000);
  if (days <= 0) return "oggi";
  if (days === 1) return "ieri";
  if (days < 14) return `${days} giorni fa`;
  if (days < 60) return `${Math.floor(days / 7)} settimane fa`;
  if (days < 365) return `${Math.floor(days / 30)} mesi fa`;
  return "più di un anno fa";
}

const DAY_MS = 86_400_000;
const WEEKDAYS = ["Dom", "Lun", "Mar", "Mer", "Gio", "Ven", "Sab"];
const MONTHS = ["gen", "feb", "mar", "apr", "mag", "giu", "lug", "ago", "set", "ott", "nov", "dic"];

/** Calendar days from `from` to `to`: both are day strings, read as UTC midnights, so no clock change counts. */
const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS);

/** "18 gen", or "18 gen 2028" when the year is not today's. */
export function formatShortDay(isoDay: string, today: string): string {
  const [y, m, d] = isoDay.split("-").map(Number) as [number, number, number];
  const year = isoDay.slice(0, 4) === today.slice(0, 4) ? "" : ` ${y}`;
  return `${d} ${MONTHS[m - 1]}${year}`;
}

export interface DueTag {
  text: string;
  tone: "late" | "today" | "later";
}

/** The tag of a dated memo: "Da 2 giorni", "Oggi", "Domani", within a week "Gio 31", then "18 gen". */
export function dueTag(dueOn: string, today: string): DueTag {
  const days = daysBetween(today, dueOn);
  if (days < 0) return { text: days === -1 ? "Da 1 giorno" : `Da ${-days} giorni`, tone: "late" };
  if (days === 0) return { text: "Oggi", tone: "today" };
  if (days === 1) return { text: "Domani", tone: "later" };
  const text = days <= 7 ? `${WEEKDAYS[new Date(dueOn).getUTCDay()]} ${Number(dueOn.slice(8))}` : formatShortDay(dueOn, today);
  return { text, tone: "later" };
}

/** What is left at home of a counted item. */
export function stockLabel(stock: number): string {
  if (stock === 0) return "Finito";
  return stock === 1 ? "Ne resta 1" : `Ne restano ${stock}`;
}

/** "il 28 mar", with the Italian article of the day number: "l'8 mar", "l'11 mar", "il 1° mar". */
export function onDay(isoDay: string, today: string): string {
  const day = Number(isoDay.slice(8));
  const short = formatShortDay(isoDay, today);
  if (day === 1) return `il 1°${short.slice(1)}`;
  return day === 8 || day === 11 ? `l'${short}` : `il ${short}`;
}

/** The meta text of a memo with no date, once it is more than two weeks old: "aggiunto 3 settimane fa". */
export function memoAge(since: number | null, today: string): string | null {
  if (since === null) return null;
  const day = localDay(new Date(since));
  return daysBetween(day, today) > 14 ? `aggiunto ${formatAgo(day, today)}` : null;
}

/** Singular and plural. */
export const REPEAT_UNIT_NAMES: Record<RepeatUnit, [string, string]> = {
  day: ["giorno", "giorni"],
  week: ["settimana", "settimane"],
  month: ["mese", "mesi"],
  year: ["anno", "anni"],
};

/** "ogni mese", "ogni 3 mesi". */
export function repeatLabel({ every, unit }: Pick<Repeat, "every" | "unit">): string {
  return every === 1 ? `ogni ${REPEAT_UNIT_NAMES[unit][0]}` : `ogni ${every} ${REPEAT_UNIT_NAMES[unit][1]}`;
}

/** Local calendar day of `date` as `YYYY-MM-DD`. */
export function localDay(date: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** "1.000": a dot followed by exactly three digits is ambiguous in Italian (thousands or decimals). */
export function isAmbiguousNumber(text: string): boolean {
  return /^\d*\.\d{3}$/.test(text.trim());
}

/** "0,5" -> number; "" or anything not a positive decimal (or ambiguous like "1.000") -> undefined. */
export function inputToQuantity(text: string): number | undefined {
  const t = text.trim();
  if (isAmbiguousNumber(t)) return undefined;
  if (!/^\d+([.,]\d+)?$/.test(t)) return undefined;
  const n = Number(t.replace(",", "."));
  return n > 0 ? n : undefined;
}
