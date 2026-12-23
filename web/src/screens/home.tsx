/** @jsxImportSource preact */
import { DomainError, type DomainEvent, type HomeRow, homeView } from "@tamia/domain";
import { useMemo, useState } from "preact/hooks";
import {
  FloatingUndoToast,
  NeededSection,
  RemindersSection,
  WatchlistSection,
} from "../components/list-sections.tsx";
import { QuickAdd } from "../components/quick-add.tsx";
import { useRowDrag } from "../components/row-drag.ts";
import { useStore, type Store } from "../store/index.ts";
import { useUndoToast } from "../use-undo-toast.ts";
import { ItemSheet } from "./item-sheet.tsx";

const message = (err: unknown) => (err instanceof DomainError ? err.message : "Operazione non riuscita.");

export function Home({ store }: { store: Store }) {
  const { domain } = useStore(store);
  const view = useMemo(() => homeView(domain), [domain]);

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

  // One drag per section, all writing the household Home order (`moveHome`).
  const useSectionDrag = (rows: HomeRow[]) =>
    useRowDrag(
      rows.map((r) => r.item.id),
      (from, to) => {
        const row = rows[from];
        if (row) run(() => store.dispatch({ type: "moveHome", itemId: row.item.id, to }), `Spostato: ${row.item.name}`);
      },
    );
  const neededDrag = useSectionDrag(view.needed);
  const watchlistDrag = useSectionDrag(view.watchlist);
  const reminderDrag = useSectionDrag(view.reminders);

  const sheetItem = sheetItemId ? domain.items.get(sheetItemId) : undefined;

  return (
    <>
      <QuickAdd store={store} domain={domain} offer={offer} onOpen={setSheetItemId} />
      {error ? (
        <p role="alert" class="error">
          {error}
        </p>
      ) : null}

      <div class="sections-stack">
        <NeededSection
          rows={view.needed}
          emptyMessage="Tutto preso! Usa la barra in basso per aggiungere articoli."
          onCheck={(r) => run(() => store.dispatch({ type: "check", itemId: r.item.id }), `Spuntato: ${r.item.name}`)}
          onOpen={setSheetItemId}
          onQuantityChange={(item, quantity) =>
            run(() => store.dispatch({ type: "editItem", itemId: item.id, fields: { quantity } }))
          }
          dragRowProps={neededDrag.rowProps}
          dragHandleProps={neededDrag.handleProps}
        />

        <WatchlistSection
          rows={view.watchlist}
          onCheck={(r) => run(() => store.dispatch({ type: "check", itemId: r.item.id }), `Spuntato: ${r.item.name}`)}
          onOpen={setSheetItemId}
          dragRowProps={watchlistDrag.rowProps}
          dragHandleProps={watchlistDrag.handleProps}
        />

        <RemindersSection
          rows={view.reminders}
          onCheck={(r) => run(() => store.dispatch({ type: "check", itemId: r.item.id }), `Spuntato: ${r.item.name}`)}
          onOpen={setSheetItemId}
          dragRowProps={reminderDrag.rowProps}
          dragHandleProps={reminderDrag.handleProps}
        />
      </div>

      {sheetItem ? (
        <ItemSheet
          key={sheetItem.id}
          store={store}
          item={sheetItem}
          onClose={() => setSheetItemId(null)}
          onStateChanged={(i, events) => offer(`${i.name}: stato cambiato`, events)}
        />
      ) : null}

      <FloatingUndoToast toast={toast} onUndo={undo} />
    </>
  );
}
