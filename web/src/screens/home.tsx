import { DomainError, type DomainEvent, homeView, recentlyChecked, type HomeRow, type ItemState } from "@tamia/domain";
import { useMemo, useState } from "preact/hooks";
import { formatThreshold, formatUnitPrice } from "../format.ts";
import { useUndoToast } from "../use-undo-toast.ts";
import { useStore, type Store } from "../store/index.ts";
import { useRowDrag } from "../components/row-drag.ts";
import { QuickAdd } from "../components/quick-add.tsx";
import { ItemSheet } from "./item-sheet.tsx";

const RECENT_LIMIT = 30;

const message = (err: unknown) => (err instanceof DomainError ? err.message : "Operazione non riuscita.");

export function Home({ store }: { store: Store }) {
  const { domain, log } = useStore(store);
  const view = useMemo(() => homeView(domain), [domain]);
  const recent = useMemo(() => recentlyChecked(log, RECENT_LIMIT), [log]);

  const [error, setError] = useState<string | null>(null);
  const [sheetItemId, setSheetItemId] = useState<string | null>(null);
  const { toast, offer, undo } = useUndoToast(store);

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

  function putBack(itemId: string, event: (typeof recent)[number]) {
    if (event.field === "state") run(() => store.dispatch({ type: "setState", itemId, state: (event.prev as ItemState | undefined) ?? "needed" }));
    else run(() => store.dispatch({ type: "editItem", itemId, fields: { boughtAt: (event.prev as number | undefined) ?? null } }));
  }

  const sheetItem = sheetItemId ? domain.items.get(sheetItemId) : undefined;

  return (
    <>
      <QuickAdd store={store} domain={domain} offer={offer} />
      {error ? <p role="alert" class="error">{error}</p> : null}

      <Section title="Da comprare" rows={view.needed} empty="Niente da comprare." store={store} onCheck={(r) => run(() => store.dispatch({ type: "check", itemId: r.item.id }), `Spuntato: ${r.item.name}`)} onOpen={setSheetItemId} />
      <Section title="Da tenere d'occhio" rows={view.watchlist} store={store} onCheck={(r) => run(() => store.dispatch({ type: "check", itemId: r.item.id }), `Spuntato: ${r.item.name}`)} onOpen={setSheetItemId} />
      <Section title="Promemoria" rows={view.reminders} store={store} onMove={(r, to) => run(() => store.dispatch({ type: "moveReminder", itemId: r.item.id, to }), `Spostato: ${r.item.name}`)} onCheck={(r) => run(() => store.dispatch({ type: "check", itemId: r.item.id }), `Spuntato: ${r.item.name}`)} onOpen={setSheetItemId} />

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
        <ItemSheet key={sheetItem.id} store={store} item={sheetItem} onClose={() => setSheetItemId(null)} onStateChanged={(i, events) => offer(`${i.name}: stato cambiato`, events)} />
      ) : null}

      {toast ? (
        <div class="toast" role="status">
          <span>{toast.label}</span>
          <button
            type="button"
            onClick={undo}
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
  /** When set, rows get a drag handle and a drop calls this with the row and its new index. */
  onMove?(row: HomeRow, to: number): void;
}

function Section({ title, rows, empty, onCheck, onOpen, onMove }: SectionProps) {
  const drag = useRowDrag(rows.map((r) => r.item.id), (from, to) => {
    const row = rows[from];
    if (row) onMove?.(row, to);
  });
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
          {rows.map((row, i) => (
            <li key={row.item.id} {...(onMove ? drag.rowProps(i) : {})}>
              <input type="checkbox" checked={false} aria-label={`Spunta ${row.item.name}`} onChange={() => onCheck(row)} />
              <button type="button" class="name" onClick={() => onOpen(row.item.id)}>
                {row.item.name}
              </button>
              {row.item.brand ? <span class="muted">{row.item.brand}</span> : null}
              {row.item.state === "watchlist" && row.item.threshold !== null ? <span class="badge">{formatThreshold(row.item.threshold, row.item.unit)}</span> : null}
              {row.place ? <span class="place">{row.place.name}{row.price ? ` · ${formatUnitPrice(row.price.cents, row.item.unit)}` : ""}</span> : null}
              {onMove ? (
                <button type="button" aria-label={`Trascina ${row.item.name}`} {...drag.handleProps(i)}>
                  ⠿
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
