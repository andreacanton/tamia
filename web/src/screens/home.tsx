/** @jsxImportSource preact */
import { homeView, pantryView, putAwayView } from "@tamia/domain";
import { useMemo, useState } from "preact/hooks";
import {
  FloatingUndoToast,
  ListSkeleton,
  NeededSection,
  RemindersSection,
  UpcomingMemos,
} from "../components/list-sections.tsx";
import { useListMotion } from "../components/list-motion.ts";
import { allPantryRows, ChooseLotsSheet, ConsumeBar, HomePantrySection, homePantryRows } from "../components/pantry-list.tsx";
import { PutAwayBanner } from "../components/put-away-list.tsx";
import { QuickAdd } from "../components/quick-add.tsx";
import { useRowSwipe } from "../components/row-swipe.ts";
import { stepQuantity } from "../format.ts";
import { pantryActions } from "../pantry-actions.ts";
import { lotsOfItem, selectedPieces, usePantrySelection } from "../pantry-selection.ts";
import { useStore, type Store } from "../store/index.ts";
import { useHomeBoundaryDrag, useHomeDrag, useListActions } from "../use-list-actions.ts";
import { useToday } from "../use-today.ts";
import { ItemSheet } from "./item-sheet.tsx";

export function Home({ store }: { store: Store }) {
  const { domain, loading } = useStore(store);
  const today = useToday();
  const view = useMemo(() => homeView(domain, today), [domain, today]);
  const pantry = useMemo(() => pantryView(domain, today), [domain, today]);
  // Over every row, not the ones shown: what an item has later is eaten after what expires first.
  const { selection, setItemPieces, setLot, clear } = usePantrySelection(allPantryRows(pantry));
  const [choosingId, setChoosingId] = useState<string | null>(null);
  const pieces = selectedPieces(selection);

  // Not memoised: it depends on the time of day, and is cheap.
  const toPutAway = putAwayView(domain, Date.now()).length;

  const [sheetItemId, setSheetItemId] = useState<string | null>(null);
  const ids = (rows: { item: { id: string } }[]) => rows.map((r) => r.item.id).join();
  const motion = useListMotion(
    [toPutAway > 0, ...[view.needed, view.watchlist, view.reminders, view.upcoming].map(ids), homePantryRows(pantry).map((r) => r.key).join()].join("|"),
  );
  const { error, toast, offer, undo, run, check, onSwipe } = useListActions(store, motion.markChecked);

  // One drag per kind of row.
  // Da comprare and Da tenere d'occhio are one list divided by a dashed line: rows can cross it.
  const listDrag = useHomeBoundaryDrag(store, view.needed, view.watchlist, run);
  const reminderDrag = useHomeDrag(store, view.reminders, run);
  const swipe = useRowSwipe(onSwipe);
  const { consume, rebuy, step } = pantryActions(store, run, offer);

  /** No toast: the opposite button undoes it. */
  function stepNeeded(itemId: string, delta: 1 | -1) {
    // Read now, not at the last render: quick taps must all count.
    const item = store.getState().domain.items.get(itemId);
    const quantity = item && stepQuantity(item.quantity, delta);
    if (quantity === undefined) return;
    run(() => store.dispatch({ type: "editItem", itemId, fields: { quantity } }));
  }

  const sheetItem = sheetItemId ? domain.items.get(sheetItemId) : undefined;

  return (
    <>
      <QuickAdd store={store} domain={domain} offer={offer} onOpen={setSheetItemId} hidden={pieces > 0} />
      {error ? (
        <p role="alert" class="error">
          {error}
        </p>
      ) : null}

      {loading ? (
        <ListSkeleton />
      ) : (
        <div class="sections-stack" ref={motion.stackRef} {...swipe}>
          <PutAwayBanner count={toPutAway} />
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
                <a href="#/memo" class="section-link" aria-label="Tutti i promemoria">
                  Tutti
                </a>
              }
            >
              <UpcomingMemos rows={view.upcoming} today={today} />
            </RemindersSection>
          ) : null}

          <HomePantrySection
            view={pantry}
            today={today}
            selection={selection}
            onSelect={setItemPieces}
            onChoose={setChoosingId}
            onStock={step}
            onOpen={setSheetItemId}
            onRebuy={(id) => rebuy([id])}
          />

          <NeededSection
            rows={view.needed}
            emptyMessage="Tutto preso! Usa la barra in basso per aggiungere articoli."
            onOpen={setSheetItemId}
            onStep={stepNeeded}
            dragRowProps={listDrag.rowProps}
            dragHandleProps={listDrag.handleProps}
            watchlist={{
              rows: view.watchlist,
              lineProps: view.needed.length + view.watchlist.length > 1 ? listDrag.line : undefined,
              dragRowProps: (i) => listDrag.rowProps(listDrag.boundary + i),
              dragHandleProps: (i) => listDrag.handleProps(listDrag.boundary + i),
            }}
          />
          <div class="row-ghosts" ref={motion.layerRef} aria-hidden="true" />
        </div>
      )}

      <ConsumeBar pieces={pieces} onConsume={() => consume(selection, clear)} onClear={clear} />

      {choosingId ? (
        <ChooseLotsSheet
          name={domain.items.get(choosingId)?.name ?? ""}
          lots={lotsOfItem(allPantryRows(pantry), choosingId)}
          today={today}
          selection={selection}
          onSet={setLot}
          onClose={() => setChoosingId(null)}
        />
      ) : null}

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
