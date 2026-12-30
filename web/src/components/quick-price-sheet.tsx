/** @jsxImportSource preact */
import { brandsOf, pricesAt, type DomainEvent, type Item, type Place } from "@tamia/domain";
import { formatThreshold, formatUnitPrice } from "../format.ts";
import type { Store } from "../store/index.ts";
import { CloseIcon } from "./icons.tsx";
import { BrandField, PriceFields, PriceFormError, submitPriceEntry, usePriceForm } from "./price-form.tsx";
import { sheetDrag } from "./sheet-drag.ts";

interface QuickPriceSheetProps {
  store: Store;
  item: Item;
  place: Place;
  onClose(): void;
  onSaved?(item: Item, events: DomainEvent[], replacedPrevious: boolean): void;
}

/** Store mode micro-sheet for entering an item's shelf price with live unit-price preview. */
export function QuickPriceSheet({ store, item, place, onClose, onSaved }: QuickPriceSheetProps) {
  const { domain } = store.getState();
  // The brand of the price on the row, so that a new price updates the one just tapped.
  const form = usePriceForm(item.unit, pricesAt(domain, item.id, place.id)[0]?.brand);

  function handleSubmit(e: Event) {
    e.preventDefault();
    const res = submitPriceEntry(store, {
      item,
      placeId: place.id,
      amount: form.amount,
      quantity: form.quantity,
      quantityUnit: form.quantityUnit,
      brand: form.brand,
    });
    if (!res.ok) {
      form.setError(res.error);
      return;
    }
    onSaved?.(item, res.events, res.replacedPrevious);
    onClose();
  }

  return (
    <div class="sheet-backdrop" onClick={onClose}>
      <section
        class="sheet bottom-sheet quick-price-sheet"
        role="dialog"
        aria-modal="true"
        aria-label={`Prezzo rapido ${item.name}`}
        onClick={(e) => e.stopPropagation()}
        {...sheetDrag(onClose)}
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

        <form class="qp-body" onSubmit={handleSubmit}>
          <BrandField value={form.brand} brands={brandsOf(domain, item.id)} namePrefix="qp" offerNew onInput={form.setBrand} />
          <PriceFields
            itemUnit={item.unit}
            amount={form.amount}
            quantity={form.quantity}
            quantityUnit={form.quantityUnit}
            onAmountInput={form.setAmount}
            onQuantityInput={form.setQuantity}
            onQuantityUnitChange={form.setQuantityUnit}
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
              {form.preview.kind === "ok" ? formatUnitPrice(form.preview.unitCents, item.unit) : "--"}
            </span>
          </div>

          <PriceFormError preview={form.preview} error={form.error} />

          <button type="submit" class="btn-primary btn-block" disabled={form.preview.kind !== "ok"}>
            Salva prezzo
          </button>
        </form>
      </section>
    </div>
  );
}
