import { DomainError, type DomainEvent, type HomeRow, type Item } from "@tamia/domain";
import { useState } from "preact/hooks";
import { useRowDrag } from "./components/row-drag.ts";
import type { SwipeAction } from "./components/row-swipe.ts";
import { localDay, onDay } from "./format.ts";
import type { Store } from "./store/index.ts";
import { useUndoToast } from "./use-undo-toast.ts";

/** Runs an action, showing its refusal or offering its undo under `undoLabel`. */
export type Run = (action: () => DomainEvent[], undoLabel?: string | (() => string)) => void;

/** The toast of a check. A repeating memo stays, so it says when it comes back. Read `item` after the check. */
export function checkedLabel(item: Pick<Item, "name" | "state" | "repeat" | "dueOn">, today: string): string {
  const returns = item.state === "reminder" && item.repeat && item.dueOn;
  return returns ? `Fatto: ${item.name} · torna ${onDay(item.dueOn!, today)}` : `Spuntato: ${item.name}`;
}

/** Check, archive and undo of the rows of Home and of the Memo screen. */
export function useListActions(store: Store, markChecked: (itemId: string) => void) {
  const [error, setError] = useState<string | null>(null);
  const { toast, offer, undo } = useUndoToast(store);

  const run: Run = (action, undoLabel) => {
    try {
      const events = action();
      setError(null);
      if (undoLabel) offer(typeof undoLabel === "string" ? undoLabel : undoLabel(), events);
    } catch (err) {
      setError(err instanceof DomainError ? err.message : "Operazione non riuscita.");
    }
  };

  function check(item: Item) {
    markChecked(item.id);
    run(
      () => store.dispatch({ type: "check", itemId: item.id }),
      () => checkedLabel(store.getState().domain.items.get(item.id) ?? item, localDay()),
    );
  }

  function onSwipe(itemId: string, action: SwipeAction) {
    const item = store.getState().domain.items.get(itemId);
    if (!item) return;
    if (action === "check") check(item);
    else run(() => store.dispatch({ type: "setState", itemId, state: "catalog" }), `Archiviato: ${item.name}`);
  }

  return { error, toast, offer, undo, run, check, onSwipe };
}

/** Drag to reorder one kind of Home row, writing the household Home order (`moveHome`). */
export function useHomeDrag(store: Store, rows: HomeRow[], run: Run) {
  return useRowDrag(
    rows.map((r) => r.item.id),
    (from, to) => {
      const row = rows[from];
      if (row) run(() => store.dispatch({ type: "moveHome", itemId: row.item.id, to }), `Spostato: ${row.item.name}`);
    },
  );
}
