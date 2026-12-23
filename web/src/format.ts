import { quantityCount, type QuantityUnit, type Unit } from "@tamia/domain";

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
