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
import { useListMotion } from "../components/list-motion.ts";
import { ExpirySheet } from "../components/expiry-sheet.tsx";
import { QuickAdd } from "../components/quick-add.tsx";
import { QuickPriceSheet } from "../components/quick-price-sheet.tsx";
import { useRowDrag } from "../components/row-drag.ts";
import { useRowSwipe } from "../components/row-swipe.ts";
import { useStore, type Store } from "../store/index.ts";
import { useToday } from "../use-today.ts";
import { useUndoToast } from "../use-undo-toast.ts";
import { ItemSheet } from "./item-sheet.tsx";

const message = (err: unknown) => (err instanceof DomainError ? err.message : "Operazione non riuscita.");

/** Store mode: what to buy at one place, in the order of the route. */
export function StoreMode({ store, placeId }: { store: Store; placeId: string }) {
  const { domain, log } = useStore(store);
  const place = domain.places.get(placeId);
  const today = useToday();
  const view = useMemo(() => storeView(domain, placeId, today), [domain, placeId, today]);
  // Read at render: the visit is over for good once its last check is 2 h old, and any change renders again.
  const cart = useMemo(() => cartView(domain, log, placeId, Date.now()), [domain, log, placeId]);
  // A checked watchlist item or repeating memo stays in its section, but here it shows in the cart until the visit ends.
  const { watchlist, memos } = useMemo(() => {
    const inCart = new Set(cart.map((r) => r.item.id));
    const out = ({ item }: { item: Item }) => !inCart.has(item.id);
    return { watchlist: view.watchlist.filter(out), memos: view.reminders.filter(out) };
  }, [view, cart]);

  const [error, setError] = useState<string | null>(null);
  const { toast, offer, undo } = useUndoToast(store);
  const [sheet, setSheet] = useState<{ kind: "detail" | "price" | "expiry"; itemId: string } | null>(null);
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

  const ids = (rows: { item: Item }[]) => rows.map((r) => r.item.id).join();
  const motion = useListMotion([view.needed, cart, watchlist, memos].map(ids).join("|"));

  // No toast: the cart shows the check and puts it back. The route learns the order of a visit: the index of a check is the size of the cart before it.
  const checkHere = (item: Item) => {
    motion.markChecked(item.id);
    run(() => {
      const current = store.getState();
      const index = cartView(current.domain, current.log, placeId, Date.now()).length;
      return store.dispatch({ type: "checkAt", itemId: item.id, placeId, index });
    });
  };

  const putBack = (row: CartRow) => run(() => store.undo(row.events));

  const moveItem = (item: Item, to: number) =>
    run(() => store.dispatch({ type: "move", placeId, itemId: item.id, to }), `Spostato: ${item.name}`);

  // Da comprare and Da tenere d'occhio are divided by a dashed line, and a row dragged across it changes state.
  // Indexes are in the two lists together, and `crossed` says the row went over the line. Inside "Da tenere d'occhio" there is no order to change.
  const boundary = view.needed.length;
  const drag = useRowDrag(
    [...view.needed, ...watchlist].map((r) => r.item.id),
    (from, to, crossed) => {
      const item = [...view.needed, ...watchlist][from]?.item;
      if (!item) return;
      if (crossed && from < boundary) {
        run(() => store.dispatch({ type: "setState", itemId: item.id, state: "watchlist" }), `Spostato: ${item.name}`);
      } else if (crossed) {
        run(() => [...store.dispatch({ type: "setState", itemId: item.id, state: "needed" }), ...store.dispatch({ type: "move", placeId, itemId: item.id, to })], `Spostato: ${item.name}`);
      } else if (from < boundary) moveItem(item, to);
    },
    boundary,
  );

  const swipe = useRowSwipe((itemId, action) => {
    const item = domain.items.get(itemId);
    if (!item) return;
    if (action === "check") checkHere(item);
    else run(() => store.dispatch({ type: "setState", itemId, state: "catalog" }), `Archiviato: ${item.name}`);
  });

  if (!place) return <p class="muted">Luogo non trovato.</p>;
  const sheetItem = sheet ? domain.items.get(sheet.itemId) : undefined;
  const openItem = (itemId: string) => setSheet({ kind: "detail", itemId });
  const openPrice = (item: Item) => setSheet({ kind: "price", itemId: item.id });

  const neededEl = (
    <NeededSection
      rows={view.needed}
      emptyMessage="Niente da comprare qui."
      storeMode
      onCheck={(r) => checkHere(r.item)}
      onOpen={openItem}
      onPriceClick={openPrice}
      dragRowProps={drag.rowProps}
      dragHandleProps={drag.handleProps}
    >
      <CartSection rows={cart} today={today} onPutBack={putBack} onExpiry={(row) => setSheet({ kind: "expiry", itemId: row.item.id })} />
    </NeededSection>
  );
  const watchlistEl = (
    <WatchlistSection
      rows={watchlist}
      lineProps={view.needed.length + watchlist.length > 1 ? drag.line : undefined}
      dragRowProps={(i) => drag.rowProps(boundary + i)}
      dragHandleProps={(i) => drag.handleProps(boundary + i)}
      storeMode
      onCheck={(r) => checkHere(r.item)}
      onOpen={openItem}
      onPriceClick={openPrice}
    />
  );
  const remindersEl = (
    <RemindersSection
      title="Promemoria"
      rows={memos}
      today={today}
      onCheck={(r) => checkHere(r.item)}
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

      <div class="sections-stack" ref={motion.stackRef} {...swipe}>
        {neededEl}
        {watchlistEl}
        {remindersEl}
        <ElsewhereSection rows={view.elsewhere} />
        <div class="row-ghosts" ref={motion.layerRef} aria-hidden="true" />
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

      {sheetItem && sheet?.kind === "expiry" ? (
        <ExpirySheet key={sheetItem.id} store={store} item={sheetItem} today={today} onClose={() => setSheet(null)} />
      ) : null}

      {sheetItem && sheet?.kind === "detail" ? (
        <ItemSheet
          key={sheetItem.id}
          store={store}
          item={sheetItem}
          onClose={() => setSheet(null)}
          onSaved={(name, events) => offer(`Modificato: ${name}`, events)}
          onDeleted={(name, events) => offer(`Eliminato: ${name}`, events)}
        />
      ) : null}

      <FloatingUndoToast toast={toast} onUndo={undo} />
    </>
  );
}
