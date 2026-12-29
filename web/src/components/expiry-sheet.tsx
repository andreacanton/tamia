/** @jsxImportSource preact */
import { DomainError, MAX_BOUGHT_LOTS, type Item } from "@tamia/domain";
import { useState } from "preact/hooks";
import { newLot, parseTypedDay, typedDay, typedPieces, type LotDraft } from "../put-away.ts";
import type { Store } from "../store/index.ts";
import { DateField } from "./date-field.tsx";
import { CloseIcon } from "./icons.tsx";
import { PiecesStepper } from "./put-away-list.tsx";

/**
 * Store mode sheet for the expiry dates just read on the packs of what is in the cart, each with its pieces: two yogurts with one date and
 * one with another are two dates. They wait on the item until it is put away at home. Nothing written takes them back.
 */
export function ExpirySheet({ store, item, today, onClose, onSaved }: { store: Store; item: Item; today: string; onClose(): void; onSaved?(item: Item): void }) {
  const [lots, setLots] = useState<readonly LotDraft[]>(
    item.boughtExpiry === null ? [newLot()] : item.boughtExpiry.map((l) => ({ text: typedDay(l.expiresOn!), pieces: String(l.pieces) })),
  );
  const [error, setError] = useState<string | null>(null);
  const change = (index: number, patch: Partial<LotDraft>) => {
    setLots((all) => all.map((lot, i) => (i === index ? { ...lot, ...patch } : lot)));
    setError(null);
  };
  const read = lots.map((lot) => ({ lot, day: parseTypedDay(lot.text, today), pieces: typedPieces(lot.pieces) }));
  /** Something is written that is not a date yet, or a number of pieces that is not one: saving would drop it, so it waits. */
  const unfinished = read.some(({ lot, day, pieces }) => lot.text.trim() !== "" && (day === null || !(pieces >= 1)));
  const total = read.reduce((sum, { day, pieces }) => sum + (day !== null && pieces >= 1 ? pieces : 0), 0);
  const label = (i: number) => (i === 0 ? item.name : `${item.name}, data ${i + 1}`);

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
          {read.map(({ lot, day }, i) => {
            const wrong = lot.text.length >= 5 && day === null;
            return (
              <div key={i} class="putaway-lot">
                <div class="putaway-field">
                  <DateField
                    value={lot.text}
                    today={today}
                    label={`Data di scadenza di ${label(i)}`}
                    invalid={wrong}
                    autoFocus={i === lots.length - 1 && lot.text === ""}
                    onChange={(text) => change(i, { text })}
                  />
                  <span class={wrong ? "putaway-hint is-wrong" : "putaway-hint"} aria-live="polite">
                    {wrong ? "Non è una data: giorno e mese, come 0301" : "Giorno e mese, come sulla confezione"}
                  </span>
                </div>
                <div class="putaway-pieces">
                  <span class="putaway-label">Quanti con questa data</span>
                  <PiecesStepper value={lot.pieces} label={label(i)} onChange={(pieces) => change(i, { pieces })} />
                </div>
                {i > 0 ? (
                  <button type="button" class="putaway-quiet" aria-label={`Togli la data ${i + 1} di ${item.name}`} onClick={() => setLots((all) => all.filter((_, at) => at !== i))}>
                    Togli
                  </button>
                ) : null}
              </div>
            );
          })}
          {lots.length > 1 ? <p class="putaway-total">Totale: {total} pezzi</p> : null}
          {error ? (
            <p role="alert" class="error">
              {error}
            </p>
          ) : null}
          <div class="putaway-other">
            {lots.length < MAX_BOUGHT_LOTS ? (
              <button type="button" class="putaway-quiet" aria-label={`Altra data di ${item.name}`} onClick={() => setLots((all) => [...all, newLot()])}>
                + Altra data
              </button>
            ) : null}
          </div>
          <button type="submit" class="consume-confirm putaway-next" disabled={unfinished}>
            Salva
          </button>
        </form>
      </section>
    </div>
  );
}
