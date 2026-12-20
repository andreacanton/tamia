/** @jsxImportSource preact */
import {
  DomainError,
  ITEM_STATES,
  MAX_TEXT,
  UNITS,
  compareByName,
  linkedPlaces,
  priceKey,
  suggestedPlace,
  type DomainEvent,
  type Item,
  type ItemState,
  type Place,
  type Unit,
} from "@tamia/domain";
import type { ComponentChildren } from "preact";
import { useMemo, useState } from "preact/hooks";
import { ChevronLeftIcon, CloseIcon, StarIcon } from "../components/icons.tsx";
import {
  PriceFields,
  PriceFormError,
  submitPriceEntry,
  usePriceForm,
  type PriceFormState,
} from "../components/price-form.tsx";
import { centsToInput, formatDay, formatUnitPrice, inputToCents, stepQuantity, unitLabel } from "../format.ts";
import { useStore, type Store } from "../store/index.ts";

const SEGMENT_LABELS: Record<ItemState, string> = {
  needed: "Da comprare",
  watchlist: "Watchlist",
  reminder: "Promemoria",
  catalog: "Catalogo",
};

export interface SaveDetailsInput {
  item: Item;
  name: string;
  quantity: string;
  unit: Unit;
  state: ItemState;
  threshold: string;
  note: string;
  stalePlaces: Place[];
}

export type SaveDetailsResult =
  | { ok: true; events: DomainEvent[]; stateChanged: boolean }
  | { ok: false; error: string };

