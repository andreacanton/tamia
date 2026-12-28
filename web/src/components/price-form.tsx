/** @jsxImportSource preact */
import {
  DomainError,
  MAX_BRAND,
  brandKey,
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
  brand?: string;
}

export type SubmitPriceResult =
  | { ok: true; events: DomainEvent[]; replacedPrevious: boolean }
  | { ok: false; error: string };

/** Validates and dispatches `setPrice` at once: the quick price sheet of Store mode. */
export function submitPriceEntry(
  store: Store,
  { item, placeId, amount, quantity, quantityUnit, brand }: SubmitPriceInput,
): SubmitPriceResult {
  if (placeId === "") return { ok: false, error: "Seleziona un negozio." };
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
      brand,
      observedOn: localDay(),
    });
    return {
      ok: true,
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

export interface PriceFormErrorProps {
  preview: PricePreview;
  error: string | null;
}

/** Renders the active price form error alert (preview errors take precedence over submit errors), or nothing when valid. */
export function PriceFormError({ preview, error }: PriceFormErrorProps) {
  const msg = preview.kind === "error" ? preview.message : error;
  return msg ? (
    <p role="alert" class="error">
      {msg}
    </p>
  ) : null;
}

export interface PriceFormState {
  /** As typed; blank when the price is of no given brand. */
  brand: string;
  amount: string;
  quantity: string;
  quantityUnit: QuantityUnit;
  preview: PricePreview;
  error: string | null;
  setBrand(value: string): void;
  setAmount(value: string): void;
  setQuantity(value: string): void;
  setQuantityUnit(unit: QuantityUnit): void;
  setError(error: string | null): void;
  /** Empties the form, ready for a price of `brand`. */
  reset(brand?: string): void;
}

/** Shared state hook for shelf-price entry forms. */
export function usePriceForm(itemUnit: Unit, initialBrand = ""): PriceFormState {
  const [brand, setBrandState] = useState(initialBrand);
  const [amount, setAmountState] = useState("");
  const [quantity, setQuantityState] = useState("1");
  const [quantityUnit, setQuantityUnitState] = useState<QuantityUnit>(itemUnit);
  const [error, setError] = useState<string | null>(null);

  const preview = previewPrice({ amount, quantity, quantityUnit, itemUnit });

  function setBrand(value: string) {
    setBrandState(value);
    setError(null);
  }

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

  function reset(nextBrand = "") {
    setBrandState(nextBrand);
    setAmountState("");
    setQuantityState("1");
    setQuantityUnitState(itemUnit);
    setError(null);
  }

  return {
    brand,
    setBrand,
    amount,
    quantity,
    quantityUnit,
    preview,
    error,
    setAmount,
    setQuantity,
    setQuantityUnit,
    setError,
    reset,
  };
}

export interface BrandFieldProps {
  value: string;
  /** The brands the item already has a price for, at any place: one tap instead of typing. */
  brands: readonly string[];
  namePrefix: string;
  /** Offers "Nuova marca", which empties the field to write another one. */
  offerNew?: boolean;
  placeholder?: string;
  onInput(value: string): void;
}

/** The brand of the price being typed, optional. A brand already used is offered as a button. */
export function BrandField({ value, brands, namePrefix, offerNew = false, placeholder = "Facoltativa", onInput }: BrandFieldProps) {
  const others = brands.filter((b) => brandKey(b) !== brandKey(value));
  const showNew = offerNew && brandKey(value) !== "";
  return (
    <div class="brand-field">
      <label class="sheet-field">
        <span class="sheet-field-label">Marca</span>
        <input
          name={`${namePrefix}-brand`}
          maxLength={MAX_BRAND}
          placeholder={placeholder}
          autocomplete="off"
          value={value}
          onInput={(e) => onInput(e.currentTarget.value)}
        />
      </label>
      {others.length > 0 || showNew ? (
        <div class="brand-choices" role="group" aria-label="Altre marche">
          {others.map((brand) => (
            <button key={brand} type="button" class="brand-choice" onClick={() => onInput(brand)}>
              {brand}
            </button>
          ))}
          {showNew ? (
            <button
              type="button"
              class="brand-choice brand-choice--new"
              onClick={(e) => {
                onInput("");
                e.currentTarget.closest(".brand-field")?.querySelector("input")?.focus();
              }}
            >
              + Nuova marca
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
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
