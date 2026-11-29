/** @jsxImportSource preact */
import {
  DomainError,
  ITEM_STATES,
  UNITS,
  linkedPlaces,
  priceKey,
  quantityUnitsFor,
  type DomainEvent,
  type Item,
  type ItemState,
  type Place,
  type PriceValue,
  type QuantityUnit,
  type Unit,
} from "@tamia/domain";
import { useMemo, useState } from "preact/hooks";
import { CloseIcon } from "../components/icons.tsx";
import { submitQuickPrice } from "../components/quick-price-sheet.tsx";
import { centsToInput, formatDay, formatUnitPrice, inputToCents, quantityUnitLabel, unitLabel } from "../format.ts";
import { MAX_TEXT, centsError, textError } from "../limits.ts";
import { previewPrice, type PricePreview } from "../price-form.ts";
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
  const problem =
    textError("Il nome", name) ??
    textError("La marca", brand) ??
    textError("La quantità", quantity) ??
    textError("La nota", note) ??
    centsError("La soglia", cents);
  if (problem) return { ok: false, error: problem };
  try {
    for (const p of stalePlaces) {
      store.dispatch({ type: "clearPrice", itemId: item.id, placeId: p.id });
    }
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
    return { ok: true, events, stateChanged: state !== item.state };
  } catch (err) {
    return { ok: false, error: err instanceof DomainError ? err.message : "Salvataggio non riuscito." };
  }
}

/** Moves an item into the `catalog` state (Archivia). */
export function archiveItem(store: Store, item: Item): DomainEvent[] {
  return store.dispatch({ type: "setState", itemId: item.id, state: "catalog" });
}

export interface SavePriceInput {
  item: Item;
  placeId: string;
  amount: string;
  quantity: string;
  quantityUnit: QuantityUnit;
  offer: boolean;
  alreadyLinked: boolean;
}

export type SavePriceResult =
  | { ok: true }
  | { ok: false; error: string };

/** Saves either a shelf price (`setPrice`) or availability (`setAvailable`) when amount is blank. */
export function saveItemPriceOrAvailability(
  store: Store,
  { item, placeId, amount, quantity, quantityUnit, offer, alreadyLinked }: SavePriceInput,
): SavePriceResult {
  if (placeId === "") return { ok: false, error: "Seleziona un negozio." };
  if (amount.trim() === "") {
    if (alreadyLinked) return { ok: true };
    try {
      store.dispatch({ type: "setAvailable", itemId: item.id, placeId, available: true });
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof DomainError ? err.message : "Operazione non riuscita." };
    }
  }
  const res = submitQuickPrice(store, { item, placeId, amount, quantity, quantityUnit, offer });
  return res.ok ? { ok: true } : res;
}

export interface ItemSheetViewProps {
  item: Item;
  places: Place[];
  tab: ItemDetailTab;
  name: string;
  brand: string;
  quantity: string;
  unit: Unit;
  state: ItemState;
  threshold: string;
  placeId: string;
  note: string;
  detailError: string | null;
  priceRows: LinkedPriceRow[];
  pricePlaceId: string;
  priceAmount: string;
  priceQuantity: string;
  priceQuantityUnit: QuantityUnit;
  priceOffer: boolean;
  pricePreview: PricePreview;
  priceError: string | null;
  unitChanged: boolean;
  onTabChange(tab: ItemDetailTab): void;
  onStateChange(state: ItemState): void;
  onNameInput(value: string): void;
  onBrandInput(value: string): void;
  onQuantityInput(value: string): void;
  onUnitChange(unit: Unit): void;
  onThresholdInput(value: string): void;
  onPlaceIdChange(placeId: string): void;
  onNoteInput(value: string): void;
  onSaveDetails(e?: Event): void;
  onArchive(): void;
  onClose(): void;
  onSelectPricePlace(placeId: string): void;
  onRemovePricePlace(place: Place, hasPrice: boolean, available: boolean): void;
  onPriceAmountInput(value: string): void;
  onPriceQuantityInput(value: string): void;
  onPriceQuantityUnitChange(unit: QuantityUnit): void;
  onPriceOfferChange(offer: boolean): void;
  onSavePrice(): void;
}

