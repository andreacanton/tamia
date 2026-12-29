/** @jsxImportSource preact */
import { DomainError, search, type DomainState, type Item } from "@tamia/domain";
import { useMemo, useState } from "preact/hooks";
import type { Store } from "../store/index.ts";
import { CloseIcon } from "./icons.tsx";

const MATCHES = 5;

/** The item with this name, or a new one put straight in the catalog: it is at home, not to buy. */
export function itemForPantry(store: Store, name: string): string {
  const typed = name.trim();
  const same = [...store.getState().domain.items.values()].find((i) => i.state !== "reminder" && i.name.toLowerCase() === typed.toLowerCase());
  if (same) return same.id;
  const events = store.dispatch({ type: "add", text: typed, as: "needed" });
  const itemId = events[0]!.entityId;
  store.dispatch({ type: "setState", itemId, state: "catalog" });
  return itemId;
}

/**
 * "Aggiungi" on the pantry screen: type the name of something at home, pick it (or make it), and its sheet opens on the
 * "Dispensa" tab to choose what to follow.
 */
export function PantryAdd({ store, domain, onPick, onClose }: { store: Store; domain: DomainState; onPick(itemId: string): void; onClose(): void }) {
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const typed = text.trim();
  const matches = useMemo<Item[]>(() => (typed === "" ? [] : search(domain, typed).filter((i) => i.state !== "reminder").slice(0, MATCHES)), [domain, typed]);
  const exact = matches.some((i) => i.name.toLowerCase() === typed.toLowerCase());

  function pick(name: string) {
    try {
      onPick(itemForPantry(store, name));
    } catch (err) {
      setError(err instanceof DomainError ? err.message : "Operazione non riuscita.");
    }
  }

  return (
    <form
      class="pantry-add-panel"
      role="search"
      onSubmit={(e) => {
        e.preventDefault();
        if (typed !== "") pick(typed);
      }}
    >
      <div class="pantry-add-field">
        <input
          class="pantry-add-input"
          type="text"
          autoFocus
          autocomplete="off"
          enterKeyHint="done"
          placeholder="Cosa hai in casa? es. «Yogurt»"
          aria-label="Aggiungi alla dispensa"
          value={text}
          onInput={(e) => {
            setText(e.currentTarget.value);
            setError(null);
          }}
        />
        <button type="button" class="pantry-add-close" aria-label="Chiudi" onClick={onClose}>
          <CloseIcon size={16} />
        </button>
      </div>
      {error ? (
        <p role="alert" class="error">
          {error}
        </p>
      ) : null}
      {typed !== "" ? (
        <ul class="pantry-add-matches" aria-label="Risultati">
          {matches.map((item) => (
            <li key={item.id}>
              <button type="button" class="pantry-add-match" onClick={() => pick(item.name)}>
                {item.name}
              </button>
            </li>
          ))}
          {exact ? null : (
            <li>
              <button type="button" class="pantry-add-match pantry-add-match--new" onClick={() => pick(typed)}>
                Nuovo · {typed}
              </button>
            </li>
          )}
        </ul>
      ) : null}
    </form>
  );
}
