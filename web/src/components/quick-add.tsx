/** @jsxImportSource preact */
import {
  addInterval,
  bestPrice,
  DomainError,
  MAX_TEXT,
  parseEntry,
  parseMemoEntry,
  search,
  type BestPrice,
  type DomainEvent,
  type DomainState,
  type Item,
} from "@tamia/domain";
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { formatUnitPrice, localDay, onDay, repeatLabel } from "../format.ts";
import type { Store } from "../store/index.ts";
import { useToday } from "../use-today.ts";
import { CloseIcon, PlusIcon, SearchIcon } from "./icons.tsx";

const QUICK_MATCHES = 5;

const message = (err: unknown) => (err instanceof DomainError ? err.message : "Operazione non riuscita.");

export interface QuickAddMatch {
  item: Item;
  bestPrice: BestPrice | null;
}

/** What quick add makes of the text: an item to buy, or a memo. */
export type QuickAddTarget = "needed" | "reminder";

type Offer = (label: string, events: DomainEvent[]) => void;

/** The choice of Enter and "+": Memo on the Memo screen and for a text ending in a repetition. */
export function quickAddDefault(text: string, memoScreen = false): QuickAddTarget {
  return memoScreen || parseMemoEntry(text).repeat ? "reminder" : "needed";
}

/** The toast of a memo made by quick add. A repeating one is upcoming, so it says when it is first due. */
export function memoAddedLabel(item: Pick<Item, "name" | "dueOn">, today: string): string {
  return item.dueOn ? `Memo: ${item.name} · la prima volta ${onDay(item.dueOn, today)}` : `Memo: ${item.name}`;
}

/** Offers the undo of the memo that `events` made. */
function offerMemo(store: Store, events: DomainEvent[], offer: Offer) {
  const item = events[0] && store.getState().domain.items.get(events[0].entityId);
  if (item) offer(memoAddedLabel(item, localDay()), events);
}

/** Searches items matching the query name, prioritizing archived catalog entries. */
export function quickAddMatches(domain: DomainState, text: string, target = quickAddDefault(text)): QuickAddMatch[] {
  const name = (target === "reminder" ? parseMemoEntry(text) : parseEntry(text)).name;
  if (name.trim() === "") return [];
  const raw = search(domain, name);
  const ordered = [...raw].sort((a, b) => (a.state === "catalog" ? 0 : 1) - (b.state === "catalog" ? 0 : 1));
  return ordered.map((item) => ({
    item,
    bestPrice: bestPrice(domain, item.id),
  }));
}

/** Validates and dispatches a quick-add entry. A memo offers its undo, and so does an item to buy that was a memo: it lost its schedule. */
export function submitQuickAdd(store: Store, text: string, target: QuickAddTarget = "needed", offer?: Offer): string | null {
  if (text.trim() === "") return null;
  try {
    const events = store.dispatch({ type: "add", text, as: target });
    if (!offer) return null;
    if (target === "reminder") offerMemo(store, events, offer);
    else {
      const left = events.find((e) => e.entity === "item" && e.field === "state" && e.prev === "reminder");
      if (left) offer(`${store.getState().domain.items.get(left.entityId)!.name}: Da comprare`, events);
    }
    return null;
  } catch (err) {
    return message(err);
  }
}

/**
 * Takes a catalog item back and offers an undo toast: into "needed" with the parsed quantity, or among the memos
 * with the parsed repetition.
 */
export function reactivateQuickAddItem(
  store: Store,
  item: Item,
  offer: Offer,
  text = "",
  target: QuickAddTarget = "needed",
): string | null {
  try {
    if (target === "reminder") {
      const { repeat } = parseMemoEntry(text);
      const schedule = repeat && { repeat, dueOn: addInterval(localDay(), repeat.every, repeat.unit), noticeDays: 0 };
      offerMemo(store, store.dispatch({ type: "editItem", itemId: item.id, fields: { state: "reminder", ...schedule } }), offer);
      return null;
    }
    const quantity = parseEntry(text).quantity;
    const events =
      quantity !== null
        ? store.dispatch({ type: "editItem", itemId: item.id, fields: { state: "needed", quantity } })
        : store.dispatch({ type: "setState", itemId: item.id, state: "needed" });
    offer(`${item.name}: Da comprare`, events);
    return null;
  } catch (err) {
    return message(err);
  }
}

interface QuickAddPopoverProps {
  text: string;
  matches: QuickAddMatch[];
  showAll: boolean;
  /** The choice of Enter: listed first and highlighted, and where a catalog match goes. */
  target: QuickAddTarget;
  today: string;
  onShowAll(): void;
  onSelect(item: Item): void;
  onCreate(target: QuickAddTarget): void;
}

