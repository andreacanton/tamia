import { DomainError, type DomainEvent, ITEM_STATES, linkedPlaces, priceKey, quantityUnitsFor, UNITS, type Item, type ItemState, type Place, type QuantityUnit, type Unit } from "@tamia/domain";
import { useMemo, useState } from "preact/hooks";
import { centsToInput, formatDay, formatUnitPrice, inputToCents, localDay, quantityUnitLabel, unitLabel } from "../format.ts";
import { previewPrice } from "../price-form.ts";
import { stateLabel } from "../labels.ts";
import { MAX_TEXT, centsError, textError } from "../limits.ts";
import { useStore, type Store } from "../store/index.ts";

interface Props {
  store: Store;
  item: Item;
  onClose(): void;
  /** Called after a save that changed the state, so Home can offer the undo. */
  onStateChanged(item: Item, events: DomainEvent[]): void;
  /** Opens the place and price form at once on this place ("Prezzo mancante" in Store mode). */
  pricePlaceId?: string;
}

export function ItemSheet({ store, item, onClose, onStateChanged, pricePlaceId }: Props) {
  const [name, setName] = useState(item.name);
  const [brand, setBrand] = useState(item.brand ?? "");
  const [unit, setUnit] = useState<Unit>(item.unit);
  const [state, setState] = useState<ItemState>(item.state);
  const [threshold, setThreshold] = useState(centsToInput(item.threshold));
  const [note, setNote] = useState(item.note);
  const [placeId, setPlaceId] = useState(item.placeId ?? "");
  const [error, setError] = useState<string | null>(null);
  const { domain } = useStore(store);
  const places = useMemo(() => [...domain.places.values()].sort((a, b) => a.name.localeCompare(b.name, "it")), [domain]);

  function save(e: Event) {
    e.preventDefault();
    const cents = inputToCents(threshold);
    if (cents === undefined) return setError("La soglia deve essere un importo, ad esempio 9,00.");
    const problem = textError("Il nome", name) ?? textError("La marca", brand) ?? textError("La nota", note) ?? centsError("La soglia", cents);
    if (problem) return setError(problem);
    const stale = unit !== item.unit ? places.filter((p) => domain.prices.has(priceKey(item.id, p.id))) : [];
    if (stale.length > 0 && !window.confirm("I prezzi salvati per questo articolo verranno rimossi")) return;
    try {
      for (const p of stale) store.dispatch({ type: "clearPrice", itemId: item.id, placeId: p.id });
      const events = store.dispatch({
        type: "editItem",
        itemId: item.id,
        fields: { name, brand: brand.trim() === "" ? null : brand.trim(), unit, state, threshold: cents, placeId: placeId === "" ? null : placeId, note },
      });
      if (state !== item.state) onStateChanged({ ...item, name }, events);
      onClose();
    } catch (err) {
      setError(err instanceof DomainError ? err.message : "Salvataggio non riuscito.");
    }
  }

  return (
    <div class="sheet-backdrop" onClick={onClose}>
      <form class="sheet" role="dialog" aria-label={`Articolo ${item.name}`} onSubmit={save} onClick={(e) => e.stopPropagation()}>
        <label>
          Nome
          <input name="name" maxLength={MAX_TEXT} value={name} onInput={(e) => setName(e.currentTarget.value)} />
        </label>
        <label>
          Marca
          <input name="brand" maxLength={MAX_TEXT} value={brand} onInput={(e) => setBrand(e.currentTarget.value)} />
        </label>
        <div class="row-fields">
          <label>
            Unità
            <select name="unit" value={unit} onChange={(e) => setUnit(e.currentTarget.value as Unit)}>
              {UNITS.map((u) => (
                <option key={u} value={u}>
                  {unitLabel(u)}
                </option>
              ))}
            </select>
          </label>
          <label>
            Stato
            <select name="state" value={state} onChange={(e) => setState(e.currentTarget.value as ItemState)}>
              {ITEM_STATES.map((s) => (
                <option key={s} value={s}>
                  {stateLabel(s)}
                </option>
              ))}
            </select>
          </label>
        </div>
        <label>
          Soglia (€ per unità)
          <input name="threshold" inputMode="decimal" placeholder="9,00" value={threshold} onInput={(e) => setThreshold(e.currentTarget.value)} />
        </label>
        <label>
          Luogo preferito
          <select name="placeId" value={placeId} onChange={(e) => setPlaceId(e.currentTarget.value)}>
            <option value="">Nessuno (il più conveniente)</option>
            {places.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Nota
          <textarea name="note" rows={2} maxLength={MAX_TEXT} value={note} onInput={(e) => setNote(e.currentTarget.value)} />
        </label>
        <Prices store={store} item={item} places={places} unitChanged={unit !== item.unit} initialPlaceId={pricePlaceId} />
        {error ? <p role="alert" class="error">{error}</p> : null}
        <div class="actions">
          <button type="button" class="secondary" onClick={onClose}>
            Chiudi
          </button>
          <button type="submit">Salva</button>
        </div>
      </form>
    </div>
  );
}

/** Places and prices of the item, saved at once (not with the sheet's Save). */
function Prices({ store, item, places, unitChanged, initialPlaceId }: { store: Store; item: Item; places: Place[]; unitChanged: boolean; initialPlaceId?: string }) {
  const { domain } = useStore(store);
  const [editing, setEditing] = useState(initialPlaceId !== undefined);
  const [placeId, setPlaceId] = useState(initialPlaceId ?? "");
  const [amount, setAmount] = useState("");
  const [quantity, setQuantity] = useState("1");
  const [quantityUnit, setQuantityUnit] = useState<QuantityUnit>(item.unit);
  const [offer, setOffer] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const linked = linkedPlaces(domain, item.id);
  const rows = linked.map((place) => ({ place, price: domain.prices.get(priceKey(item.id, place.id)), available: domain.available.has(priceKey(item.id, place.id)) }));
  const units = quantityUnitsFor(item.unit);
  const chosenPlace = places.some((p) => p.id === placeId) ? placeId : places[0]?.id ?? "";
  const preview = previewPrice({ amount, quantity, quantityUnit, itemUnit: item.unit });

  /** Opens the form on `place`, or on the preferred place, with an empty price. */
  function open(place?: string) {
    setPlaceId(place ?? item.placeId ?? "");
    setAmount("");
    setQuantity("1");
    setQuantityUnit(item.unit);
    setOffer(false);
    setError(null);
    setEditing(true);
  }

  function close() {
    setEditing(false);
    setError(null);
  }

  /** A blank amount only links the place; a filled one saves the price. */
  function save() {
    if (chosenPlace === "") return;
    if (preview.kind === "none") {
      if (linked.some((p) => p.id === chosenPlace)) return close();
      try {
        store.dispatch({ type: "setAvailable", itemId: item.id, placeId: chosenPlace, available: true });
        return close();
      } catch (err) {
        return setError(err instanceof DomainError ? err.message : "Operazione non riuscita.");
      }
    }
    if (preview.kind !== "ok") return setError(preview.kind === "error" ? preview.message : "Scrivi prezzo e quantità.");
    const tooHigh = centsError("Il prezzo", preview.amountCents) ?? centsError("Il prezzo unitario", preview.unitCents);
    if (tooHigh) return setError(tooHigh);
    try {
      store.dispatch({ type: "setPrice", itemId: item.id, placeId: chosenPlace, amountCents: preview.amountCents, quantity: preview.quantity, quantityUnit, offer, observedOn: localDay() });
      close();
    } catch (err) {
      setError(err instanceof DomainError ? err.message : "Salvataggio non riuscito.");
    }
  }

  /** Drops the price and the availability mark; the preferred place stays linked, so only its price goes. */
  function removePlace(place: Place, hasPrice: boolean, available: boolean) {
    try {
      if (hasPrice) store.dispatch({ type: "clearPrice", itemId: item.id, placeId: place.id });
      if (available) store.dispatch({ type: "setAvailable", itemId: item.id, placeId: place.id, available: false });
    } catch (err) {
      setError(err instanceof DomainError ? err.message : "Operazione non riuscita.");
    }
  }

  return (
    <fieldset class="prices">
      <legend>Luoghi e prezzi</legend>
      {rows.length === 0 ? <p class="muted">Nessun luogo.</p> : null}
      <ul class="rows">
        {rows.map(({ place, price, available }) => {
          const preferred = place.id === item.placeId;
          const removable = price !== undefined || (available && !preferred);
          const summary = price ? formatUnitPrice(price.cents, item.unit) : "senza prezzo";
          return (
            <li key={place.id}>
              <button type="button" class="place-row" aria-label={`Modifica ${place.name}, ${summary}`} disabled={unitChanged} onClick={() => open(place.id)}>
                <span class="place-name">{place.name}</span>
                {price ? (
                  <>
                    <span>{summary}</span>
                    <span class="muted">{formatDay(price.observedOn)}</span>
                    {price.offer ? <span class="badge">offerta</span> : null}
                  </>
                ) : (
                  <span class="muted">{summary}</span>
                )}
                {preferred ? <span class="badge">preferito</span> : null}
              </button>
              {removable ? (
                <button type="button" class="chip" aria-label={`Rimuovi ${price && preferred ? "prezzo " : ""}${place.name}`} onClick={() => removePlace(place, price !== undefined, available && !preferred)}>
                  Rimuovi
                </button>
              ) : null}
            </li>
          );
        })}
      </ul>
      {editing ? (
        <div
          class="price-form"
          role="group"
          aria-label="Luogo o prezzo"
          onKeyDown={(e) => {
            const target = e.target as HTMLElement;
            if (e.key === "Enter" && target instanceof HTMLInputElement && (target.type === "text" || target.type === "number")) {
              e.preventDefault();
              save();
            }
          }}
        >
          {places.length === 0 ? (
            <p class="muted">Crea prima un luogo da Luoghi.</p>
          ) : (
            <>
              <label>
                Luogo
                <select name="price-place" value={chosenPlace} onChange={(e) => setPlaceId(e.currentTarget.value)}>
                  {places.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Prezzo a scaffale (€)
                <input name="price-amount" inputMode="decimal" placeholder="Facoltativo" value={amount} onInput={(e) => setAmount(e.currentTarget.value)} />
              </label>
              <div class="row-fields">
                <label>
                  {units.length > 1 ? "Quantità" : "Pezzi"}
                  <input name="price-quantity" inputMode="decimal" value={quantity} onInput={(e) => setQuantity(e.currentTarget.value)} />
                </label>
                {units.length > 1 ? (
                  <label>
                    Unità
                    <select name="price-unit" value={quantityUnit} onChange={(e) => setQuantityUnit(e.currentTarget.value as QuantityUnit)}>
                      {units.map((u) => (
                        <option key={u} value={u}>
                          {quantityUnitLabel(u)}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : null}
              </div>
              <label class="check">
                <input type="checkbox" name="price-offer" checked={offer} onChange={(e) => setOffer(e.currentTarget.checked)} />
                In offerta
              </label>
              {preview.kind === "ok" ? <p data-testid="price-preview" aria-live="polite">{formatUnitPrice(preview.unitCents, item.unit)}</p> : null}
              {preview.kind === "error" ? <p role="alert" class="error">{preview.message}</p> : null}
            </>
          )}
          {error ? <p role="alert" class="error">{error}</p> : null}
          <div class="actions">
            <button type="button" class="secondary" onClick={close}>
              Annulla
            </button>
            <button type="button" disabled={places.length === 0 || preview.kind === "error" || preview.kind === "empty"} onClick={save}>
              Salva
            </button>
          </div>
        </div>
      ) : (
        <>
          <button type="button" class="secondary" disabled={unitChanged} onClick={() => open()}>
            Aggiungi luogo o prezzo
          </button>
          {unitChanged ? <p class="muted">Salva prima la nuova unità</p> : null}
        </>
      )}
    </fieldset>
  );
}
