/** @jsxImportSource preact */
import { DomainError, type DomainEvent, type DomainState, parseEntry, priceKey, search, type Item } from "@tamia/domain";
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { formatUnitPrice } from "../format.ts";
import { stateLabel } from "../labels.ts";
import { MAX_TEXT, centsError, textError } from "../limits.ts";
import type { Store } from "../store/index.ts";
import { CloseIcon, PlusIcon, SearchIcon } from "./icons.tsx";

const QUICK_MATCHES = 5;

const message = (err: unknown) => (err instanceof DomainError ? err.message : "Operazione non riuscita.");

export interface QuickAddMatch {
  item: Item;
  bestPrice: { placeName: string; cents: number } | null;
}

/** Finds the lowest recorded unit price for an item across all places. */
export function bestPriceForItem(domain: DomainState, itemId: string): { placeName: string; cents: number } | null {
  let best: { placeName: string; cents: number } | null = null;
  for (const place of domain.places.values()) {
    const price = domain.prices.get(priceKey(itemId, place.id));
    if (price && (!best || price.cents < best.cents)) {
      best = { placeName: place.name, cents: price.cents };
    }
  }
  return best;
}

/** Searches items matching the query name, prioritizing archived catalog entries. */
export function quickAddMatches(domain: DomainState, text: string): QuickAddMatch[] {
  const name = parseEntry(text).name;
  if (name.trim() === "") return [];
  const raw = search(domain, name);
  const ordered = [...raw].sort((a, b) => (a.state === "catalog" ? 0 : 1) - (b.state === "catalog" ? 0 : 1));
  return ordered.map((item) => ({
    item,
    bestPrice: bestPriceForItem(domain, item.id),
  }));
}

/** Validates and dispatches a quick-add entry (including optional "max X" threshold). */
export function submitQuickAdd(store: Store, text: string): string | null {
  if (text.trim() === "") return null;
  const problem = textError("Il testo", text) ?? centsError("Il prezzo massimo", parseEntry(text).threshold?.cents);
  if (problem) return problem;
  try {
    store.dispatch({ type: "add", text });
    return null;
  } catch (err) {
    return message(err);
  }
}

/** Reactivates a catalog item into "needed" (with optional parsed quantity) and offers an undo toast. */
export function reactivateQuickAddItem(
  store: Store,
  item: Item,
  offer: (label: string, events: DomainEvent[]) => void,
  text?: string,
): string | null {
  const quantity = text ? parseEntry(text).quantity : null;
  if (quantity !== null) {
    const problem = textError("La quantità", quantity);
    if (problem) return problem;
  }
  try {
    const events =
      quantity !== null
        ? store.dispatch({ type: "editItem", itemId: item.id, fields: { state: "needed", quantity } })
        : store.dispatch({ type: "setState", itemId: item.id, state: "needed" });
    offer(`${item.name}: ${stateLabel("needed")}`, events);
    return null;
  } catch (err) {
    return message(err);
  }
}

interface QuickAddPopoverProps {
  text: string;
  matches: QuickAddMatch[];
  showAll: boolean;
  onShowAll(): void;
  onSelect(item: Item): void;
  onCreate(): void;
}

