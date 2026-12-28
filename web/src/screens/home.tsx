/** @jsxImportSource preact */
import { DomainError, type DomainEvent, type HomeRow, homeView, type Item } from "@tamia/domain";
import { useMemo, useState } from "preact/hooks";
import {
  FloatingUndoToast,
  ListSkeleton,
  NeededSection,
  RemindersSection,
} from "../components/list-sections.tsx";
import { useListMotion } from "../components/list-motion.ts";
import { QuickAdd } from "../components/quick-add.tsx";
import { useRowDrag } from "../components/row-drag.ts";
import { useRowSwipe } from "../components/row-swipe.ts";
import { localDay } from "../format.ts";
import { useStore, type Store } from "../store/index.ts";
import { useUndoToast } from "../use-undo-toast.ts";
import { ItemSheet } from "./item-sheet.tsx";

const message = (err: unknown) => (err instanceof DomainError ? err.message : "Operazione non riuscita.");

export function Home({ store }: { store: Store }) {
  const { domain, loading } = useStore(store);
  const today = localDay();
  const view = useMemo(() => homeView(domain, today), [domain, today]);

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

  // One drag per kind of row, all writing the household Home order (`moveHome`).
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

  const ids = (rows: { item: { id: string } }[]) => rows.map((r) => r.item.id).join();
  const motion = useListMotion([view.needed, view.watchlist, view.reminders].map(ids).join("|"));

  function check(item: Item) {
    motion.markChecked(item.id);
    run(() => store.dispatch({ type: "check", itemId: item.id }), `Spuntato: ${item.name}`);
  }
  const swipe = useRowSwipe((itemId, action) => {
    const item = domain.items.get(itemId);
    if (!item) return;
    if (action === "check") check(item);
    else run(() => store.dispatch({ type: "setState", itemId, state: "catalog" }), `Archiviato: ${item.name}`);
  });

  const sheetItem = sheetItemId ? domain.items.get(sheetItemId) : undefined;

  return (
    <>
      <QuickAdd store={store} domain={domain} offer={offer} onOpen={setSheetItemId} />
      {error ? (
        <p role="alert" class="error">
          {error}
        </p>
      ) : null}

      {loading ? (
        <ListSkeleton />
      ) : (
        <div class="sections-stack" ref={motion.stackRef} {...swipe}>
          {/* Empty, it would only push the shopping list down. */}
          {view.reminders.length > 0 ? (
            <RemindersSection
              title="Da ricordare"
              rows={view.reminders}
              onCheck={(r) => check(r.item)}
              onOpen={setSheetItemId}
              dragRowProps={reminderDrag.rowProps}
              dragHandleProps={reminderDrag.handleProps}
            />
          ) : null}

          <NeededSection
            rows={view.needed}
            emptyMessage="Tutto preso! Usa la barra in basso per aggiungere articoli."
            onCheck={(r) => check(r.item)}
            onOpen={setSheetItemId}
            dragRowProps={neededDrag.rowProps}
            dragHandleProps={neededDrag.handleProps}
            watchlist={{
              rows: view.watchlist,
              onCheck: (r) => check(r.item),
              dragRowProps: watchlistDrag.rowProps,
              dragHandleProps: watchlistDrag.handleProps,
            }}
          />
          <div class="row-ghosts" ref={motion.layerRef} aria-hidden="true" />
        </div>
      )}

      {sheetItem ? (
        <ItemSheet
          key={sheetItem.id}
          store={store}
          item={sheetItem}
          onClose={() => setSheetItemId(null)}
          onSaved={(name, events) => offer(`Modificato: ${name}`, events)}
          onDeleted={(name, events) => offer(`Eliminato: ${name}`, events)}
        />
      ) : null}

      <FloatingUndoToast toast={toast} onUndo={undo} />
    </>
  );
}
