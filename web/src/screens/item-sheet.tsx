/** @jsxImportSource preact */
import {
  DomainError,
  ITEM_STATES,
  MAX_TEXT,
  UNITS,
  compareByName,
  linkedPlaces,
  priceKey,
  type DomainEvent,
  type Item,
  type ItemState,
  type Place,
  type PriceValue,
  type Unit,
} from "@tamia/domain";
import { useMemo, useState } from "preact/hooks";
import { CloseIcon } from "../components/icons.tsx";
import {
  PriceFields,
  PriceFormError,
  submitPriceEntry,
  usePriceForm,
} from "../components/price-form.tsx";
import { centsToInput, formatDay, formatUnitPrice, inputToCents, unitLabel } from "../format.ts";
import { useStore, type Store } from "../store/index.ts";

export type ItemDetailTab = "details" | "prices";

const SEGMENT_LABELS: Record<ItemState, string> = {
  needed: "Da comprare",
  watchlist: "Watchlist",
  reminder: "Promemoria",
  catalog: "Catalogo",
};

export interface LinkedPriceRow {
  place: Place;
  price: PriceValue | undefined;
  available: boolean;
}

export interface SaveDetailsInput {
  item: Item;
  name: string;
  brand: string;
  quantity: string;
  unit: Unit;
  state: ItemState;
  threshold: string;
  placeId: string;
  note: string;
  stalePlaces: Place[];
}

export type SaveDetailsResult =
  | { ok: true; events: DomainEvent[]; stateChanged: boolean }
  | { ok: false; error: string };

/** Validates and dispatches `editItem` (and clears stale prices if unit changed). */
export function saveItemDetails(
  store: Store,
  { item, name, brand, quantity, unit, state, threshold, placeId, note, stalePlaces }: SaveDetailsInput,
): SaveDetailsResult {
  const cents = inputToCents(threshold);
  if (cents === undefined) {
    return { ok: false, error: "La soglia deve essere un importo, ad esempio 9,00." };
  }
  try {
    const events = store.dispatch({
      type: "editItem",
      itemId: item.id,
      fields: {
        name,
        brand: brand.trim() === "" ? null : brand.trim(),
        quantity: quantity.trim() === "" ? null : quantity.trim(),
        unit,
        state,
        threshold: cents,
        placeId: placeId === "" ? null : placeId,
        note,
      },
    });
    for (const p of stalePlaces) {
      store.dispatch({ type: "clearPrice", itemId: item.id, placeId: p.id });
    }
    return { ok: true, events, stateChanged: state !== item.state };
  } catch (err) {
    return { ok: false, error: err instanceof DomainError ? err.message : "Salvataggio non riuscito." };
  }
}

/** Moves an item into the `catalog` state (Archivia). */
export function archiveItem(store: Store, item: Item): DomainEvent[] {
  return store.dispatch({ type: "setState", itemId: item.id, state: "catalog" });
}

export interface ItemSheetProps {
  store: Store;
  item: Item;
  onClose(): void;
  /** Called after a save that changed the state, so Home/Store can offer the undo. */
  onStateChanged(item: Item, events: DomainEvent[]): void;
}

