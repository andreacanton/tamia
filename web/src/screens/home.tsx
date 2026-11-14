import { DomainError, homeView, parseEntry, recentlyChecked, search, type HomeRow, type Item, type ItemState } from "@tamia/domain";
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { formatThreshold, formatUnitPrice } from "../format.ts";
import { stateLabel } from "../labels.ts";
import { useStore, type Store } from "../store/index.ts";
import { ItemSheet } from "./item-sheet.tsx";

const QUICK_MATCHES = 5;
const RECENT_LIMIT = 30;
const TOAST_MS = 5000;

const message = (err: unknown) => (err instanceof DomainError ? err.message : "Operazione non riuscita.");

const REACTIVATE: { state: ItemState; label: string }[] = [
  { state: "needed", label: "Da comprare" },
  { state: "watchlist", label: "Tieni d'occhio" },
  { state: "reminder", label: "Promemoria" },
];

export function Home({ store }: { store: Store }) {
  const { domain, log } = useStore(store);
  const view = useMemo(() => homeView(domain), [domain]);
  const recent = useMemo(() => recentlyChecked(log, RECENT_LIMIT), [log]);

  const [text, setText] = useState("");
  const [showAll, setShowAll] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [sheetItemId, setSheetItemId] = useState<string | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout>>();
  useEffect(() => () => clearTimeout(toastTimer.current), []);

  const matches = useMemo(() => search(domain, parseEntry(text).name), [domain, text]);
  const shown = showAll ? matches : matches.slice(0, QUICK_MATCHES);

  function offerUndo(label: string) {
    clearTimeout(toastTimer.current);
    setToast(label);
    toastTimer.current = setTimeout(() => setToast(null), TOAST_MS);
  }

  function run(action: () => void, undoLabel?: string) {
    try {
      action();
      setError(null);
      if (undoLabel) offerUndo(undoLabel);
    } catch (err) {
      setError(message(err));
    }
  }

  function submit(e: Event) {
    e.preventDefault();
    if (text.trim() === "") return;
    run(() => store.dispatch({ type: "add", text }));
    setText("");
    setShowAll(false);
  }

  function reactivate(item: Item, state: ItemState) {
    run(() => store.dispatch({ type: "setState", itemId: item.id, state }), `${item.name}: ${stateLabel(state)}`);
    setText("");
  }

  function putBack(itemId: string, event: (typeof recent)[number]) {
    if (event.field === "state") run(() => store.dispatch({ type: "setState", itemId, state: (event.prev as ItemState | undefined) ?? "needed" }));
    else run(() => store.dispatch({ type: "editItem", itemId, fields: { boughtAt: (event.prev as number | undefined) ?? null } }));
  }

  const sheetItem = sheetItemId ? domain.items.get(sheetItemId) : undefined;

  return (
    <>
      <form class="quick-add" onSubmit={submit} role="search">
        <input
          name="quick-add"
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

      <Section title="Da comprare" rows={view.needed} empty="Niente da comprare." store={store} onCheck={(r) => run(() => store.dispatch({ type: "check", itemId: r.item.id }), `Spuntato: ${r.item.name}`)} onOpen={setSheetItemId} />
      <Section title="Da tenere d'occhio" rows={view.watchlist} store={store} onCheck={(r) => run(() => store.dispatch({ type: "check", itemId: r.item.id }), `Spuntato: ${r.item.name}`)} onOpen={setSheetItemId} />
      <Section title="Promemoria" rows={view.reminders} store={store} onCheck={(r) => run(() => store.dispatch({ type: "check", itemId: r.item.id }), `Spuntato: ${r.item.name}`)} onOpen={setSheetItemId} />

      <section aria-labelledby="recent-title">
        <h2 id="recent-title">Spuntati di recente</h2>
        {recent.length === 0 ? (
          <p class="muted">Nessun articolo spuntato di recente.</p>
        ) : (
          <ul class="rows">
            {recent.map((event) => {
              const item = domain.items.get(event.entityId);
              if (!item) return null;
              return (
                <li key={event.id}>
                  <span class="name">{item.name}</span>
                  <button type="button" class="chip" aria-label={`Rimetti ${item.name} com'era`} onClick={() => putBack(item.id, event)}>
                    Rimetti
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {sheetItem ? (
        <ItemSheet key={sheetItem.id} store={store} item={sheetItem} onClose={() => setSheetItemId(null)} onStateChanged={(i) => offerUndo(`${i.name}: stato cambiato`)} />
      ) : null}

      {toast ? (
        <div class="toast" role="status">
          <span>{toast}</span>
          <button
            type="button"
            onClick={() => {
              store.undoLast();
              clearTimeout(toastTimer.current);
              setToast(null);
            }}
          >
            Annulla
          </button>
        </div>
      ) : null}
    </>
  );
}

interface SectionProps {
  title: string;
  rows: HomeRow[];
  empty?: string;
  store: Store;
  onCheck(row: HomeRow): void;
  onOpen(itemId: string): void;
}

function Section({ title, rows, empty, onCheck, onOpen }: SectionProps) {
  const id = `section-${title.replace(/\W+/g, "-").toLowerCase()}`;
  return (
    <section aria-labelledby={id}>
      <h2 id={id}>
        {title} <span class="count">{rows.length}</span>
      </h2>
      {rows.length === 0 ? (
        empty ? <p class="muted">{empty}</p> : null
      ) : (
        <ul class="rows">
          {rows.map((row) => (
            <li key={row.item.id}>
              <input type="checkbox" checked={false} aria-label={`Spunta ${row.item.name}`} onChange={() => onCheck(row)} />
              <button type="button" class="name" onClick={() => onOpen(row.item.id)}>
                {row.item.name}
              </button>
              {row.item.brand ? <span class="muted">{row.item.brand}</span> : null}
              {row.item.state === "watchlist" && row.item.threshold !== null ? <span class="badge">{formatThreshold(row.item.threshold, row.item.unit)}</span> : null}
              {row.place ? <span class="place">{row.place.name}{row.price ? ` · ${formatUnitPrice(row.price.cents, row.item.unit)}` : ""}</span> : null}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