/** Floating autocomplete popover shown above the sticky bottom quick-add bar. */
export function QuickAddPopover({ text, matches, showAll, onShowAll, onSelect, onCreate }: QuickAddPopoverProps) {
  const trimmed = text.trim();
  if (trimmed === "") return null;
  const shown = showAll ? matches : matches.slice(0, QUICK_MATCHES);

  return (
    <div class="autocomplete-popover thin-scroll" role="region" aria-label="Suggerimenti">
      {shown.length > 0 ? (
        <>
          <div class="popover-section-label">Nel catalogo</div>
          <ul class="popover-list" aria-label="Risultati">
            {shown.map(({ item, bestPrice }) => {
              const isCatalog = item.state === "catalog";
              return (
                <li key={item.id}>
                  <button type="button" class="popover-item" onClick={() => onSelect(item)}>
                    <div class="popover-item-info">
                      <p class="popover-item-name">
                        {item.name}
                        {item.brand ? <span class="popover-item-brand"> {item.brand}</span> : null}
                      </p>
                      <p class="popover-item-meta">
                        {bestPrice
                          ? `${bestPrice.placeName} · ${formatUnitPrice(bestPrice.cents, item.unit)}`
                          : "Nessun prezzo salvato"}
                      </p>
                    </div>
                    <span class={isCatalog ? "popover-badge popover-badge--reactivate" : "popover-badge popover-badge--in-list"}>
                      {isCatalog ? "Riattiva" : "Già in lista"}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
          {!showAll && matches.length > QUICK_MATCHES ? (
            <button type="button" class="popover-more" onClick={onShowAll}>
              Mostra tutti ({matches.length})
            </button>
          ) : null}
        </>
      ) : null}

      <button type="button" class="popover-create" onClick={onCreate}>
        <span class="popover-create-icon">
          <PlusIcon size={14} />
        </span>
        <span class="popover-create-label">Crea &quot;{trimmed}&quot;</span>
      </button>
    </div>
  );
}

interface QuickAddProps {
  store: Store;
  domain: DomainState;
  offer(label: string, events: DomainEvent[]): void;
  onOpen?(itemId: string): void;
}

export function QuickAdd({ store, domain, offer, onOpen }: QuickAddProps) {
  const [text, setText] = useState("");
  const [showAll, setShowAll] = useState(false);
  const [popoverOpen, setPopoverOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const wrapperRef = useRef<HTMLDivElement | null>(null);

  const matches = useMemo(() => quickAddMatches(domain, text), [domain, text]);

  useEffect(() => {
    if (typeof document === "undefined") return;
    const onPointerDown = (e: Event) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) {
        setPopoverOpen(false);
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, []);

  function clear() {
    setText("");
    setShowAll(false);
    setPopoverOpen(false);
    setError(null);
  }

  function submitText(value: string) {
    if (value.trim() === "") return;
    const err = submitQuickAdd(store, value);
    if (err) {
      setError(err);
      return;
    }
    clear();
  }

  function submit(e: Event) {
    e.preventDefault();
    submitText(text);
  }

  function selectMatch(item: Item) {
    if (item.state === "catalog") {
      const err = reactivateQuickAddItem(store, item, offer, text);
      if (err) {
        setError(err);
        return;
      }
    } else {
      onOpen?.(item.id);
    }
    clear();
  }

  return (
    <div class="quick-add-wrapper" ref={wrapperRef}>
      {popoverOpen ? (
        <QuickAddPopover
          text={text}
          matches={matches}
          showAll={showAll}
          onShowAll={() => setShowAll(true)}
          onSelect={selectMatch}
          onCreate={() => submitText(text)}
        />
      ) : null}

      {error ? <p role="alert" class="quick-add-error error">{error}</p> : null}

      <form class="quick-add" onSubmit={submit} role="search">
        <div class="quick-add-field">
          <span class="quick-add-search-icon">
            <SearchIcon size={16} />
          </span>
          <input
            name="quick-add"
            class="quick-add-input"
            maxLength={MAX_TEXT}
            type="text"
            placeholder="Aggiungi o cerca nel catalogo..."
            aria-label="Aggiungi o cerca un articolo"
            autocomplete="off"
            enterKeyHint="done"
            value={text}
            onInput={(e) => {
              const value = e.currentTarget.value;
              setText(value);
              setShowAll(false);
              setError(null);
              setPopoverOpen(value.trim() !== "");
            }}
            onFocus={() => {
              if (text.trim() !== "") setPopoverOpen(true);
            }}
            onKeyDown={(e) => {
              if (e.key === "Escape") setPopoverOpen(false);
            }}
          />
          {text.length > 0 ? (
            <button type="button" class="quick-add-clear" aria-label="Pulisci" onClick={clear}>
              <CloseIcon size={14} />
            </button>
          ) : null}
        </div>
        <button type="submit" class="quick-add-submit" aria-label="Aggiungi">
          <PlusIcon size={20} />
        </button>
      </form>
    </div>
  );
}
