import { lotsOf, MAX_STOCK, offersRebuy, piecesLeft, type DomainEvent, type Lot } from "@tamia/domain";
import { consumeItems, type PantrySelection } from "./pantry-selection.ts";
import type { Store } from "./store/index.ts";
import type { OfferUndo } from "./use-undo-toast.ts";
import type { Run } from "./use-list-actions.ts";

const named = (one: string, many: string, names: readonly string[]) => (names.length === 1 ? `${one}: ${names[0]}` : `${many} ${names.length} articoli`);

/** Consuming and buying again, for the screens with pantry rows. `run` shows a refusal, `offer` the undo toast. */
export function pantryActions(store: Store, run: Run, offer: OfferUndo) {
  const item = (id: string) => store.getState().domain.items.get(id);

  /** Adds to "Da comprare" those that still offer it, with one undo for all. */
  function rebuy(itemIds: readonly string[]) {
    run(() => {
      const names: string[] = [];
      const events: DomainEvent[] = [];
      for (const id of itemIds) {
        const found = item(id);
        if (!found || !offersRebuy(found)) continue;
        events.push(...store.dispatch({ type: "setState", itemId: id, state: "needed" }));
        names.push(found.name);
      }
      offer(named("Da comprare", "Da comprare:", names), events);
      return events;
    });
  }

  /** Consumes the selection in one batch; `done` runs once it is written. */
  function consume(selection: PantrySelection, done: () => void) {
    consumeLots(consumeItems(selection), done);
  }

  function consumeLots(items: readonly ({ itemId: string } & Lot)[], done: () => void = () => {}) {
    run(() => {
      const ids = [...new Set(items.map((i) => i.itemId))];
      const names = ids.map((id) => item(id)?.name ?? "");
      const events = store.dispatch({ type: "consume", items });
      done();
      const low = ids.filter((id) => offersRebuy(item(id)!));
      offer(named("Consumato", "Consumati", names), events, low.length > 0 ? { label: "Ricompra", run: () => rebuy(low) } : undefined);
      return events;
    });
  }

  /**
   * One piece more or less of a counted item with no dates, from its row: taking one away is a consume (with its "Ricompra"), no
   * selection needed, since there is no date to choose.
   */
  function step(itemId: string, delta: 1 | -1) {
    const found = item(itemId);
    if (!found) return;
    if (delta < 0) {
      consumeLots([{ itemId, expiresOn: null, pieces: 1 }]);
      return;
    }
    run(() => {
      const lots = lotsOf(found);
      const next = lots.some((l) => l.expiresOn === null)
        ? lots.map((l) => (l.expiresOn === null ? { ...l, pieces: Math.min(MAX_STOCK, l.pieces + 1) } : l))
        : [...lots, { expiresOn: null, pieces: 1 }];
      const events = store.dispatch({ type: "editItem", itemId, fields: { lots: next } });
      const left = piecesLeft(item(itemId)!)!;
      offer(`${found.name}: ne restano ${left}`, events);
      return events;
    });
  }

  return { consume, rebuy, step };
}
