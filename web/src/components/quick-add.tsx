import { DomainError, type DomainEvent, type DomainState, parseEntry, search, type Item, type ItemState } from "@tamia/domain";
import { useMemo, useState } from "preact/hooks";
import { stateLabel } from "../labels.ts";
import { MAX_TEXT, centsError, textError } from "../limits.ts";
import type { Store } from "../store/index.ts";

const QUICK_MATCHES = 5;

const message = (err: unknown) => (err instanceof DomainError ? err.message : "Operazione non riuscita.");

const REACTIVATE: { state: ItemState; label: string }[] = [
  { state: "needed", label: "Da comprare" },
  { state: "watchlist", label: "Tieni d'occhio" },
  { state: "reminder", label: "Promemoria" },
];

interface QuickAddProps {
  store: Store;
  domain: DomainState;
  offer(label: string, events: DomainEvent[]): void;
}

export function QuickAdd({ store, domain, offer }: QuickAddProps) {
  const [text, setText] = useState("");
  const [showAll, setShowAll] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const matches = useMemo(() => search(domain, parseEntry(text).name), [domain, text]);
  const shown = showAll ? matches : matches.slice(0, QUICK_MATCHES);

  function run(action: () => DomainEvent[], undoLabel?: string): boolean {
    try {
      const events = action();
      setError(null);
      if (undoLabel) offer(undoLabel, events);
      return true;
    } catch (err) {
      setError(message(err));
      return false;
    }
  }

  function submit(e: Event) {
    e.preventDefault();
    if (text.trim() === "") return;
    const problem = textError("Il testo", text) ?? centsError("Il prezzo massimo", parseEntry(text).threshold?.cents);
    if (problem) return setError(problem);
    if (!run(() => store.dispatch({ type: "add", text }))) return;
    setText("");
    setShowAll(false);
  }

  function reactivate(item: Item, state: ItemState) {
    run(() => store.dispatch({ type: "setState", itemId: item.id, state }), `${item.name}: ${stateLabel(state)}`);
    setText("");
  }

  return (
    <>
      <form class="quick-add" onSubmit={submit} role="search">
        <input
          name="quick-add"
          maxLength={MAX_TEXT}
          type="text"
          placeholder="Aggiungi o cerca un articolo"
          aria-label="Aggiungi o cerca un articolo"
          autocomplete="off"
          enterKeyHint="done"
          value={text}
          onInput={(e) => {
            setText(e.currentTarget.value);
            setShowAll(false);
          }}
        />
        <button type="submit">Aggiungi</button>
      </form>
      {error ? <p role="alert" class="error">{error}</p> : null}

      {shown.length > 0 ? (
        <ul class="matches" aria-label="Risultati">
          {shown.map((item) => (
            <li key={item.id}>
              <span class="name">
                {item.name}
                {item.brand ? <span class="muted"> {item.brand}</span> : null}
              </span>
              <span class="badge">{stateLabel(item.state)}</span>
              <span class="reactivate">
                {REACTIVATE.map(({ state, label }) => (
                  <button key={state} type="button" class="chip" disabled={item.state === state} onClick={() => reactivate(item, state)}>
                    {label}
                  </button>
                ))}
              </span>
            </li>
          ))}
          {!showAll && matches.length > QUICK_MATCHES ? (
            <li>
              <button type="button" class="link" onClick={() => setShowAll(true)}>
                Mostra tutti ({matches.length})
              </button>
            </li>
          ) : null}
        </ul>
      ) : null}
    </>
  );
}