/** Presentational 4-state, 2-tab Item Detail bottom sheet. */
export function ItemSheetView({
  item,
  places,
  tab,
  name,
  brand,
  quantity,
  unit,
  state,
  threshold,
  placeId,
  note,
  detailError,
  priceRows,
  pricePlaceId,
  priceAmount,
  priceQuantity,
  priceQuantityUnit,
  priceOffer,
  pricePreview,
  priceError,
  unitChanged,
  onTabChange,
  onStateChange,
  onNameInput,
  onBrandInput,
  onQuantityInput,
  onUnitChange,
  onThresholdInput,
  onPlaceIdChange,
  onNoteInput,
  onSaveDetails,
  onArchive,
  onClose,
  onSelectPricePlace,
  onRemovePricePlace,
  onPriceAmountInput,
  onPriceQuantityInput,
  onPriceQuantityUnitChange,
  onPriceOfferChange,
  onSavePrice,
}: ItemSheetViewProps) {
  const units = quantityUnitsFor(item.unit);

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
                onClick={() => onStateChange(s)}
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
              onClick={() => onTabChange("details")}
            >
              Dettagli
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "prices"}
              class={`sheet-tab${tab === "prices" ? " is-active" : ""}`}
              onClick={() => onTabChange("prices")}
            >
              <span>Prezzi per negozio</span>
              <span class="sheet-tab-badge">{priceRows.length}</span>
            </button>
          </div>
        </div>

        <div class="sheet-body thin-scroll">
          {tab === "details" ? (
            <form class="sheet-details-form" onSubmit={onSaveDetails}>
              <label class="sheet-field">
                <span class="sheet-field-label">Nome articolo</span>
                <input
                  name="name"
                  maxLength={MAX_TEXT}
                  value={name}
                  onInput={(e) => onNameInput(e.currentTarget.value)}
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
                    onInput={(e) => onBrandInput(e.currentTarget.value)}
                  />
                </label>
                <label class="sheet-field">
                  <span class="sheet-field-label">Unità</span>
                  <select name="unit" value={unit} onChange={(e) => onUnitChange(e.currentTarget.value as Unit)}>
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
                    onInput={(e) => onThresholdInput(e.currentTarget.value)}
                  />
                </label>
                <label class="sheet-field">
                  <span class="sheet-field-label">Luogo preferito</span>
                  <select name="placeId" value={placeId} onChange={(e) => onPlaceIdChange(e.currentTarget.value)}>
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
                  onInput={(e) => onQuantityInput(e.currentTarget.value)}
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
                  onInput={(e) => onNoteInput(e.currentTarget.value)}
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
                          onClick={() => onSelectPricePlace(place.id)}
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
                            onClick={() => onRemovePricePlace(place, price !== undefined, available && !preferred)}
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
                    onSavePrice();
                  }
                }}
              >
                <div class="price-form-header">
                  <h4 class="price-form-title">+ Registra prezzo</h4>
                  {pricePreview.kind === "ok" ? (
                    <span class="price-preview-pill" data-testid="price-preview" aria-live="polite">
                      {formatUnitPrice(pricePreview.unitCents, item.unit)}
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
                        value={pricePlaceId}
                        onChange={(e) => onSelectPricePlace(e.currentTarget.value)}
                      >
                        {places.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name}
                          </option>
                        ))}
                      </select>
                    </label>

                    <div class="qp-fields-grid">
                      <label class="sheet-field">
                        <span class="sheet-field-label">Scaffale (€)</span>
                        <input
                          name="price-amount"
                          inputMode="decimal"
                          placeholder="Facoltativo"
                          value={priceAmount}
                          onInput={(e) => onPriceAmountInput(e.currentTarget.value)}
                        />
                      </label>
                      <label class="sheet-field">
                        <span class="sheet-field-label">{units.length > 1 ? "Quantità" : "Pezzi"}</span>
                        <input
                          name="price-quantity"
                          inputMode="decimal"
                          value={priceQuantity}
                          onInput={(e) => onPriceQuantityInput(e.currentTarget.value)}
                        />
                      </label>
                      <label class="sheet-field">
                        <span class="sheet-field-label">Unità</span>
                        <select
                          name="price-unit"
                          value={priceQuantityUnit}
                          disabled={units.length <= 1}
                          onChange={(e) => onPriceQuantityUnitChange(e.currentTarget.value as QuantityUnit)}
                        >
                          {units.map((u) => (
                            <option key={u} value={u}>
                              {quantityUnitLabel(u)}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>

                    <div class="price-form-footer">
                      <label class="price-offer-check">
                        <input
                          type="checkbox"
                          name="price-offer"
                          checked={priceOffer}
                          onChange={(e) => onPriceOfferChange(e.currentTarget.checked)}
                        />
                        <span>Prezzo in offerta</span>
                      </label>
                      <button
                        type="button"
                        class="btn-surface-accent"
                        disabled={pricePreview.kind === "error" || pricePreview.kind === "empty"}
                        onClick={onSavePrice}
                      >
                        Salva prezzo
                      </button>
                    </div>
                  </>
                )}

                {pricePreview.kind === "error" ? (
                  <p role="alert" class="error">
                    {pricePreview.message}
                  </p>
                ) : priceError ? (
                  <p role="alert" class="error">
                    {priceError}
                  </p>
                ) : null}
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
            onClick={onArchive}
          >
            Archivia
          </button>
          <button type="button" class="btn-primary btn-flex" onClick={() => onSaveDetails()}>
            Salva modifiche
          </button>
        </div>
      </section>
    </div>
  );
}

