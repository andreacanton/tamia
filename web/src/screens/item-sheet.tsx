/** @jsxImportSource preact */
import {
  DomainError,
  MAX_TEXT,
  brandKey,
  compareByName,
  type DomainEvent,
  type Item,
  type ItemState,
  type Place,
  type Unit,
} from "@tamia/domain";
import type { ComponentChildren } from "preact";
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { DeleteButton } from "../components/delete-button.tsx";
import { BoxIcon, CartIcon, ChevronLeftIcon, CloseIcon, MinusIcon, PlusIcon, StarIcon } from "../components/icons.tsx";
import { PantryFields } from "../components/pantry-fields.tsx";
import { BrandField, PriceFields, PriceFormError, usePriceForm, type PriceFormState } from "../components/price-form.tsx";
import { ScheduleFields } from "../components/schedule-fields.tsx";
import { sheetDrag } from "../components/sheet-drag.ts";
import { NO_BRAND, formatAgo, formatDay, formatUnitPrice, inputToCents, localDay, stepQuantity, unitLabel } from "../format.ts";
import { useStore, type Store } from "../store/index.ts";
import {
  linkInDraft,
  losesPrices,
  priceInDraft,
  saveDraft,
  useItemDraft,
  type DraftField,
  type DraftPlaceRow,
  type ItemDraft,
} from "../use-item-draft.ts";

const SEGMENT_LABELS: Partial<Record<ItemState, string>> = {
  needed: "Da comprare",
  reminder: "Promemoria",
  catalog: "Catalogo",
};
/** Watchlist is not a segment: it is the "Da tenere d'occhio" checkbox of a thing to buy. */
const SEGMENT_STATES: ("needed" | "catalog")[] = ["needed", "catalog"];

const UNIT_CHOICES: [Unit, string][] = [
  ["piece", "A pezzo"],
  ["kg", "Al kg"],
  ["l", "Al litro"],
];

interface ItemSheetProps {
  store: Store;
  item: Item;
  onClose(): void;
  /** Called after a save that changed something, with the saved name and the whole batch, so Home/Store can offer the undo. */
  onSaved(name: string, events: DomainEvent[]): void;
  /** Called after the item was deleted, for the same undo. */
  onDeleted(name: string, events: DomainEvent[]): void;
}

/** The open price editor: a linked place, or NEW_PLACE for "Collega un luogo". */
const NEW_PLACE = "+new";

/**
 * Item sheet, in two layouts picked by the state the item has: an article (to buy or in the catalog) is a page of
 * cards for the list, the prices, what is at home and the note; a memo is the schedule and the note. Nothing in the
 * sheet turns one into the other. Everything is a draft until "Salva".
 */
