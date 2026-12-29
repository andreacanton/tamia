/** @jsxImportSource preact */
import { DomainError, type Item } from "@tamia/domain";
import { useState } from "preact/hooks";
import { dayInWords, parseTypedDay, typeDate, typedDay } from "../put-away.ts";
import type { Store } from "../store/index.ts";
import { CloseIcon } from "./icons.tsx";

/**
 * Store mode micro-sheet for the expiry date just read on the pack of what is in the cart. It waits on the item until it is put away at home;
 * one date, since packs with different dates are told apart there. Empty takes it back.
 */
export function ExpirySheet({ store, item, today, onClose, onSaved }: { store: Store; item: Item; today: string; onClose(): void; onSaved?(item: Item): void }) {
  const [text, setText] = useState(item.boughtExpiry === null ? "" : typedDay(item.boughtExpiry));
  const [error, setError] = useState<string | null>(null);
  const day = parseTypedDay(text, today);
  const wrong = text.trim() !== "" && day === null;

  function submit(e: Event) {
    e.preventDefault();
    if (wrong) return;
    try {
      store.dispatch({ type: "setBoughtExpiry", itemId: item.id, expiresOn: day });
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
          <div class="putaway-field">
            <input
              class="putaway-date-input"
              inputMode="numeric"
              autoComplete="off"
              autoFocus
              placeholder="gg/mm"
              aria-label={`Data di scadenza di ${item.name}`}
              aria-invalid={wrong}
              value={text}
              onInput={(e) => {
                setText(typeDate(text, e.currentTarget.value));
                setError(null);
              }}
            />
            <span class={wrong ? "putaway-hint is-wrong" : "putaway-hint"} aria-live="polite">
              {day !== null ? dayInWords(day) : wrong ? "Non è una data: scrivi giorno e mese, come 3/1" : "Come sulla confezione. Una sola data: se sono diverse, le dividi a casa."}
            </span>
          </div>
          {error ? (
            <p role="alert" class="error">
              {error}
            </p>
          ) : null}
          <button type="submit" class="consume-confirm putaway-next" disabled={wrong}>
            Salva
          </button>
        </form>
      </section>
    </div>
  );
}
