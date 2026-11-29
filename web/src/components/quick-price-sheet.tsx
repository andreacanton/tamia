/** @jsxImportSource preact */
import { DomainError, quantityUnitsFor, type DomainEvent, type Item, type Place, type QuantityUnit } from "@tamia/domain";
import { useState } from "preact/hooks";
import { formatThreshold, formatUnitPrice, localDay, quantityUnitLabel } from "../format.ts";
import { centsError } from "../limits.ts";
import { previewPrice, type PricePreview } from "../price-form.ts";
import type { Store } from "../store/index.ts";
import { CloseIcon } from "./icons.tsx";

export interface SubmitQuickPriceInput {
  item: Item;
  placeId: string;
  amount: string;
  quantity: string;
  quantityUnit: QuantityUnit;
  offer: boolean;
}

export type SubmitQuickPriceResult =
  | { ok: true; events: DomainEvent[] }
  | { ok: false; error: string };

/** Validates and dispatches `setPrice` for a quick price entry in Store mode. */
export function submitQuickPrice(
  store: Store,
  { item, placeId, amount, quantity, quantityUnit, offer }: SubmitQuickPriceInput,
): SubmitQuickPriceResult {
  const preview = previewPrice({ amount, quantity, quantityUnit, itemUnit: item.unit });
  if (preview.kind !== "ok") {
    return {
      ok: false,
      error: preview.kind === "error" ? preview.message : "Scrivi prezzo e quantità.",
    };
  }
  const tooHigh = centsError("Il prezzo", preview.amountCents) ?? centsError("Il prezzo unitario", preview.unitCents);
  if (tooHigh) return { ok: false, error: tooHigh };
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
    return { ok: true, events };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof DomainError ? err.message : "Salvataggio non riuscito.",
    };
  }
}

export interface QuickPriceSheetViewProps {
  item: Item;
  place: Place;
  amount: string;
  quantity: string;
  quantityUnit: QuantityUnit;
  offer: boolean;
  preview: PricePreview;
  error: string | null;
  onAmountInput(value: string): void;
  onQuantityInput(value: string): void;
  onQuantityUnitChange(unit: QuantityUnit): void;
  onOfferChange(offer: boolean): void;
  onSubmit(e: Event): void;
  onClose(): void;
}

/** Presentational micro-sheet for recording a price in Store mode. */
export function QuickPriceSheetView({
  item,
  place,
  amount,
  quantity,
  quantityUnit,
  offer,
  preview,
  error,
  onAmountInput,
  onQuantityInput,
  onQuantityUnitChange,
  onOfferChange,
  onSubmit,
  onClose,
}: QuickPriceSheetViewProps) {
  const units = quantityUnitsFor(item.unit);

  return (
    <div class="sheet-backdrop" onClick={onClose}>
      <section
        class="sheet bottom-sheet quick-price-sheet"
        role="dialog"
        aria-modal="true"
        aria-label={`Prezzo rapido ${item.name}`}
        onClick={(e) => e.stopPropagation()}
      >
        <div class="sheet-handle-bar">
          <div class="sheet-handle" />
        </div>

        <div class="sheet-header">
          <div class="qp-header-info">
            <div class="qp-badges">
              <span class="qp-store-badge">{place.name}</span>
              <span class="qp-tag">Prezzo rapido</span>
            </div>
            <h3 class="sheet-title qp-item-title">{item.name}</h3>
          </div>
          <button type="button" class="sheet-close" aria-label="Chiudi" onClick={onClose}>
            <CloseIcon size={16} />
          </button>
        </div>

        <form class="qp-body" onSubmit={onSubmit}>
          <div class="qp-fields-grid">
            <label class="sheet-field">
              <span class="sheet-field-label">Prezzo (€)</span>
              <input
                name="qp-amount"
                inputMode="decimal"
                placeholder="es. 3,49"
                value={amount}
                onInput={(e) => onAmountInput(e.currentTarget.value)}
                autofocus
              />
            </label>
            <label class="sheet-field">
              <span class="sheet-field-label">{units.length > 1 ? "Quantità" : "Pezzi"}</span>
              <input
                name="qp-quantity"
                inputMode="decimal"
                value={quantity}
                onInput={(e) => onQuantityInput(e.currentTarget.value)}
              />
            </label>
            <label class="sheet-field">
              <span class="sheet-field-label">Unità</span>
              <select
                name="qp-unit"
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

          <div class="qp-preview-box">
            <div>
              <p class="qp-preview-label">Prezzo normalizzato</p>
              {item.threshold !== null ? (
                <p class="qp-threshold-hint">Soglia: {formatThreshold(item.threshold, item.unit)}</p>
              ) : null}
            </div>
            <span class="qp-preview-value" data-testid="quick-price-preview" aria-live="polite">
              {preview.kind === "ok" ? formatUnitPrice(preview.unitCents, item.unit) : "--"}
            </span>
          </div>

          <label class="qp-offer-check">
            <input
              type="checkbox"
              name="qp-offer"
              checked={offer}
              onChange={(e) => onOfferChange(e.currentTarget.checked)}
            />
            <span>Articolo in offerta / volantino</span>
          </label>

          {error ? (
            <p role="alert" class="error">
              {error}
            </p>
          ) : preview.kind === "error" ? (
            <p role="alert" class="error">
              {preview.message}
            </p>
          ) : null}

          <button type="submit" class="btn-primary btn-block" disabled={preview.kind !== "ok"}>
            Salva prezzo
          </button>
        </form>
      </section>
    </div>
  );
}

export interface QuickPriceSheetProps {
  store: Store;
  item: Item;
  place: Place;
  onClose(): void;
  onSaved?(item: Item, events: DomainEvent[]): void;
}

/** Store mode micro-sheet for entering an item's shelf price with live unit-price preview. */
export function QuickPriceSheet({ store, item, place, onClose, onSaved }: QuickPriceSheetProps) {
  const [amount, setAmount] = useState("");
  const [quantity, setQuantity] = useState("1");
  const [quantityUnit, setQuantityUnit] = useState<QuantityUnit>(item.unit);
  const [offer, setOffer] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const preview = previewPrice({ amount, quantity, quantityUnit, itemUnit: item.unit });

  function handleSubmit(e: Event) {
    e.preventDefault();
    const res = submitQuickPrice(store, {
      item,
      placeId: place.id,
      amount,
      quantity,
      quantityUnit,
      offer,
    });
    if (!res.ok) {
      setError(res.error);
      return;
    }
    onSaved?.(item, res.events);
    onClose();
  }

  return (
    <QuickPriceSheetView
      item={item}
      place={place}
      amount={amount}
      quantity={quantity}
      quantityUnit={quantityUnit}
      offer={offer}
      preview={preview}
      error={error}
      onAmountInput={(v) => {
        setAmount(v);
        if (error) setError(null);
      }}
      onQuantityInput={(v) => {
        setQuantity(v);
        if (error) setError(null);
      }}
      onQuantityUnitChange={(u) => {
        setQuantityUnit(u);
        if (error) setError(null);
      }}
      onOfferChange={setOffer}
      onSubmit={handleSubmit}
      onClose={onClose}
    />
  );
}
