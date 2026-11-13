import { DomainError, ITEM_STATES, UNITS, type Item, type ItemState, type Unit } from "@tamia/domain";
import { useState } from "preact/hooks";
import { centsToInput, inputToCents, unitLabel } from "../format.ts";
import { stateLabel } from "../labels.ts";
import type { Store } from "../store/index.ts";

interface Props {
  store: Store;
  item: Item;
  onClose(): void;
  /** Called after a save that changed the state, so Home can offer the undo. */
  onStateChanged(item: Item): void;
}

export function ItemSheet({ store, item, onClose, onStateChanged }: Props) {
  const [name, setName] = useState(item.name);
  const [brand, setBrand] = useState(item.brand ?? "");
  const [unit, setUnit] = useState<Unit>(item.unit);
  const [state, setState] = useState<ItemState>(item.state);
  const [threshold, setThreshold] = useState(centsToInput(item.threshold));
  const [note, setNote] = useState(item.note);
  const [error, setError] = useState<string | null>(null);

  function save(e: Event) {
    e.preventDefault();
    const cents = inputToCents(threshold);
    if (cents === undefined) return setError("La soglia deve essere un importo, ad esempio 9,00.");
    try {
      store.dispatch({
        type: "editItem",
        itemId: item.id,
        fields: { name, brand: brand.trim() === "" ? null : brand.trim(), unit, state, threshold: cents, note },
      });
      if (state !== item.state) onStateChanged({ ...item, name });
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
          <input name="name" value={name} onInput={(e) => setName(e.currentTarget.value)} />
        </label>
        <label>
          Marca
          <input name="brand" value={brand} onInput={(e) => setBrand(e.currentTarget.value)} />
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
          Nota
          <textarea name="note" rows={2} value={note} onInput={(e) => setNote(e.currentTarget.value)} />
        </label>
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
