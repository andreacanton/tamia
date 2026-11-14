import type { QuantityUnit, Unit } from "@tamia/domain";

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
