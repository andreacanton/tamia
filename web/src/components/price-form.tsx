/** @jsxImportSource preact */
import {
  DomainError,
  quantityUnitsFor,
  unitPrice,
  type DomainEvent,
  type Item,
  type QuantityUnit,
  type Unit,
} from "@tamia/domain";
import { useState } from "preact/hooks";
import { inputToCents, inputToQuantity, isAmbiguousNumber, localDay, quantityUnitLabel } from "../format.ts";
import type { Store } from "../store/index.ts";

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

export interface SubmitPriceInput {
  item: Item;
  placeId: string;
  amount: string;
  quantity: string;
  quantityUnit: QuantityUnit;
  offer: boolean;
  allowAvailabilityOnly?: boolean;
  alreadyLinked?: boolean;
}

export type SubmitPriceResult =
  | { ok: true; kind: "price" | "availability"; events: DomainEvent[]; replacedPrevious: boolean }
  | { ok: false; error: string };

/** Validates and dispatches either `setPrice` or (optionally) `setAvailable` when amount is blank. */
export function submitPriceEntry(
  store: Store,
  {
    item,
    placeId,
    amount,
    quantity,
    quantityUnit,
    offer,
    allowAvailabilityOnly = false,
    alreadyLinked = false,
  }: SubmitPriceInput,
): SubmitPriceResult {
  if (placeId === "") return { ok: false, error: "Seleziona un negozio." };
  if (allowAvailabilityOnly && amount.trim() === "") {
    if (alreadyLinked) return { ok: true, kind: "availability", events: [], replacedPrevious: false };
    try {
      const events = store.dispatch({ type: "setAvailable", itemId: item.id, placeId, available: true });
      return { ok: true, kind: "availability", events, replacedPrevious: false };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof DomainError ? err.message : "Operazione non riuscita.",
      };
    }
  }
  const preview = previewPrice({ amount, quantity, quantityUnit, itemUnit: item.unit });
  if (preview.kind !== "ok") {
    return {
      ok: false,
      error: preview.kind === "error" ? preview.message : "Scrivi prezzo e quantità.",
    };
  }
  try {
    const events = store.dispatch({
      type: "setPrice",
      itemId: item.id,
      placeId,
      amountCents: preview.amountCents,
      quantity: preview.quantity,
      quantityUnit,
      offer,
      observedOn: localDay(),
    });
    return {
      ok: true,
      kind: "price",
      events,
      replacedPrevious: events.some((e) => e.prev !== undefined),
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof DomainError ? err.message : "Salvataggio non riuscito.",
    };
  }
}

/** Resolves the active price form error, giving live preview errors precedence over submit errors. */
export function priceFormError(preview: PricePreview, submitError: string | null): string | null {
  return preview.kind === "error" ? preview.message : submitError;
}

export interface PriceFormErrorProps {
  preview: PricePreview;
  error: string | null;
}

/** Renders the active price form error alert, or nothing when valid. */
export function PriceFormError({ preview, error }: PriceFormErrorProps) {
  const msg = priceFormError(preview, error);
  return msg ? (
    <p role="alert" class="error">
      {msg}
    </p>
  ) : null;
}

export interface PriceFormState {
  amount: string;
  quantity: string;
  quantityUnit: QuantityUnit;
  offer: boolean;
  preview: PricePreview;
  error: string | null;
  setAmount(value: string): void;
  setQuantity(value: string): void;
  setQuantityUnit(unit: QuantityUnit): void;
  setOffer(offer: boolean): void;
  setError(error: string | null): void;
  reset(): void;
}

/** Shared state hook for shelf-price entry forms. */
export function usePriceForm(itemUnit: Unit): PriceFormState {
  const [amount, setAmountState] = useState("");
  const [quantity, setQuantityState] = useState("1");
  const [quantityUnit, setQuantityUnitState] = useState<QuantityUnit>(itemUnit);
  const [offer, setOffer] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const preview = previewPrice({ amount, quantity, quantityUnit, itemUnit });

  function setAmount(value: string) {
    setAmountState(value);
    setError(null);
  }

  function setQuantity(value: string) {
    setQuantityState(value);
    setError(null);
  }

  function setQuantityUnit(unit: QuantityUnit) {
    setQuantityUnitState(unit);
    setError(null);
  }

  function reset() {
    setAmountState("");
    setQuantityState("1");
    setQuantityUnitState(itemUnit);
    setOffer(false);
    setError(null);
  }

  return {
    amount,
    quantity,
    quantityUnit,
    offer,
    preview,
    error,
    setAmount,
    setQuantity,
    setQuantityUnit,
    setOffer,
    setError,
    reset,
  };
}

export interface PriceFieldsProps {
  itemUnit: Unit;
  amount: string;
  quantity: string;
  quantityUnit: QuantityUnit;
  onAmountInput(value: string): void;
  onQuantityInput(value: string): void;
  onQuantityUnitChange(unit: QuantityUnit): void;
  namePrefix: string;
  amountLabel: string;
  amountPlaceholder: string;
  autoFocus?: boolean;
}

/** Shared shelf-price fields grid (amount, quantity/pieces, unit). */
export function PriceFields({
  itemUnit,
  amount,
  quantity,
  quantityUnit,
  onAmountInput,
  onQuantityInput,
  onQuantityUnitChange,
  namePrefix,
  amountLabel,
  amountPlaceholder,
  autoFocus,
}: PriceFieldsProps) {
  const units = quantityUnitsFor(itemUnit);

  return (
    <div class="qp-fields-grid">
      <label class="sheet-field">
        <span class="sheet-field-label">{amountLabel}</span>
        <input
          name={`${namePrefix}-amount`}
          inputMode="decimal"
          placeholder={amountPlaceholder}
          value={amount}
          onInput={(e) => onAmountInput(e.currentTarget.value)}
          autofocus={autoFocus}
        />
      </label>
      <label class="sheet-field">
        <span class="sheet-field-label">{units.length > 1 ? "Quantità" : "Pezzi"}</span>
        <input
          name={`${namePrefix}-quantity`}
          inputMode="decimal"
          value={quantity}
          onInput={(e) => onQuantityInput(e.currentTarget.value)}
        />
      </label>
      <label class="sheet-field">
        <span class="sheet-field-label">Unità</span>
        <select
          name={`${namePrefix}-unit`}
          value={quantityUnit}
          disabled={units.length <= 1}
          onChange={(e) => onQuantityUnitChange(e.currentTarget.value as QuantityUnit)}
        >
          {units.map((u) => (
            <option key={u} value={u}>
              {quantityUnitLabel(u)}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}