export function ItemSheet({ store, item, onClose, onSaved, onDeleted }: ItemSheetProps) {
  const { domain } = useStore(store);
  const places = useMemo(() => [...domain.places.values()].sort(compareByName), [domain]);
  const { draft, opened, unit, rows, brands, set, link, price, clearPrice, unlink, star } = useItemDraft(store, item);

  const [error, setError] = useState<string | null>(null);

  const form = usePriceForm(unit);
  const [open, setOpen] = useState<string | null>(null);
  /** True while the open editor is adding a price to its place, instead of updating one. */
  const [adding, setAdding] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (adding) formRef.current?.querySelector<HTMLInputElement>('input[name="price-brand"]')?.focus();
  }, [adding, open]);
  const [newPlaceId, setNewPlaceId] = useState("");
  const unlinked = places.filter((p) => !rows.some((r) => r.place.id === p.id));
  const chosenNew = unlinked.some((p) => p.id === newPlaceId) ? newPlaceId : (unlinked[0]?.id ?? "");

  function edit<F extends DraftField>(field: F, value: ItemDraft[F]) {
    set(field, value);
    setError(null);
  }

  /** Brings the card that holds what was refused into view. */
  function showCard(card: "details" | "places" | "pantry") {
    document.getElementById(`item-card-${card}`)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }

  /** Opens the editor on the price of `brand`, by default the one shown on the row. */
  function openEditor(id: string | null, brand = rows.find((r) => r.place.id === id)?.price?.brand) {
    setOpen(id);
    setAdding(false);
    setNewPlaceId("");
    form.reset(brand);
    setError(null);
  }

  function addPrice(id: string) {
    openEditor(id, "");
    setAdding(true);
  }

  function changeUnit(next: Unit) {
    // A price being typed is in the old unit.
    openEditor(null);
    form.setQuantityUnit(next);
    set("unit", next);
  }

  /** The price typed in the open editor, null when none, or why it cannot be used. */
  function typedPrice() {
    const { preview, quantityUnit, brand } = form;
    if (preview.kind === "none") {
      const known = rows.find((r) => r.place.id === open)?.prices ?? [];
      // A brand exists only through its price: without one, what was typed would be lost.
      const lost = brandKey(brand) !== "" && !known.some((p) => brandKey(p.brand) === brandKey(brand));
      return lost ? "Scrivi il prezzo di questa marca." : null;
    }
    // Adding must not replace: a second price at a place needs a brand to tell it from the one without.
    if (adding && brandKey(brand) === "" && rows.find((r) => r.place.id === open)?.prices.some((p) => !p.brand)) {
      return "Scrivi la marca: c'è già un prezzo senza marca.";
    }
    if (preview.kind === "ok") return { brand, amountCents: preview.amountCents, quantity: preview.quantity, quantityUnit, observedOn: localDay() };
    return preview.kind === "error" ? preview.message : "Scrivi prezzo e quantità.";
  }

  /** Moves the open editor into the draft. */
  function applyEditor(placeId: string) {
    const typed = typedPrice();
    if (typeof typed === "string") return form.setError(typed);
    const refused = typed ? price(placeId, typed) : open === NEW_PLACE ? link(placeId) : null;
    if (refused) return form.setError(refused);
    openEditor(null);
  }

  function handleSave(e: Event) {
    e.preventDefault();
    // A price typed but not confirmed in its editor is part of what the user sees: it is saved too.
    let next = draft;
    const placeId = open === NEW_PLACE ? chosenNew : open;
    if (placeId) {
      const typed = typedPrice();
      if (typeof typed === "string") {
        showCard("places");
        return form.setError(typed);
      }
      if (typed) next = priceInDraft(next, placeId, typed);
      else if (open === NEW_PLACE && newPlaceId !== "") next = linkInDraft(next, placeId);
    }
    if (losesPrices(domain, opened, next) && !window.confirm("I prezzi salvati per questo articolo verranno rimossi")) return;
    const res = saveDraft(store, opened, next);
    if (!res.ok) {
      showCard(res.tab);
      setError(res.error);
      return;
    }
    if (res.events.length > 0) onSaved(store.getState().domain.items.get(opened.id)?.name ?? opened.name, res.events);
    onClose();
  }

  function handleDelete() {
    try {
      onDeleted(item.name, store.dispatch({ type: "deleteItem", itemId: item.id }));
      onClose();
    } catch (err) {
      setError(err instanceof DomainError ? err.message : "Operazione non riuscita.");
    }
  }

  const thresholdCents = inputToCents(draft.threshold);
  const isMemo = draft.state === "reminder";
  // A memo is tied to places too: where it shows in Store mode.
  const placesList = (
    <ItemPlaces
      title={isMemo ? "Luoghi" : "Luoghi e prezzi"}
            rows={rows}
            unlinked={unlinked}
            noPlaces={places.length === 0}
            unit={unit}
            threshold={thresholdCents ?? null}
            form={form}
            brands={brands}
            open={open}
            adding={adding}
            onAddPrice={addPrice}
            chosenNew={chosenNew}
            onOpen={openEditor}
            onChooseNew={setNewPlaceId}
            onApply={applyEditor}
            onClearPrice={(id, brand) => {
              const refused = clearPrice(id, brand);
              form.reset();
              setError(refused);
            }}
            onStar={(id) => setError(star(id))}
            onUnlink={(id) => {
              const refused = unlink(id);
              openEditor(null);
              setError(refused);
            }}
          />
  );
  const isCatalog = draft.state === "catalog";
  const isWatched = draft.state === "watchlist";

  return (
    <div class="sheet-backdrop" onClick={onClose}>
      <section
        class={`sheet bottom-sheet item-detail-sheet is-${isMemo ? "memo" : "article"}`}
        role="dialog"
        aria-modal="true"
        aria-label={`${isMemo ? "Promemoria" : "Articolo"} ${item.name}`}
        onClick={(e) => e.stopPropagation()}
        {...sheetDrag(onClose)}
      >
        {/* A form cannot take the dialog role; display: contents keeps the sheet's flex layout. */}
        {/* noValidate: a half typed date gets the sheet's own message, not the browser's bubble. */}
        <form ref={formRef} class="item-sheet-form" noValidate onSubmit={handleSave}>
          <div class="sheet-handle-bar" aria-hidden="true">
            <div class="sheet-handle" />
          </div>

          <div class="sheet-header">
            <div class="sheet-header-text">
              {isMemo ? (
                <h2 class="sheet-title">Modifica Promemoria</h2>
              ) : (
                <input
                  class="sheet-title sheet-title-input"
                  name="name"
                  aria-label="Nome"
                  maxLength={MAX_TEXT}
                  value={draft.name}
                  onInput={(e) => edit("name", e.currentTarget.value)}
                />
              )}
            </div>
            <button type="button" class="sheet-close" aria-label="Chiudi" onClick={onClose}>
              <CloseIcon size={18} />
            </button>
          </div>

          {isMemo ? null : (
            <div class="item-sheet-controls">
              <div class="state-segmented state-segmented--two" role="group" aria-label="Stato">
                {SEGMENT_STATES.map((s) => {
                  // A watched item is still on the shopping side.
                  const active = draft.state === s || (s === "needed" && isWatched);
                  return (
                    <button
                      key={s}
                      type="button"
                      data-state={s}
                      aria-pressed={active}
                      class={`state-seg-btn${active ? " is-active" : ""}`}
                      onClick={() => edit("state", s)}
                    >
                      {s === "needed" ? <CartIcon size={18} /> : <BoxIcon size={18} />}
                      {SEGMENT_LABELS[s]}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div class="sheet-body thin-scroll item-sheet-cards">
            {isMemo ? (
              <>
                <section class="sheet-card" id="item-card-details" aria-label="Promemoria">
                  <ScheduleFields name={draft.name} onName={(next) => edit("name", next)} schedule={draft.schedule} storedNotice={opened.state === "reminder" ? opened.noticeDays : 0} doneOn={item.doneOn} onChange={(next) => edit("schedule", next)} />
                </section>
                <section class="sheet-card" id="item-card-places" aria-label="Luoghi">
                  {placesList}
                </section>
                <NoteCard draft={draft} onEdit={edit} />
              </>
            ) : (
              <>
                {isCatalog ? null : (
                  <section class="sheet-card" aria-label="Da comprare">
                    <QuantityField value={draft.quantity} onChange={(next) => edit("quantity", next)} />
                    <label class="check watch-check item-switch">
                      <input type="checkbox" checked={isWatched} onChange={(e) => edit("state", e.currentTarget.checked ? "watchlist" : "needed")} />
                      Da tenere d'occhio
                    </label>
                  </section>
                )}
                <section class="sheet-card" id="item-card-places" aria-label="Prezzi">
                  <PriceSettings draft={draft} unit={unit} onEdit={edit} onUnitChange={changeUnit} />
                  {placesList}
                </section>
                <section class="sheet-card" id="item-card-pantry" aria-label="In casa">
                  <span class="sheet-card-title">In casa</span>
                  <PantryFields pantry={draft.pantry} storedNotice={opened.expiryNoticeDays} onChange={(next) => edit("pantry", next)} />
                </section>
                <NoteCard draft={draft} onEdit={edit} />
                {isCatalog ? (
                  <button type="button" class="sheet-card sheet-card-action" onClick={() => edit("state", "needed")}>
                    Metti in lista
                    <CartIcon size={20} />
                  </button>
                ) : null}
              </>
            )}
          </div>

          {error ? (
            <p role="alert" class="error item-sheet-error">
              {error}
            </p>
          ) : null}
          <div class="sheet-footer">
            <DeleteButton onDelete={handleDelete} />
            <button type="submit" class="btn-primary item-save-btn">
              Salva
            </button>
          </div>
        </form>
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
    <div class="qty-row">
      <label class="qty-row-label" for="item-quantity">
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
          <MinusIcon size={18} />
        </button>
        <input
          id="item-quantity"
          name="quantity"
          class="qty-field-input"
          placeholder="1"
          maxLength={MAX_TEXT}
          autocomplete="off"
          style={{ width: `${Math.min(Math.max(value.length, 2), 14) + 2}ch` }}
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
          <PlusIcon size={18} />
        </button>
      </div>
    </div>
  );
}

/** The unit the prices are in and the "max X €" threshold, a reference shown on the rows. */
function PriceSettings({ draft, unit, onEdit, onUnitChange }: { draft: ItemDraft; unit: Unit; onEdit<F extends DraftField>(field: F, value: ItemDraft[F]): void; onUnitChange(unit: Unit): void }) {
  return (
    <div class="sheet-details-form">
      <div class="sheet-field">
        <span class="sheet-field-label" id="item-unit-label">
          Prezzo
        </span>
        <div class="unit-segmented" role="group" aria-labelledby="item-unit-label">
          {UNIT_CHOICES.map(([u, label]) => (
            <button
              key={u}
              type="button"
              aria-pressed={unit === u}
              class={`unit-seg-btn${unit === u ? " is-active" : ""}`}
              onClick={() => unit !== u && onUnitChange(u)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <label class="sheet-field">
        <span class="sheet-field-label">Soglia della watchlist</span>
        <span class="threshold-field">
          <input
            name="threshold"
            inputMode="decimal"
            placeholder="es. 9,00"
            value={draft.threshold}
            onInput={(e) => onEdit("threshold", e.currentTarget.value)}
          />
          <span aria-hidden="true">€/{unitLabel(unit)}</span>
        </span>
      </label>
    </div>
  );
}

function NoteCard({ draft, onEdit }: { draft: ItemDraft; onEdit<F extends DraftField>(field: F, value: ItemDraft[F]): void }) {
  return (
    <section class="sheet-card sheet-details-form">
      <label class="sheet-field">
        <span class="sheet-field-label">Nota</span>
        <textarea
          name="note"
          rows={1}
          maxLength={MAX_TEXT}
          placeholder="Formato, altri dettagli"
          value={draft.note}
          onInput={(e) => onEdit("note", e.currentTarget.value)}
        />
      </label>
    </section>
  );
}

/** The confirm and secondary actions of the open editor. They only change the draft. */
interface PriceEditorProps {
  label: string;
  itemUnit: Unit;
  form: PriceFormState;
  brands: readonly string[];
  brandPlaceholder?: string;
  namePrefix: string;
  amountPlaceholder: string;
  hint?: string;
  applyLabel: string;
  /** A place can be linked with no price; an existing row needs one. */
  priceOptional?: boolean;
  onApply(): void;
  secondaryLabel: string;
  secondaryDanger?: boolean;
  onSecondary(): void;
  children?: ComponentChildren;
}

/** Shelf price and quantity of one place, opened under its row or in "Collega un luogo". */
function PriceEditor(p: PriceEditorProps) {
  const { form } = p;
  return (
    <div
      class="price-editor"
      role="group"
      aria-label={p.label}
      onKeyDown={(e) => {
        if (e.key === "Enter" && e.target instanceof HTMLInputElement) {
          // Enter confirms this price, it does not save the sheet.
          e.preventDefault();
          p.onApply();
        }
      }}
    >
      {p.children}
      <BrandField value={form.brand} brands={p.brands} placeholder={p.brandPlaceholder} namePrefix={p.namePrefix} onInput={form.setBrand} />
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
      {form.preview.kind === "ok" ? (
        <span class="price-preview-pill" data-testid="price-preview" aria-live="polite">
          {formatUnitPrice(form.preview.unitCents, p.itemUnit)}
        </span>
      ) : null}
      {p.hint ? <p class="price-editor-hint">{p.hint}</p> : null}
      <PriceFormError preview={form.preview} error={form.error} />
      <div class="price-editor-actions">
        <button type="button" class={p.secondaryDanger ? "btn-danger-outline" : "btn-secondary"} onClick={p.onSecondary}>
          {p.secondaryLabel}
        </button>
        <button
          type="button"
          class="btn-primary btn-flex"
          disabled={form.preview.kind !== "ok" && !(p.priceOptional && form.preview.kind === "none")}
          onClick={p.onApply}
        >
          {p.applyLabel}
        </button>
      </div>
    </div>
  );
}

/** "Preferito · aggiornato oggi", "Aggiornato 2 settimane fa", "Nessun prezzo". */
export function placeMeta({ price, starred }: Pick<DraftPlaceRow, "price" | "starred">, today: string = localDay()): string {
  const text = price ? `aggiornato ${formatAgo(price.observedOn, today)}` : "nessun prezzo";
  return starred ? `Preferito · ${text}` : text[0]!.toUpperCase() + text.slice(1);
}

interface ItemPlacesProps {
  /** "Luoghi e prezzi" for an article, "Luoghi" for a memo, which has no price to speak of. */
  title: string;
  rows: DraftPlaceRow[];
  unlinked: Place[];
  noPlaces: boolean;
  unit: Unit;
  threshold: number | null;
  form: PriceFormState;
  brands: readonly string[];
  open: string | null;
  adding: boolean;
  onAddPrice(placeId: string): void;
  chosenNew: string;
  onOpen(id: string | null, brand?: string): void;
  onChooseNew(placeId: string): void;
  onApply(placeId: string): void;
  onClearPrice(placeId: string, brand: string): void;
  onStar(placeId: string): void;
  onUnlink(placeId: string): void;
}

/**
 * The places card: every place the item is tied to, the star on the preferred one, the price
 * editor opened under a row, and "Collega un luogo". It shows and changes the draft only.
 */
export function ItemPlaces(p: ItemPlacesProps) {
  const { rows, unit, form, open } = p;
  return (
    <div class="sheet-prices-tab">
      <div class="sheet-places-head">
        <span class="sheet-places-title">{p.title}</span>
        {p.threshold !== null ? (
          <span class="sheet-places-threshold">
            Soglia <strong>{formatUnitPrice(p.threshold, unit)}</strong>
          </span>
        ) : null}
      </div>
      {rows.length === 0 ? (
        <p class="sheet-prices-empty">Nessun luogo collegato. Il primo che aggiungi diventa il preferito.</p>
      ) : (
        <ul class="price-places-list">
          {rows.map(({ place, price, prices, starred }) => {
            const isOpen = open === place.id;
            const amount = price ? formatUnitPrice(price.cents, unit) : null;
            return (
              <li key={place.id} class={`price-place-card${starred ? " is-preferred" : ""}${isOpen ? " is-open" : ""}`}>
                <div class="price-place-row">
                  <button
                    type="button"
                    class={`price-star${starred ? " is-on" : ""}`}
                    aria-pressed={starred}
                    aria-label={`Preferito ${place.name}`}
                    onClick={() => !starred && p.onStar(place.id)}
                  >
                    <span class="price-star-box">
                      <StarIcon size={18} filled={starred} />
                    </span>
                  </button>
                  <button
                    type="button"
                    class="price-place-main"
                    aria-expanded={isOpen}
                    aria-label={`Modifica ${place.name}, ${amount ?? "nessun prezzo"}`}
                    onClick={() => p.onOpen(isOpen ? null : place.id)}
                  >
                    <span class="price-place-text">
                      <span class="price-place-name">{place.name}</span>
                      <span class="price-place-meta" title={price ? formatDay(price.observedOn) : undefined}>
                        {placeMeta({ price, starred })}
                      </span>
                    </span>
                    <span class="price-place-amount">{amount ?? "—"}</span>
                    <ChevronLeftIcon size={16} class="price-place-chevron" />
                  </button>
                </div>
                {prices.some((x) => x.brand) ? (
                  <div class="brand-prices" role="group" aria-label={`Marche ${place.name}`}>
                    {prices.map(({ brand = "", cents }) => (
                      <div key={brand} class="brand-price">
                        <button
                          type="button"
                          class="brand-price-main"
                          aria-label={`Aggiorna ${brand || NO_BRAND}, ${formatUnitPrice(cents, unit)}`}
                          onClick={() => p.onOpen(place.id, brand)}
                        >
                          <span class="brand-price-name">{brand || NO_BRAND}</span>
                          <span>{formatUnitPrice(cents, unit)}</span>
                        </button>
                        {isOpen ? (
                          <button
                            type="button"
                            class="brand-price-remove"
                            aria-label={`Togli il prezzo ${brand || NO_BRAND}`}
                            onClick={() => p.onClearPrice(place.id, brand)}
                          >
                            <CloseIcon size={16} />
                          </button>
                        ) : null}
                      </div>
                    ))}
                  </div>
                ) : null}
                {!(isOpen && p.adding) && (isOpen ? price : price?.brand) ? (
                  <button type="button" class="brand-add-btn" aria-label={`Aggiungi un prezzo ${place.name}`} onClick={() => p.onAddPrice(place.id)}>
                    <PlusIcon size={16} />
                    Aggiungi un prezzo
                  </button>
                ) : null}
                {isOpen ? (
                  <PriceEditor
                    label={`${p.adding ? "Nuovo prezzo" : "Prezzo"} ${place.name}`}
                    itemUnit={unit}
                    form={form}
                    brands={p.brands}
                    brandPlaceholder={p.adding && prices.some((x) => !x.brand) ? "Nome della marca" : undefined}
                    namePrefix="price"
                    amountPlaceholder="es. 4,45"
                    applyLabel={p.adding ? "Aggiungi prezzo" : "Usa questo prezzo"}
                    onApply={() => p.onApply(place.id)}
                    secondaryLabel={p.adding ? "Annulla" : "Scollega"}
                    secondaryDanger={!p.adding}
                    onSecondary={() => (p.adding ? p.onOpen(null) : p.onUnlink(place.id))}
                  />
                ) : null}
              </li>
            );
          })}
        </ul>
      )}

      {p.noPlaces ? (
        <p class="muted">Crea prima un luogo da Luoghi.</p>
      ) : open === NEW_PLACE && p.chosenNew !== "" ? (
        <div class="price-add-card">
          <PriceEditor
            label="Collega un luogo"
            itemUnit={unit}
            form={form}
            brands={p.brands}
            namePrefix="new"
            amountPlaceholder="Facoltativo"
            hint="Senza prezzo il luogo viene segnato come disponibile."
            applyLabel="Collega"
            priceOptional
            onApply={() => p.onApply(p.chosenNew)}
            secondaryLabel="Annulla"
            onSecondary={() => p.onOpen(null)}
          >
            <label class="sheet-field">
              <span class="sheet-field-label">Luogo</span>
              <select name="new-place" value={p.chosenNew} onChange={(e) => p.onChooseNew(e.currentTarget.value)}>
                {p.unlinked.map((place) => (
                  <option key={place.id} value={place.id}>
                    {place.name}
                  </option>
                ))}
              </select>
            </label>
          </PriceEditor>
        </div>
      ) : p.unlinked.length > 0 ? (
        <button type="button" class="price-add-btn" onClick={() => p.onOpen(NEW_PLACE)}>
          <PlusIcon size={18} />
          Collega un luogo
        </button>
      ) : null}
    </div>
  );
}
