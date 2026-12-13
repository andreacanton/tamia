/** @jsxImportSource preact */
import type { DomainEvent, Item, Place, QuantityUnit } from "@tamia/domain";
import { formatThreshold, formatUnitPrice } from "../format.ts";
import type { Store } from "../store/index.ts";
import { CloseIcon } from "./icons.tsx";
import { PriceFields, PriceFormError, submitPriceEntry, usePriceForm, type PricePreview } from "./price-form.tsx";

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
          <PriceFields
            itemUnit={item.unit}
            amount={amount}
            quantity={quantity}
            quantityUnit={quantityUnit}
            onAmountInput={onAmountInput}
            onQuantityInput={onQuantityInput}
            onQuantityUnitChange={onQuantityUnitChange}
            namePrefix="qp"
            amountLabel="Prezzo (€)"
            amountPlaceholder="es. 3,49"
            autoFocus
          />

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

          <PriceFormError preview={preview} error={error} />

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
  onSaved?(item: Item, events: DomainEvent[], replacedPrevious: boolean): void;
}

/** Store mode micro-sheet for entering an item's shelf price with live unit-price preview. */
export function QuickPriceSheet({ store, item, place, onClose, onSaved }: QuickPriceSheetProps) {
  const form = usePriceForm(item.unit);

  function handleSubmit(e: Event) {
    e.preventDefault();
    const res = submitPriceEntry(store, {
      item,
      placeId: place.id,
      amount: form.amount,
      quantity: form.quantity,
      quantityUnit: form.quantityUnit,
      offer: form.offer,
    });
    if (!res.ok) {
      form.setError(res.error);
      return;
    }
    onSaved?.(item, res.events, res.replacedPrevious);
    onClose();
  }

  return (
    <QuickPriceSheetView
      item={item}
      place={place}
      amount={form.amount}
      quantity={form.quantity}
      quantityUnit={form.quantityUnit}
      offer={form.offer}
      preview={form.preview}
      error={form.error}
      onAmountInput={form.setAmount}
      onQuantityInput={form.setQuantity}
      onQuantityUnitChange={form.setQuantityUnit}
      onOfferChange={form.setOffer}
      onSubmit={handleSubmit}
      onClose={onClose}
    />
  );
}