/** Floating autocomplete popover shown above the sticky bottom quick-add bar. */
export function QuickAddPopover({ text, matches, showAll, target, today, onShowAll, onSelect, onCreate }: QuickAddPopoverProps) {
  const trimmed = text.trim();
  if (trimmed === "") return null;
  const shown = showAll ? matches : matches.slice(0, QUICK_MATCHES);
  const { name, repeat } = parseMemoEntry(trimmed);
  const choices: { as: QuickAddTarget; label: string; detail: string | null }[] = [
    { as: "needed", label: `Da comprare · ${trimmed}`, detail: null },
    {
      as: "reminder",
      label: `Memo · ${name}`,
      detail: repeat && `${repeatLabel(repeat)}, la prima volta ${onDay(addInterval(today, repeat.every, repeat.unit), today)}`,
    },
  ];
  if (target === "reminder") choices.reverse();

  return (
    <div class="autocomplete-popover" role="region" aria-label="Suggerimenti">
      {shown.length > 0 ? (
        <div class="popover-matches thin-scroll">
          <div class="popover-section-label">Nel catalogo</div>
          <ul class="popover-list" aria-label="Risultati">
            {shown.map(({ item, bestPrice: best }) => {
              const isCatalog = item.state === "catalog";
              return (
                <li key={item.id}>
                  <button type="button" class="popover-item" onClick={() => onSelect(item)}>
                    <div class="popover-item-info">
                      <p class="popover-item-name">
                        {item.name}
                      </p>
                      <p class="popover-item-meta">
                        {best
                          ? `${best.place.name} · ${formatUnitPrice(best.price.cents, item.unit)}`
                          : "Nessun prezzo salvato"}
                      </p>
                    </div>
                    <span class={isCatalog ? "popover-badge popover-badge--reactivate" : "popover-badge popover-badge--in-list"}>
                      {isCatalog ? (target === "reminder" ? "Memo" : "Riattiva") : "Già in lista"}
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
        </div>
      ) : null}

      {/* Outside the scroll: both stay in reach, next to the field, however many matches there are. */}
      <div class="popover-choices">
        {choices.map(({ as, label, detail }) => (
          <button
            type="button"
            key={as}
            class={as === target ? "popover-create popover-create--default" : "popover-create"}
            onClick={() => onCreate(as)}
          >
            <span class="popover-create-icon">
              <PlusIcon size={14} />
            </span>
            <span class="popover-create-text">
              <span class="popover-create-label">{label}</span>
              {detail ? <span class="popover-create-detail">{detail}</span> : null}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}

interface QuickAddProps {
  store: Store;
  domain: DomainState;
  offer(label: string, events: DomainEvent[]): void;
  onOpen?(itemId: string): void;
  /** On the Memo screen, where what is typed is a memo by default. */
  memoScreen?: boolean;
  /** Out of sight while another bar takes its place; what was typed stays. */
  hidden?: boolean;
}

export function QuickAdd({ store, domain, offer, onOpen, memoScreen = false, hidden = false }: QuickAddProps) {
  const [text, setText] = useState("");
  const [showAll, setShowAll] = useState(false);
  const [popoverOpen, setPopoverOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const wrapperRef = useRef<HTMLDivElement | null>(null);

  const today = useToday();
  const target = quickAddDefault(text, memoScreen);
  const matches = useMemo(() => quickAddMatches(domain, text, target), [domain, text, target]);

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

  useEffect(() => {
    if (hidden) setPopoverOpen(false);
  }, [hidden]);

  function clear() {
    setText("");
    setShowAll(false);
    setPopoverOpen(false);
    setError(null);
  }

  function submitText(value: string, as: QuickAddTarget) {
    if (value.trim() === "") return;
    const err = submitQuickAdd(store, value, as, offer);
    if (err) {
      setError(err);
      return;
    }
    clear();
  }

  function submit(e: Event) {
    e.preventDefault();
    submitText(text, target);
  }

  function selectMatch(item: Item) {
    if (item.state === "catalog") {
      const err = reactivateQuickAddItem(store, item, offer, text, target);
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
    <div class="quick-add-wrapper" ref={wrapperRef} hidden={hidden}>
      {popoverOpen ? (
        <QuickAddPopover
          text={text}
          matches={matches}
          showAll={showAll}
          target={target}
          today={today}
          onShowAll={() => setShowAll(true)}
          onSelect={selectMatch}
          onCreate={(as) => submitText(text, as)}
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
            placeholder={memoScreen ? "Es. «Filtri ogni 3 mesi»" : "Aggiungi o cerca · es. «2 latte»"}
            aria-label={memoScreen ? "Aggiungi o cerca un memo" : "Aggiungi o cerca un articolo"}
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