/** Validates and dispatches `editItem` (and clears stale prices if unit changed). */
export function saveItemDetails(
  store: Store,
  { item, name, quantity, unit, state, threshold, note, stalePlaces }: SaveDetailsInput,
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
        quantity: quantity.trim() === "" ? null : quantity.trim(),
        unit,
        state,
        threshold: cents,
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

interface ItemSheetProps {
  store: Store;
  item: Item;
  onClose(): void;
  /** Called after a save that changed the state, so Home/Store can offer the undo. */
  onStateChanged(item: Item, events: DomainEvent[]): void;
}

/** 4-state, 2-tab Item Detail bottom sheet: details, and the places the item is tied to. */
export function ItemSheet({ store, item, onClose, onStateChanged }: ItemSheetProps) {
  const { domain } = useStore(store);
  const places = useMemo(() => [...domain.places.values()].sort(compareByName), [domain]);

  const [tab, setTab] = useState<"details" | "places">("details");
  const [name, setName] = useState(item.name);
  const [quantity, setQuantity] = useState(item.quantity ?? "");
  const [unit, setUnit] = useState<Unit>(item.unit);
  const [state, setState] = useState<ItemState>(item.state);
  const [threshold, setThreshold] = useState(centsToInput(item.threshold));
  const [note, setNote] = useState(item.note);
  const [detailError, setDetailError] = useState<string | null>(null);

  const linkedCount = linkedPlaces(domain, item.id).length;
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
      quantity,
      unit,
      state,
      threshold,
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
            <p class="sheet-subtitle">Dettagli articolo e prezzi</p>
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
              aria-selected={tab === "places"}
              class={`sheet-tab${tab === "places" ? " is-active" : ""}`}
              onClick={() => setTab("places")}
            >
              <span>Luoghi</span>
              <span class="sheet-tab-badge">{linkedCount}</span>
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
                  <span class="sheet-field-label">Unità</span>
                  <select name="unit" value={unit} onChange={(e) => setUnit(e.currentTarget.value as Unit)}>
                    {UNITS.map((u) => (
                      <option key={u} value={u}>
                        {unitLabel(u)}
                      </option>
                    ))}
                  </select>
                </label>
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
              </div>

              <QuantityField
                value={quantity}
                onChange={(next) => {
                  setQuantity(next);
                  if (detailError) setDetailError(null);
                }}
              />

              <label class="sheet-field">
                <span class="sheet-field-label">Nota</span>
                <textarea
                  name="note"
                  rows={2}
                  maxLength={MAX_TEXT}
                  placeholder="Marca, formato, altri dettagli"
                  value={note}
                  onInput={(e) => setNote(e.currentTarget.value)}
                />
              </label>
            </form>
          ) : (
            <ItemPlaces store={store} item={item} unitChanged={unitChanged} onError={setDetailError} />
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

/**
 * Quantity in the sheet: − and + step a count ("2", "x2", empty = 1) by one; on other text
 * ("500 g") they are disabled and the text is edited in the field between them. Only the draft changes.
 */
export function QuantityField({ value, onChange }: { value: string; onChange(next: string): void }) {
  const draft = value.trim() === "" ? null : value;
  const down = stepQuantity(draft, -1);
  const up = stepQuantity(draft, 1);
  return (
    <div class="sheet-field">
      <label class="sheet-field-label" for="item-quantity">
        Quantità
      </label>
      <div class="qty-field">
        <button
          type="button"
          class="qty-field-btn"
          aria-label="Diminuisci quantità"
          disabled={down === undefined}
          onClick={() => down !== undefined && onChange(down ?? "")}
        >
          −
        </button>
        <input
          id="item-quantity"
          name="quantity"
          class="qty-field-input"
          placeholder="1"
          maxLength={MAX_TEXT}
          value={value}
          onInput={(e) => onChange(e.currentTarget.value)}
        />
        <button
          type="button"
          class="qty-field-btn"
          aria-label="Aumenta quantità"
          disabled={up === undefined}
          onClick={() => up !== undefined && onChange(up ?? "")}
        >
          +
        </button>
      </div>
    </div>
  );
}

/** What "Salva prezzo" and "Rimuovi" or "Aggiungi" do for the open editor. */
interface PriceEditorProps {
  label: string;
  itemUnit: Unit;
  form: PriceFormState;
  namePrefix: string;
  amountPlaceholder: string;
  hint?: string;
  saveLabel: string;
  onSave(): void;
  secondaryLabel: string;
  secondaryDanger?: boolean;
  onSecondary(): void;
  children?: ComponentChildren;
}

/** Shelf price, quantity and offer of one place, opened under its row or in "+ Aggiungi luogo". */
function PriceEditor(p: PriceEditorProps) {
  const { form } = p;
  return (
    <div
      class="price-editor"
      role="group"
      aria-label={p.label}
      onKeyDown={(e) => {
        const target = e.target as HTMLElement;
        if (e.key === "Enter" && target instanceof HTMLInputElement && target.type !== "checkbox") {
          e.preventDefault();
          p.onSave();
        }
      }}
    >
      {p.children}
      <PriceFields
        itemUnit={p.itemUnit}
        amount={form.amount}
        quantity={form.quantity}
        quantityUnit={form.quantityUnit}
        onAmountInput={form.setAmount}
        onQuantityInput={form.setQuantity}
        onQuantityUnitChange={form.setQuantityUnit}
        namePrefix={p.namePrefix}
        amountLabel="Scaffale (€)"
        amountPlaceholder={p.amountPlaceholder}
        autoFocus
      />
      <div class="price-editor-row">
        <label class="price-offer-check">
          <input type="checkbox" name={`${p.namePrefix}-offer`} checked={form.offer} onChange={(e) => form.setOffer(e.currentTarget.checked)} />
          <span>Prezzo in offerta</span>
        </label>
        {form.preview.kind === "ok" ? (
          <span class="price-preview-pill" data-testid="price-preview" aria-live="polite">
            {formatUnitPrice(form.preview.unitCents, p.itemUnit)}
          </span>
        ) : null}
      </div>
      {p.hint ? <p class="price-editor-hint">{p.hint}</p> : null}
      <PriceFormError preview={form.preview} error={form.error} />
      <div class="price-editor-actions">
        <button type="button" class={p.secondaryDanger ? "btn-danger-outline" : "btn-secondary"} onClick={p.onSecondary}>
          {p.secondaryLabel}
        </button>
        <button
          type="button"
          class="btn-primary btn-flex"
          disabled={form.preview.kind === "error" || form.preview.kind === "empty"}
          onClick={p.onSave}
        >
          {p.saveLabel}
        </button>
      </div>
    </div>
  );
}

const NEW_PLACE = "+new";

interface ItemPlacesProps {
  store: Store;
  item: Item;
  /** The unit was changed in Dettagli but not saved yet: prices cannot be entered. */
  unitChanged: boolean;
  onError(message: string | null): void;
}

/**
 * The "Luoghi" tab: every place the item is tied to, the star on the preferred one, the price
 * editor opened under a row, and "+ Aggiungi luogo". Every change is saved at once.
 */
export function ItemPlaces({ store, item, unitChanged, onError }: ItemPlacesProps) {
  const { domain } = useStore(store);
  const places = useMemo(() => [...domain.places.values()].sort(compareByName), [domain]);
  const form = usePriceForm(item.unit);
  /** The place whose editor is open, NEW_PLACE for "+ Aggiungi luogo", or null. */
  const [open, setOpen] = useState<string | null>(null);
  const [newPlaceId, setNewPlaceId] = useState("");

  const linked = linkedPlaces(domain, item.id);
  // Old data may still lack a preferred place: the star then shows the place the app suggests.
  const starredId = domain.items.get(item.id)?.placeId ?? suggestedPlace(domain, item.id)?.id ?? null;
  const unlinked = places.filter((p) => !linked.some((l) => l.id === p.id));
  const chosenNew = unlinked.some((p) => p.id === newPlaceId) ? newPlaceId : unlinked[0]?.id ?? "";

  function openEditor(id: string | null) {
    setOpen(id);
    form.reset();
    onError(null);
  }

  function run(action: () => void) {
    try {
      action();
      onError(null);
    } catch (err) {
      onError(err instanceof DomainError ? err.message : "Operazione non riuscita.");
    }
  }

  function star(place: Place) {
    if (place.id === starredId) return;
    run(() => store.dispatch({ type: "editItem", itemId: item.id, fields: { placeId: place.id } }));
  }

  function remove(place: Place) {
    run(() => store.dispatch({ type: "unlinkPlace", itemId: item.id, placeId: place.id }));
    setOpen(null);
  }

  function save(placeId: string, alreadyLinked: boolean) {
    const res = submitPriceEntry(store, {
      item,
      placeId,
      amount: form.amount,
      quantity: form.quantity,
      quantityUnit: form.quantityUnit,
      offer: form.offer,
      allowAvailabilityOnly: true,
      alreadyLinked,
    });
    if (!res.ok) return form.setError(res.error);
    openEditor(null);
  }

  return (
    <div class="sheet-prices-tab">
      {unitChanged ? <p class="muted">Salva prima la nuova unità</p> : null}
      {linked.length === 0 ? (
        <p class="sheet-prices-empty">Nessun luogo collegato. Il primo che aggiungi diventa il preferito.</p>
      ) : (
        <>
          <p class="sheet-places-hint">La stella indica il luogo preferito</p>
          <ul class="price-places-list">
            {linked.map((place) => {
              const price = domain.prices.get(priceKey(item.id, place.id));
              const available = domain.available.has(priceKey(item.id, place.id));
              const starred = place.id === starredId;
              const isOpen = open === place.id;
              const summary = price ? formatUnitPrice(price.cents, item.unit) : "senza prezzo";
              return (
                <li key={place.id} class={`price-place-card${isOpen ? " is-open" : ""}`}>
                  <div class="price-place-row">
                    <button
                      type="button"
                      class={`price-star${starred ? " is-on" : ""}`}
                      aria-pressed={starred}
                      aria-label={`Preferito ${place.name}`}
                      disabled={unitChanged}
                      onClick={() => star(place)}
                    >
                      <StarIcon size={20} filled={starred} />
                    </button>
                    <button
                      type="button"
                      class="price-place-main"
                      aria-expanded={isOpen}
                      aria-label={`Modifica ${place.name}, ${summary}`}
                      disabled={unitChanged}
                      onClick={() => openEditor(isOpen ? null : place.id)}
                    >
                      <span class="price-place-text">
                        <span class="price-place-top">
                          <span class="price-place-name">{place.name}</span>
                          {price?.offer ? <span class="badge badge--amber">offerta</span> : null}
                          {!price && available ? <span class="badge">disponibile</span> : null}
                        </span>
                        <span class="price-place-meta">
                          {price ? (
                            <>
                              <strong class="price-place-amount">{summary}</strong>
                              <span class="muted">{formatDay(price.observedOn)}</span>
                            </>
                          ) : (
                            <span class="muted">{summary}</span>
                          )}
                        </span>
                      </span>
                      <ChevronLeftIcon size={16} class="price-place-chevron" />
                    </button>
                  </div>
                  {isOpen ? (
                    <PriceEditor
                      label={`Prezzo ${place.name}`}
                      itemUnit={item.unit}
                      form={form}
                      namePrefix="price"
                      amountPlaceholder="es. 4,45"
                      saveLabel="Salva prezzo"
                      onSave={() => save(place.id, true)}
                      secondaryLabel="Rimuovi"
                      secondaryDanger
                      onSecondary={() => remove(place)}
                    />
                  ) : null}
                </li>
              );
            })}
          </ul>
        </>
      )}

      {places.length === 0 ? (
        <p class="muted">Crea prima un luogo da Luoghi.</p>
      ) : open === NEW_PLACE && chosenNew !== "" ? (
        <div class="price-add-card">
          <PriceEditor
            label="Aggiungi luogo"
            itemUnit={item.unit}
            form={form}
            namePrefix="new"
            amountPlaceholder="Facoltativo"
            hint="Senza prezzo il luogo viene segnato come disponibile."
            saveLabel="Aggiungi"
            onSave={() => save(chosenNew, false)}
            secondaryLabel="Annulla"
            onSecondary={() => openEditor(null)}
          >
            <label class="sheet-field">
              <span class="sheet-field-label">Luogo</span>
              <select name="new-place" value={chosenNew} onChange={(e) => setNewPlaceId(e.currentTarget.value)}>
                {unlinked.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
          </PriceEditor>
        </div>
      ) : unlinked.length > 0 ? (
        <button type="button" class="price-add-btn" disabled={unitChanged} onClick={() => openEditor(NEW_PLACE)}>
          + Aggiungi luogo
        </button>
      ) : null}
    </div>
  );
}