interface Props {
  store: Store;
  item: Item;
  onClose(): void;
  /** Called after a save that changed the state, so Home/Store can offer the undo. */
  onStateChanged(item: Item, events: DomainEvent[]): void;
}

/** Connected 4-state, 2-tab Item Detail bottom sheet. */
export function ItemSheet({ store, item, onClose, onStateChanged }: Props) {
  const { domain } = useStore(store);
  const places = useMemo(
    () => [...domain.places.values()].sort((a, b) => a.name.localeCompare(b.name, "it")),
    [domain],
  );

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
  const [priceAmount, setPriceAmount] = useState("");
  const [priceQuantity, setPriceQuantity] = useState("1");
  const [priceQuantityUnit, setPriceQuantityUnit] = useState<QuantityUnit>(item.unit);
  const [priceOffer, setPriceOffer] = useState(false);
  const [priceError, setPriceError] = useState<string | null>(null);

  const linked = linkedPlaces(domain, item.id);
  const priceRows: LinkedPriceRow[] = linked.map((place) => ({
    place,
    price: domain.prices.get(priceKey(item.id, place.id)),
    available: domain.available.has(priceKey(item.id, place.id)),
  }));
  const chosenPricePlace = places.some((p) => p.id === selectedPricePlaceId)
    ? selectedPricePlaceId
    : places[0]?.id ?? "";
  const pricePreview = previewPrice({
    amount: priceAmount,
    quantity: priceQuantity,
    quantityUnit: priceQuantityUnit,
    itemUnit: item.unit,
  });

  function handleSaveDetails(e?: Event) {
    e?.preventDefault();
    const stalePlaces = unit !== item.unit ? places.filter((p) => domain.prices.has(priceKey(item.id, p.id))) : [];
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

  function resetPriceForm() {
    setPriceAmount("");
    setPriceQuantity("1");
    setPriceQuantityUnit(item.unit);
    setPriceOffer(false);
    setPriceError(null);
  }

  function handleSelectPricePlace(nextPlaceId: string) {
    setSelectedPricePlaceId(nextPlaceId);
    resetPriceForm();
  }

  function handleRemovePricePlace(place: Place, hasPrice: boolean, available: boolean) {
    try {
      if (hasPrice) store.dispatch({ type: "clearPrice", itemId: item.id, placeId: place.id });
      if (available) store.dispatch({ type: "setAvailable", itemId: item.id, placeId: place.id, available: false });
      setPriceError(null);
    } catch (err) {
      setPriceError(err instanceof DomainError ? err.message : "Operazione non riuscita.");
    }
  }

  function handleSavePrice() {
    const res = saveItemPriceOrAvailability(store, {
      item,
      placeId: chosenPricePlace,
      amount: priceAmount,
      quantity: priceQuantity,
      quantityUnit: priceQuantityUnit,
      offer: priceOffer,
      alreadyLinked: linked.some((p) => p.id === chosenPricePlace),
    });
    if (!res.ok) {
      setPriceError(res.error);
      return;
    }
    resetPriceForm();
  }

  return (
    <ItemSheetView
      item={item}
      places={places}
      tab={tab}
      name={name}
      brand={brand}
      quantity={quantity}
      unit={unit}
      state={state}
      threshold={threshold}
      placeId={placeId}
      note={note}
      detailError={detailError}
      priceRows={priceRows}
      pricePlaceId={chosenPricePlace}
      priceAmount={priceAmount}
      priceQuantity={priceQuantity}
      priceQuantityUnit={priceQuantityUnit}
      priceOffer={priceOffer}
      pricePreview={pricePreview}
      priceError={priceError}
      unitChanged={unit !== item.unit}
      onTabChange={setTab}
      onStateChange={setState}
      onNameInput={(v) => {
        setName(v);
        if (detailError) setDetailError(null);
      }}
      onBrandInput={setBrand}
      onQuantityInput={(v) => {
        setQuantity(v);
        if (detailError) setDetailError(null);
      }}
      onUnitChange={setUnit}
      onThresholdInput={(v) => {
        setThreshold(v);
        if (detailError) setDetailError(null);
      }}
      onPlaceIdChange={setPlaceId}
      onNoteInput={setNote}
      onSaveDetails={handleSaveDetails}
      onArchive={handleArchive}
      onClose={onClose}
      onSelectPricePlace={handleSelectPricePlace}
      onRemovePricePlace={handleRemovePricePlace}
      onPriceAmountInput={(v) => {
        setPriceAmount(v);
        if (priceError) setPriceError(null);
      }}
      onPriceQuantityInput={(v) => {
        setPriceQuantity(v);
        if (priceError) setPriceError(null);
      }}
      onPriceQuantityUnitChange={setPriceQuantityUnit}
      onPriceOfferChange={setPriceOffer}
      onSavePrice={handleSavePrice}
    />
  );
}