/** 4-state, 2-tab Item Detail bottom sheet. */
export function ItemSheet({ store, item, onClose, onStateChanged }: ItemSheetProps) {
  const { domain } = useStore(store);
  const places = useMemo(() => [...domain.places.values()].sort(compareByName), [domain]);

  const [tab, setTab] = useState<ItemDetailTab>("details");
  const [name, setName] = useState(item.name);
  const [brand, setBrand] = useState(item.brand ?? "");
  const [quantity, setQuantity] = useState(item.quantity ?? "");
  const [unit, setUnit] = useState<Unit>(item.unit);
  const [state, setState] = useState<ItemState>(item.state);
  const [threshold, setThreshold] = useState(centsToInput(item.threshold));
  const [note, setNote] = useState(item.note);
  const [placeId, setPlaceId] = useState(item.placeId ?? "");
  const [detailError, setDetailError] = useState<string | null>(null);

  const [selectedPricePlaceId, setSelectedPricePlaceId] = useState(item.placeId ?? "");
  const priceForm = usePriceForm(item.unit);

  const linked = linkedPlaces(domain, item.id);
  const priceRows: LinkedPriceRow[] = linked.map((place) => ({
    place,
    price: domain.prices.get(priceKey(item.id, place.id)),
    available: domain.available.has(priceKey(item.id, place.id)),
  }));
  const chosenPricePlace = places.some((p) => p.id === selectedPricePlaceId)
    ? selectedPricePlaceId
    : places[0]?.id ?? "";
  const unitChanged = unit !== item.unit;

  function handleSaveDetails(e?: Event) {
    e?.preventDefault();
    const stalePlaces = unitChanged ? places.filter((p) => domain.prices.has(priceKey(item.id, p.id))) : [];
    if (stalePlaces.length > 0 && !window.confirm("I prezzi salvati per questo articolo verranno rimossi")) {
      return;
    }
    const res = saveItemDetails(store, {
      item,
      name,
      brand,
      quantity,
      unit,
      state,
      threshold,
      placeId,
      note,
      stalePlaces,
    });
    if (!res.ok) {
      setDetailError(res.error);
      setTab("details");
      return;
    }
    if (res.stateChanged) onStateChanged({ ...item, name }, res.events);
    onClose();
  }

  function handleArchive() {
    try {
      const events = archiveItem(store, item);
      if (events.length > 0) onStateChanged(item, events);
      onClose();
    } catch (err) {
      setDetailError(err instanceof DomainError ? err.message : "Operazione non riuscita.");
    }
  }

  function handleSelectPricePlace(nextPlaceId: string) {
    setSelectedPricePlaceId(nextPlaceId);
    priceForm.reset();
  }

  function handleRemovePricePlace(place: Place, hasPrice: boolean, available: boolean) {
    try {
      if (hasPrice) store.dispatch({ type: "clearPrice", itemId: item.id, placeId: place.id });
      if (available) store.dispatch({ type: "setAvailable", itemId: item.id, placeId: place.id, available: false });
      priceForm.setError(null);
    } catch (err) {
      priceForm.setError(err instanceof DomainError ? err.message : "Operazione non riuscita.");
    }
  }

  function handleSavePrice() {
    const res = submitPriceEntry(store, {
      item,
      placeId: chosenPricePlace,
      amount: priceForm.amount,
      quantity: priceForm.quantity,
      quantityUnit: priceForm.quantityUnit,
      offer: priceForm.offer,
      allowAvailabilityOnly: true,
      alreadyLinked: linked.some((p) => p.id === chosenPricePlace),
    });
    if (!res.ok) {
      priceForm.setError(res.error);
      return;
    }
    priceForm.reset();
  }

  return (
    <div class="sheet-backdrop" onClick={onClose}>
      <section
        class="sheet bottom-sheet item-detail-sheet"
        role="dialog"
        aria-modal="true"
        aria-label={`Articolo ${item.name}`}
        onClick={(e) => e.stopPropagation()}
      >
        <div class="sheet-handle-bar">
          <div class="sheet-handle" />
        </div>

        <div class="sheet-header">
          <div class="sheet-header-text">
            <h3 class="sheet-title">{item.name}</h3>
            <p class="sheet-subtitle">{item.brand ? `Marca: ${item.brand}` : "Dettagli articolo e prezzi"}</p>
          </div>
          <button type="button" class="sheet-close" aria-label="Chiudi" onClick={onClose}>
            <CloseIcon size={16} />
          </button>
        </div>

        <div class="item-sheet-controls">
          <div class="state-segmented" role="group" aria-label="Stato">
            {ITEM_STATES.map((s) => (
              <button
                key={s}
                type="button"
                data-state={s}
                aria-pressed={state === s}
                class={`state-seg-btn${state === s ? " is-active" : ""}`}
                onClick={() => setState(s)}
              >
                {SEGMENT_LABELS[s]}
              </button>
            ))}
          </div>

          <div class="sheet-tabs" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={tab === "details"}
              class={`sheet-tab${tab === "details" ? " is-active" : ""}`}
              onClick={() => setTab("details")}
            >
              Dettagli
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "prices"}
              class={`sheet-tab${tab === "prices" ? " is-active" : ""}`}
              onClick={() => setTab("prices")}
            >
              <span>Prezzi per negozio</span>
              <span class="sheet-tab-badge">{priceRows.length}</span>
            </button>
          </div>
        </div>

        <div class="sheet-body thin-scroll">
          {tab === "details" ? (
            <form class="sheet-details-form" onSubmit={handleSaveDetails}>
              <label class="sheet-field">
                <span class="sheet-field-label">Nome articolo</span>
                <input
                  name="name"
                  maxLength={MAX_TEXT}
                  value={name}
                  onInput={(e) => {
                    setName(e.currentTarget.value);
                    if (detailError) setDetailError(null);
                  }}
                />
              </label>

              <div class="sheet-grid-2">
                <label class="sheet-field">
                  <span class="sheet-field-label">Marca</span>
                  <input
                    name="brand"
                    placeholder="Facoltativa"
                    maxLength={MAX_TEXT}
                    value={brand}
                    onInput={(e) => setBrand(e.currentTarget.value)}
                  />
                </label>
                <label class="sheet-field">
                  <span class="sheet-field-label">Unità</span>
                  <select name="unit" value={unit} onChange={(e) => setUnit(e.currentTarget.value as Unit)}>
                    {UNITS.map((u) => (
                      <option key={u} value={u}>
                        {unitLabel(u)}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div class="sheet-grid-2">
                <label class="sheet-field">
                  <span class="sheet-field-label">Soglia (€/unità)</span>
                  <input
                    name="threshold"
                    inputMode="decimal"
                    placeholder="es. 9,00"
                    value={threshold}
                    onInput={(e) => {
                      setThreshold(e.currentTarget.value);
                      if (detailError) setDetailError(null);
                    }}
                  />
                </label>
                <label class="sheet-field">
                  <span class="sheet-field-label">Luogo preferito</span>
                  <select name="placeId" value={placeId} onChange={(e) => setPlaceId(e.currentTarget.value)}>
                    <option value="">Nessuno (il più conveniente)</option>
                    {places.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <label class="sheet-field">
                <span class="sheet-field-label">Quantità</span>
                <input
                  name="quantity"
                  placeholder="es. 2, 500g"
                  maxLength={MAX_TEXT}
                  value={quantity}
                  onInput={(e) => {
                    setQuantity(e.currentTarget.value);
                    if (detailError) setDetailError(null);
                  }}
                />
              </label>

              <label class="sheet-field">
                <span class="sheet-field-label">Nota</span>
                <textarea
                  name="note"
                  rows={2}
                  maxLength={MAX_TEXT}
                  placeholder="Facoltativa"
                  value={note}
                  onInput={(e) => setNote(e.currentTarget.value)}
                />
              </label>
            </form>
          ) : (
            <div class="sheet-prices-tab">
              {priceRows.length === 0 ? (
                <p class="sheet-prices-empty">Nessun prezzo o negozio collegato.</p>
              ) : (
                <ul class="price-places-list">
                  {priceRows.map(({ place, price, available }) => {
                    const preferred = place.id === item.placeId;
                    const removable = price !== undefined || (available && !preferred);
                    const summary = price ? formatUnitPrice(price.cents, item.unit) : "senza prezzo";
                    return (
                      <li key={place.id} class="price-place-card">
                        <button
                          type="button"
                          class="price-place-main"
                          aria-label={`Modifica ${place.name}, ${summary}`}
                          disabled={unitChanged}
                          onClick={() => handleSelectPricePlace(place.id)}
                        >
                          <div class="price-place-top">
                            <span class="price-place-name">{place.name}</span>
                            {preferred ? <span class="badge badge--mint">preferito</span> : null}
                            {price?.offer ? <span class="badge badge--amber">offerta</span> : null}
                            {!price && available ? <span class="badge">disponibile</span> : null}
                          </div>
                          <div class="price-place-meta">
                            {price ? (
                              <>
                                <strong class="price-place-amount">{summary}</strong>
                                <span class="muted">{formatDay(price.observedOn)}</span>
                              </>
                            ) : (
                              <span class="muted">{summary}</span>
                            )}
                          </div>
                        </button>
                        {removable ? (
                          <button
                            type="button"
                            class="chip price-remove-btn"
                            aria-label={`Rimuovi ${price && preferred ? "prezzo " : ""}${place.name}`}
                            onClick={() => handleRemovePricePlace(place, price !== undefined, available && !preferred)}
                          >
                            Rimuovi
                          </button>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              )}

              <div
                class="price-form-card"
                role="group"
                aria-label="Luogo o prezzo"
                onKeyDown={(e) => {
                  const target = e.target as HTMLElement;
                  if (e.key === "Enter" && target instanceof HTMLInputElement && (target.type === "text" || target.type === "number")) {
                    e.preventDefault();
                    handleSavePrice();
                  }
                }}
              >
                <div class="price-form-header">
                  <h4 class="price-form-title">+ Registra prezzo</h4>
                  {priceForm.preview.kind === "ok" ? (
                    <span class="price-preview-pill" data-testid="price-preview" aria-live="polite">
                      {formatUnitPrice(priceForm.preview.unitCents, item.unit)}
                    </span>
                  ) : null}
                </div>

                {unitChanged ? (
                  <p class="muted">Salva prima la nuova unità</p>
                ) : places.length === 0 ? (
                  <p class="muted">Crea prima un luogo da Luoghi.</p>
                ) : (
                  <>
                    <label class="sheet-field">
                      <span class="sheet-field-label">Negozio</span>
                      <select
                        name="price-place"
                        value={chosenPricePlace}
                        onChange={(e) => handleSelectPricePlace(e.currentTarget.value)}
                      >
                        {places.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name}
                          </option>
                        ))}
                      </select>
                    </label>

                    <PriceFields
                      itemUnit={item.unit}
                      amount={priceForm.amount}
                      quantity={priceForm.quantity}
                      quantityUnit={priceForm.quantityUnit}
                      onAmountInput={priceForm.setAmount}
                      onQuantityInput={priceForm.setQuantity}
                      onQuantityUnitChange={priceForm.setQuantityUnit}
                      namePrefix="price"
                      amountLabel="Scaffale (€)"
                      amountPlaceholder="Facoltativo"
                    />

                    <div class="price-form-footer">
                      <label class="price-offer-check">
                        <input
                          type="checkbox"
                          name="price-offer"
                          checked={priceForm.offer}
                          onChange={(e) => priceForm.setOffer(e.currentTarget.checked)}
                        />
                        <span>Prezzo in offerta</span>
                      </label>
                      <button
                        type="button"
                        class="btn-surface-accent"
                        disabled={priceForm.preview.kind === "error" || priceForm.preview.kind === "empty"}
                        onClick={handleSavePrice}
                      >
                        Salva prezzo
                      </button>
                    </div>
                  </>
                )}

                <PriceFormError preview={priceForm.preview} error={priceForm.error} />
              </div>
            </div>
          )}

          {detailError ? (
            <p role="alert" class="error">
              {detailError}
            </p>
          ) : null}
        </div>

        <div class="sheet-footer">
          <button
            type="button"
            class="btn-secondary"
            disabled={item.state === "catalog"}
            onClick={handleArchive}
          >
            Archivia
          </button>
          <button type="button" class="btn-primary btn-flex" onClick={() => handleSaveDetails()}>
            Salva modifiche
          </button>
        </div>
      </section>
    </div>
  );
}
