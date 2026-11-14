import { DomainError, recentlyChecked, storeView, type Item, type ItemState } from "@tamia/domain";
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { formatThreshold, formatUnitPrice } from "../format.ts";
import { useStore, type Store } from "../store/index.ts";
import { nextCheckIndex, openVisit, recordCheck, undoCheck } from "../visit.ts";
import { ItemSheet } from "./item-sheet.tsx";

const RECENT_LIMIT = 30;
const TOAST_MS = 5000;

const message = (err: unknown) => (err instanceof DomainError ? err.message : "Operazione non riuscita.");

/** Store mode: what to buy at one place, in the order of the route. */
export function StoreMode({ store, placeId }: { store: Store; placeId: string }) {
  const { domain, log } = useStore(store);
  const place = domain.places.get(placeId);
  const view = useMemo(() => storeView(domain, placeId), [domain, placeId]);
  const recent = useMemo(() => recentlyChecked(log, RECENT_LIMIT), [log]);

  const [error, setError] = useState<string | null>(null);
  // `checkedHere` is set when the toast belongs to a route-learning check, so undoing it takes the visit count back.
  const [toast, setToast] = useState<{ label: string; checkedHere: boolean } | null>(null);
  const [sheet, setSheet] = useState<{ itemId: string; pricePlaceId?: string } | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout>>();
  const openedFor = useRef<string | null>(null);
  if (openedFor.current !== placeId) {
    openedFor.current = placeId;
    openVisit(placeId);
  }
  useEffect(() => () => clearTimeout(toastTimer.current), []);

  function offerUndo(label: string, checkedHere = false) {
    clearTimeout(toastTimer.current);
    setToast({ label, checkedHere });
    toastTimer.current = setTimeout(() => setToast(null), TOAST_MS);
  }

  function run(action: () => unknown[], undoLabel?: string, checkedHere = false) {
    try {
      const events = action();
      setError(null);
      if (undoLabel && events.length > 0) offerUndo(undoLabel, checkedHere);
      return events;
    } catch (err) {
      setError(message(err));
      return [];
    }
  }

  const checkHere = (item: Item) => {
    const events = run(() => store.dispatch({ type: "checkAt", itemId: item.id, placeId, index: nextCheckIndex(placeId) }), `Spuntato: ${item.name}`, true);
    if (events.length > 0) recordCheck(placeId);
  };

  const checkPlain = (item: Item) => run(() => store.dispatch({ type: "check", itemId: item.id }), `Spuntato: ${item.name}`);

  const moveItem = (item: Item, direction: "up" | "down") => run(() => store.dispatch({ type: "move", placeId, itemId: item.id, direction }), `Spostato: ${item.name}`);

  function putBack(itemId: string, event: (typeof recent)[number]) {
    clearTimeout(toastTimer.current);
    setToast(null);
    if (event.field === "state") run(() => store.dispatch({ type: "setState", itemId, state: (event.prev as ItemState | undefined) ?? "needed" }));
    else run(() => store.dispatch({ type: "editItem", itemId, fields: { boughtAt: (event.prev as number | undefined) ?? null } }));
  }

  if (!place) return <p class="muted">Luogo non trovato.</p>;
  const sheetItem = sheet ? domain.items.get(sheet.itemId) : undefined;
  const missing = (item: Item) => (
    <button type="button" class="chip" aria-label={`Prezzo mancante ${item.name}`} onClick={() => setSheet({ itemId: item.id, pricePlaceId: placeId })}>
      Prezzo mancante
    </button>
  );

  return (
    <>
      {error ? <p role="alert" class="error">{error}</p> : null}

      <section aria-labelledby="store-needed">
        <h2 id="store-needed">
          Da comprare <span class="count">{view.needed.length}</span>
        </h2>
        {view.needed.length === 0 ? <p class="muted">Niente da comprare qui.</p> : null}
        <ul class="rows">
          {view.needed.map((row, i) => (
            <li key={row.item.id}>
              <input type="checkbox" checked={false} aria-label={`Spunta ${row.item.name}`} onChange={() => checkHere(row.item)} />
              <button type="button" class="name" onClick={() => setSheet({ itemId: row.item.id })}>
                {row.item.name}
              </button>
              {row.item.brand ? <span class="muted">{row.item.brand}</span> : null}
              {row.price ? <span class="place">{formatUnitPrice(row.price.cents, row.item.unit)}</span> : missing(row.item)}
              <span class="reorder">
                <button type="button" class="chip" aria-label={`Sposta su ${row.item.name}`} disabled={i === 0} onClick={() => moveItem(row.item, "up")}>
                  ↑
                </button>
                <button type="button" class="chip" aria-label={`Sposta giù ${row.item.name}`} disabled={i === view.needed.length - 1} onClick={() => moveItem(row.item, "down")}>
                  ↓
                </button>
              </span>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="store-watch">
        <h2 id="store-watch">
          Da tenere d'occhio <span class="count">{view.watchlist.length}</span>
        </h2>
        <ul class="rows">
          {view.watchlist.map((row) => (
            <li key={row.item.id} class={row.belowThreshold ? "below" : "dim"}>
              <input type="checkbox" checked={false} aria-label={`Spunta ${row.item.name}`} onChange={() => checkPlain(row.item)} />
              <button type="button" class="name" onClick={() => setSheet({ itemId: row.item.id })}>
                {row.item.name}
              </button>
              {row.item.threshold !== null ? <span class="badge">{formatThreshold(row.item.threshold, row.item.unit)}</span> : null}
              {row.price ? <span class="place">{formatUnitPrice(row.price.cents, row.item.unit)}</span> : missing(row.item)}
              {row.belowThreshold ? <span class="badge">sotto soglia</span> : null}
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="store-reminders">
        <h2 id="store-reminders">
          Promemoria <span class="count">{view.reminders.length}</span>
        </h2>
        <ul class="rows">
          {view.reminders.map(({ item }) => (
            <li key={item.id}>
              <input type="checkbox" checked={false} aria-label={`Spunta ${item.name}`} onChange={() => checkPlain(item)} />
              <button type="button" class="name" onClick={() => setSheet({ itemId: item.id })}>
                {item.name}
              </button>
            </li>
          ))}
        </ul>
      </section>

      {view.elsewhere.length > 0 ? (
        <details class="elsewhere">
          <summary>
            Per altri luoghi <span class="count">{view.elsewhere.length}</span>
          </summary>
          <ul class="rows">
            {view.elsewhere.map(({ item, place: other }) => (
              <li key={item.id}>
                <span class="name">{item.name}</span>
                {other ? <span class="place">{other.name}</span> : null}
              </li>
            ))}
          </ul>
        </details>
      ) : null}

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
        <ItemSheet
          key={`${sheetItem.id}:${sheet?.pricePlaceId ?? ""}`}
          store={store}
          item={sheetItem}
          pricePlaceId={sheet?.pricePlaceId}
          onClose={() => setSheet(null)}
          onStateChanged={(i) => offerUndo(`${i.name}: stato cambiato`)}
        />
      ) : null}

      {toast ? (
        <div class="toast" role="status">
          <span>{toast.label}</span>
          <button
            type="button"
            onClick={() => {
              if (store.undoLast().length > 0 && toast.checkedHere) undoCheck(placeId);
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
