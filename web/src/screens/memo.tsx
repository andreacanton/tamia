/** @jsxImportSource preact */
import { memoView, type MemoView } from "@tamia/domain";
import { useMemo, useState } from "preact/hooks";
import { ChevronLeftIcon } from "../components/icons.tsx";
import { useListMotion } from "../components/list-motion.ts";
import { PushRow } from "../components/push-row.tsx";
import { FloatingUndoToast, ListSkeleton, RemindersSection, type ReminderListRow } from "../components/list-sections.tsx";
import { QuickAdd } from "../components/quick-add.tsx";
import { useRowSwipe } from "../components/row-swipe.ts";
import { useStore, type Store } from "../store/index.ts";
import { useHomeDrag, useListActions } from "../use-list-actions.ts";
import { useToday } from "../use-today.ts";
import { ItemSheet } from "./item-sheet.tsx";

/** Sticky header of the "Memo" screen, like the "Luoghi" one: back to Home, title and counts. */
export function MemoHeader({ store }: { store: Store }) {
  const { domain } = useStore(store);
  const today = useToday();
  const { due, upcoming } = useMemo(() => memoView(domain, today), [domain, today]);
  return (
    <header class="places-nav">
      <a href="#/" class="places-back" aria-label="Torna a Casa">
        <ChevronLeftIcon size={20} />
      </a>
      <div class="places-header-info">
        <h2 class="places-title">Promemoria</h2>
        <p class="places-subtitle">
          {due.length} da fare · {upcoming.length} in arrivo
        </p>
      </div>
    </header>
  );
}

export interface MemoListProps {
  view: MemoView;
  today: string;
  onCheck(row: ReminderListRow): void;
  onOpen(itemId: string): void;
  drag?: Pick<Parameters<typeof RemindersSection>[0], "dragRowProps" | "dragHandleProps">;
}

/** Presentational groups of the "Memo" screen: "Da fare", reordered by hand, and "In arrivo", by date. */
export function MemoList({ view, today, onCheck, onOpen, drag }: MemoListProps) {
  if (view.due.length + view.upcoming.length === 0) {
    return <p class="empty-card">Nessun promemoria. Scrivilo nella barra in basso, per esempio «Filtri ogni 3 mesi».</p>;
  }
  return (
    <>
      <RemindersSection
        title="Da fare"
        titleId="section-due"
        rows={view.due}
        today={today}
        emptyMessage="Niente da fare per ora."
        onCheck={onCheck}
        onOpen={onOpen}
        {...drag}
      />
      {view.upcoming.length > 0 ? (
        <RemindersSection title="In arrivo" titleId="section-upcoming" rows={view.upcoming} today={today} onCheck={onCheck} onOpen={onOpen} />
      ) : null}
    </>
  );
}

/** "Memo": every memo, due or not. The header is `MemoHeader`. */
export function Memo({ store }: { store: Store }) {
  const { domain, loading } = useStore(store);
  const today = useToday();
  const view = useMemo(() => memoView(domain, today), [domain, today]);

  const [sheetItemId, setSheetItemId] = useState<string | null>(null);
  const ids = (rows: { item: { id: string } }[]) => rows.map((r) => r.item.id).join();
  const motion = useListMotion([view.due, view.upcoming].map(ids).join("|"));
  const { error, toast, offer, undo, run, check, onSwipe } = useListActions(store, motion.markChecked);
  const drag = useHomeDrag(store, view.due, run);
  const swipe = useRowSwipe(onSwipe);

  const sheetItem = sheetItemId ? domain.items.get(sheetItemId) : undefined;

  return (
    <>
      <QuickAdd store={store} domain={domain} offer={offer} onOpen={setSheetItemId} memoScreen />
      {error ? (
        <p role="alert" class="error">
          {error}
        </p>
      ) : null}

      {loading ? (
        <ListSkeleton />
      ) : (
        <div class="sections-stack" ref={motion.stackRef} {...swipe}>
          <MemoList
            view={view}
            today={today}
            onCheck={(r) => check(r.item)}
            onOpen={setSheetItemId}
            drag={{ dragRowProps: drag.rowProps, dragHandleProps: drag.handleProps }}
          />
          <div class="row-ghosts" ref={motion.layerRef} aria-hidden="true" />
        </div>
      )}

      <PushRow />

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
