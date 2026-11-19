import type { Unit } from "./model.ts";

export const QUANTITY_UNITS = ["g", "kg", "ml", "cl", "l", "piece"] as const;
export type QuantityUnit = (typeof QUANTITY_UNITS)[number];

/** Item unit each quantity unit belongs to, and how many of that unit it is. */
const CONVERSION: Record<QuantityUnit, { unit: Unit; factor: number }> = {
  g: { unit: "kg", factor: 0.001 },
  kg: { unit: "kg", factor: 1 },
  ml: { unit: "l", factor: 0.001 },
  cl: { unit: "l", factor: 0.01 },
  l: { unit: "l", factor: 1 },
  piece: { unit: "piece", factor: 1 },
};

/**
 * Price of `quantity` `quantityUnit` being `amountCents`, as integer cents per kg, l or piece.
 * Null when the quantity unit does not fit the item's unit or the numbers are unusable.
 */
export function unitPrice(amountCents: number, quantity: number, quantityUnit: QuantityUnit, itemUnit: Unit): number | null {
  const conversion = CONVERSION[quantityUnit];
  if (!conversion || conversion.unit !== itemUnit) return null;
  if (!Number.isFinite(amountCents) || amountCents < 0 || !Number.isFinite(quantity) || quantity <= 0) return null;
  return Math.round(amountCents / (quantity * conversion.factor));
}

/** Quantity units that fit an item's unit, in CONVERSION order. */
export function quantityUnitsFor(itemUnit: Unit): QuantityUnit[] {
  return QUANTITY_UNITS.filter((q) => CONVERSION[q].unit === itemUnit);
}
