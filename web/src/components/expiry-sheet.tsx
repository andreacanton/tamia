/** @jsxImportSource preact */
import { DomainError, type Item } from "@tamia/domain";
import { useState } from "preact/hooks";
import { newLot, parseTypedDay, typedDay, typedPieces, type LotDraft } from "../put-away.ts";
import type { Store } from "../store/index.ts";
import { CloseIcon } from "./icons.tsx";
import { LotsEditor } from "./lots-editor.tsx";

/**
 * Store mode sheet for the expiry dates just read on the packs of what is in the cart, each with its pieces: two yogurts with one date and
 * one with another are two dates. They wait on the item until it is put away at home. Nothing written takes them back.
 */
export function ExpirySheet({ store, item, today, onClose, onSaved }: { store: Store; item: Item; today: string; onClose(): void; onSaved?(item: Item): void }) {
  const [lots, setLots] = useState<readonly LotDraft[]>(
    item.boughtExpiry === null ? [{ ...newLot(), pieces: String(item.boughtPieces ?? 1) }] : item.boughtExpiry.map((l) => ({ text: typedDay(l.expiresOn!), pieces: String(l.pieces) })),
  );
  const [error, setError] = useState<string | null>(null);
  const read = lots.map((lot) => ({ lot, day: parseTypedDay(lot.text, today), pieces: typedPieces(lot.pieces) }));
  /** Something is written that is not a date yet, or a number of pieces that is not one: saving would drop it, so it waits. */
  const unfinished = read.some(({ lot, day, pieces }) => lot.text.trim() !== "" && (day === null || !(pieces >= 1)));
  const total = read.reduce((sum, { day, pieces }) => sum + (day !== null && pieces >= 1 ? pieces : 0), 0);

  function submit(e: Event) {
    e.preventDefault();
    if (unfinished) return;
    try {
      const written = read.flatMap(({ day, pieces }) => (day === null ? [] : [{ expiresOn: day, pieces }]));
      store.dispatch({ type: "setBoughtExpiry", itemId: item.id, lots: written });
      onSaved?.(item);
      onClose();
    } catch (err) {
      setError(err instanceof DomainError ? err.message : "Operazione non riuscita.");
    }
  }

  return (
    <div class="sheet-backdrop" onClick={onClose}>
      <section class="sheet bottom-sheet" role="dialog" aria-modal="true" aria-label={`Scadenza di ${item.name}`} onClick={(e) => e.stopPropagation()}>
        <div class="sheet-handle-bar">
          <div class="sheet-handle" />
        </div>
        <div class="sheet-header">
          <h3 class="sheet-title">{item.name} · scadenza</h3>
          <button type="button" class="sheet-close" aria-label="Chiudi" onClick={onClose}>
            <CloseIcon size={16} />
          </button>
        </div>
        <form class="putaway-sheet-body" onSubmit={submit}>
          <LotsEditor lots={lots} today={today} name={item.name} withPieces={true} onChange={(next) => { setLots(next); setError(null); }} />
          {error ? (
            <p role="alert" class="error">
              {error}
            </p>
          ) : null}
          <button type="submit" class="consume-confirm putaway-next" disabled={unfinished}>
            Salva
          </button>
        </form>
      </section>
    </div>
  );
}
