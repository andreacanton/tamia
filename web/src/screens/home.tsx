/** @jsxImportSource preact */
import { homeView } from "@tamia/domain";
import { useMemo, useState } from "preact/hooks";
import {
  FloatingUndoToast,
  ListSkeleton,
  NeededSection,
  RemindersSection,
  UpcomingMemos,
} from "../components/list-sections.tsx";
import { useListMotion } from "../components/list-motion.ts";
import { QuickAdd } from "../components/quick-add.tsx";
import { useRowSwipe } from "../components/row-swipe.ts";
import { useStore, type Store } from "../store/index.ts";
import { useHomeDrag, useListActions } from "../use-list-actions.ts";
import { useToday } from "../use-today.ts";
import { ItemSheet } from "./item-sheet.tsx";

export function Home({ store }: { store: Store }) {
  const { domain, loading } = useStore(store);
  const today = useToday();
  const view = useMemo(() => homeView(domain, today), [domain, today]);

  const [sheetItemId, setSheetItemId] = useState<string | null>(null);
  const ids = (rows: { item: { id: string } }[]) => rows.map((r) => r.item.id).join();
  const motion = useListMotion([view.needed, view.watchlist, view.reminders, view.upcoming].map(ids).join("|"));
  const { error, toast, offer, undo, run, check, onSwipe } = useListActions(store, motion.markChecked);

  // One drag per kind of row.
  const neededDrag = useHomeDrag(store, view.needed, run);
  const watchlistDrag = useHomeDrag(store, view.watchlist, run);
  const reminderDrag = useHomeDrag(store, view.reminders, run);
  const swipe = useRowSwipe(onSwipe);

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
          {/* With no memo at all, it would only push the shopping list down. */}
          {view.reminders.length + view.upcoming.length > 0 ? (
            <RemindersSection
              title="Da ricordare"
              rows={view.reminders}
              today={today}
              onCheck={(r) => check(r.item)}
              onOpen={setSheetItemId}
              dragRowProps={reminderDrag.rowProps}
              dragHandleProps={reminderDrag.handleProps}
              action={
                <a href="#/memo" class="section-link" aria-label="Tutti i memo">
                  Tutti
                </a>
              }
            >
              <UpcomingMemos rows={view.upcoming} today={today} />
            </RemindersSection>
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
