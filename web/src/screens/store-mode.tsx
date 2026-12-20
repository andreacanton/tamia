/** @jsxImportSource preact */
import { cartView, DomainError, type CartRow, type DomainEvent, storeView, type Item } from "@tamia/domain";
import { useMemo, useState } from "preact/hooks";
import { CartSection } from "../components/cart-section.tsx";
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
import { ItemSheet } from "./item-sheet.tsx";

const message = (err: unknown) => (err instanceof DomainError ? err.message : "Operazione non riuscita.");

/** Store mode: what to buy at one place, in the order of the route. */
export function StoreMode({ store, placeId }: { store: Store; placeId: string }) {
  const { domain, log } = useStore(store);
  const place = domain.places.get(placeId);
  const view = useMemo(() => storeView(domain, placeId), [domain, placeId]);
  // Read at render: the visit is over for good once its last check is 2 h old, and any change renders again.
  const cart = useMemo(() => cartView(domain, log, placeId, Date.now()), [domain, log, placeId]);

  const [error, setError] = useState<string | null>(null);
  const { toast, offer, undo } = useUndoToast(store);
  const [sheet, setSheet] = useState<{ kind: "detail" | "price"; itemId: string } | null>(null);
  function run(action: () => DomainEvent[], undoLabel?: string) {
    try {
      const events = action();
      setError(null);
      if (undoLabel) offer(undoLabel, events);
      return events;
    } catch (err) {
      setError(message(err));
      return [];
    }
  }

  // The route learns the order of a visit: the index of a check is the size of the cart before it.
  const checkHere = (item: Item) =>
    run(() => {
      const current = store.getState();
      const index = cartView(current.domain, current.log, placeId, Date.now()).length;
      return store.dispatch({ type: "checkAt", itemId: item.id, placeId, index });
    }, `Spuntato: ${item.name}`);

  const putBack = (row: CartRow) => run(() => store.undo(row.events));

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
    >
      <CartSection rows={cart} onPutBack={putBack} />
    </NeededSection>
  );
  const watchlistEl = (
    <WatchlistSection
      rows={view.watchlist}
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
            {view.needed.length > 0 || cart.length > 0 ? neededEl : null}
            {view.watchlist.length > 0 ? watchlistEl : null}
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
          onSaved={(i, events, replacedPrevious) => {
            if (replacedPrevious) offer(`${i.name}: prezzo salvato`, events);
          }}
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
