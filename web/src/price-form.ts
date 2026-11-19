import { unitPrice, type QuantityUnit, type Unit } from "@tamia/domain";
import { inputToCents, inputToQuantity, isAmbiguousNumber } from "./format.ts";

export interface PriceFormInput {
  amount: string;
  quantity: string;
  quantityUnit: QuantityUnit;
  itemUnit: Unit;
}

export type PricePreview =
  /** No price at all: the amount is blank. */
  | { kind: "none" }
  /** A price is being typed but the quantity is still empty. */
  | { kind: "empty" }
  | { kind: "error"; message: string }
  | { kind: "ok"; amountCents: number; quantity: number; unitCents: number };

/** What the price form would save, or why it cannot: the same check as the `setPrice` intent. */
export function previewPrice({ amount, quantity, quantityUnit, itemUnit }: PriceFormInput): PricePreview {
  if (amount.trim() === "") return { kind: "none" };
  if (quantity.trim() === "") return { kind: "empty" };
  const amountCents = inputToCents(amount);
  if (amountCents === undefined || amountCents === null) return { kind: "error", message: "Il prezzo deve essere un importo, ad esempio 1,89." };
  if (amountCents === 0) return { kind: "error", message: "Il prezzo deve essere maggiore di zero" };
  if (isAmbiguousNumber(quantity)) return { kind: "error", message: "Quantità ambigua: usa la virgola per i decimali, ad esempio 1,5 o 1000." };
  const q = inputToQuantity(quantity);
  if (q === undefined) return { kind: "error", message: "La quantità deve essere un numero maggiore di zero." };
  const unitCents = unitPrice(amountCents, q, quantityUnit, itemUnit);
  if (unitCents === null) return { kind: "error", message: "L'unità indicata non è compatibile con quella dell'articolo." };
  return { kind: "ok", amountCents, quantity: q, unitCents };
}
