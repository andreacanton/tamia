/** @jsxImportSource preact */
import { DomainError, type DomainEvent, storeView, type Item } from "@tamia/domain";
import { useMemo, useRef, useState } from "preact/hooks";
import {
  ElsewhereSection,
  FloatingUndoToast,
  NeededSection,
  RemindersSection,
  WatchlistSection,
} from "../components/list-sections.tsx";
import { QuickAdd } from "../components/quick-add.tsx";
import { QuickPriceSheet } from "../components/quick-price-sheet.tsx";
import { useRowDrag } from "../components/row-drag.ts";
import { useStore, type Store } from "../store/index.ts";
import { useUndoToast } from "../use-undo-toast.ts";
import { nextCheckIndex, openVisit, recordCheck, undoCheck } from "../visit.ts";
import { ItemSheet } from "./item-sheet.tsx";

const message = (err: unknown) => (err instanceof DomainError ? err.message : "Operazione non riuscita.");

/** Offers an undo toast for a saved price only when at least one event has a previous value to revert to. */
export function offerSavedPrice(
  offer: (label: string, events: readonly DomainEvent[]) => void,
  item: Pick<Item, "name">,
  events: readonly DomainEvent[],
): void {
  if (events.some((e) => e.prev !== undefined)) {
    offer(`${item.name}: prezzo salvato`, events);
  }
}

/** Store mode: what to buy at one place, in the order of the route. */
export function StoreMode({ store, placeId }: { store: Store; placeId: string }) {
  const { domain } = useStore(store);
  const place = domain.places.get(placeId);
  const view = useMemo(() => storeView(domain, placeId), [domain, placeId]);
  const sortedWatchlist = useMemo(
    () => [...view.watchlist].sort((a, b) => Number(b.belowThreshold) - Number(a.belowThreshold)),
    [view.watchlist],
  );

  const [error, setError] = useState<string | null>(null);
  const { toast, offer, undo } = useUndoToast(store);
  const [sheet, setSheet] = useState<{ kind: "detail" | "price"; itemId: string } | null>(null);
  const openedFor = useRef<string | null>(null);
  if (openedFor.current !== placeId) {
    openedFor.current = placeId;
    openVisit(placeId);
  }

  function run(action: () => DomainEvent[], undoLabel?: string, onUndo?: () => void) {
    try {
      const events = action();
      setError(null);
      if (undoLabel) offer(undoLabel, events, onUndo);
      return events;
    } catch (err) {
      setError(message(err));
      return [];
    }
  }

  const checkHere = (item: Item) => {
    const events = run(
      () => store.dispatch({ type: "checkAt", itemId: item.id, placeId, index: nextCheckIndex(placeId) }),
      `Spuntato: ${item.name}`,
      () => undoCheck(placeId),
    );
    if (events.length > 0) recordCheck(placeId);
  };

  const checkPlain = (item: Item) => run(() => store.dispatch({ type: "check", itemId: item.id }), `Spuntato: ${item.name}`);

  const moveItem = (item: Item, to: number) =>
    run(() => store.dispatch({ type: "move", placeId, itemId: item.id, to }), `Spostato: ${item.name}`);

  const drag = useRowDrag(
    view.needed.map((r) => r.item.id),
    (from, to) => {
      const row = view.needed[from];
      if (row) moveItem(row.item, to);
    },
  );

  if (!place) return <p class="muted">Luogo non trovato.</p>;
  const sheetItem = sheet ? domain.items.get(sheet.itemId) : undefined;
  const openItem = (itemId: string) => setSheet({ kind: "detail", itemId });
  const openPrice = (item: Item) => setSheet({ kind: "price", itemId: item.id });
  const isStore = place.kind === "store";

  const neededEl = (
    <NeededSection
      rows={view.needed}
      emptyMessage="Niente da comprare qui."
      storeMode
      onCheck={(r) => checkHere(r.item)}
      onOpen={openItem}
      onPriceClick={openPrice}
      onQuantityChange={(item, quantity) =>
        run(() => store.dispatch({ type: "editItem", itemId: item.id, fields: { quantity } }))
      }
      dragRowProps={drag.rowProps}
      dragHandleProps={drag.handleProps}
    />
  );
  const watchlistEl = (
    <WatchlistSection
      rows={sortedWatchlist}
      storeMode
      onCheck={(r) => checkPlain(r.item)}
      onOpen={openItem}
      onPriceClick={openPrice}
    />
  );
  const remindersEl = (
    <RemindersSection
      rows={view.reminders}
      storeMode
      emptyMessage={!isStore ? "Nessun promemoria per questo luogo." : undefined}
      onCheck={(r) => checkPlain(r.item)}
      onOpen={openItem}
    />
  );

  return (
    <>
      <QuickAdd store={store} domain={domain} offer={offer} onOpen={openItem} />
      {error ? (
        <p role="alert" class="error">
          {error}
        </p>
      ) : null}

      <div class="sections-stack">
        {isStore ? (
          <>
            {neededEl}
            {watchlistEl}
            {remindersEl}
          </>
        ) : (
          <>
            {remindersEl}
            {view.needed.length > 0 ? neededEl : null}
            {sortedWatchlist.length > 0 ? watchlistEl : null}
          </>
        )}
        <ElsewhereSection rows={view.elsewhere} />
      </div>

      {sheetItem && sheet?.kind === "price" ? (
        <QuickPriceSheet
          key={`${sheetItem.id}:${place.id}`}
          store={store}
          item={sheetItem}
          place={place}
          onClose={() => setSheet(null)}
          onSaved={(i, events) => offerSavedPrice(offer, i, events)}
        />
      ) : null}

      {sheetItem && sheet?.kind === "detail" ? (
        <ItemSheet
          key={sheetItem.id}
          store={store}
          item={sheetItem}
          onClose={() => setSheet(null)}
          onStateChanged={(i, events) => offer(`${i.name}: stato cambiato`, events)}
        />
      ) : null}

      <FloatingUndoToast toast={toast} onUndo={undo} />
    </>
  );
}
