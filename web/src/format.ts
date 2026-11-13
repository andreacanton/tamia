import type { Unit } from "@tamia/domain";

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
