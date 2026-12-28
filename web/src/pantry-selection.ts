import type { PantryRow } from "@tamia/domain";
import { useState } from "preact/hooks";

/** The pantry rows selected to consume, with the pieces chosen of each. */
export type PantrySelection = ReadonlyMap<string, number>;

/** A counted item with nothing at home has nothing to consume. */
export const canConsume = (row: PantryRow): boolean => row.stock !== 0;

/**
 * What still holds of `selection` in the rows shown now: the items gone or with nothing left leave it, and the
 * pieces go down to what is at home. Returns `selection` itself when all of it holds.
 */
export function pruneSelection(selection: PantrySelection, rows: readonly PantryRow[]): PantrySelection {
  const next = new Map<string, number>();
  for (const row of rows) {
    const pieces = selection.get(row.item.id);
    if (pieces !== undefined && canConsume(row)) next.set(row.item.id, Math.min(pieces, row.stock ?? 1));
  }
  const same = next.size === selection.size && [...next].every(([id, pieces]) => selection.get(id) === pieces);
  return same ? selection : next;
}

/** Selects one piece of the item, or takes it out. */
export function toggleSelected(selection: PantrySelection, itemId: string): PantrySelection {
  const next = new Map(selection);
  if (!next.delete(itemId)) next.set(itemId, 1);
  return next;
}

/** The pieces of a selected item, from 1 to the `stock` at home. */
export function setSelectedPieces(selection: PantrySelection, itemId: string, pieces: number, stock: number): PantrySelection {
  if (!selection.has(itemId)) return selection;
  return new Map(selection).set(itemId, Math.max(1, Math.min(pieces, stock)));
}

export const selectedPieces = (selection: PantrySelection): number => [...selection.values()].reduce((sum, n) => sum + n, 0);

/** The items of the `consume` intent. */
export const consumeItems = (selection: PantrySelection) => [...selection].map(([itemId, pieces]) => ({ itemId, pieces }));

/** The selection of a screen listing `rows`, kept true to them. */
export function usePantrySelection(rows: readonly PantryRow[]) {
  const [held, setHeld] = useState<PantrySelection>(new Map());
  const selection = pruneSelection(held, rows);
  // Written back while rendering: an item that left does not come back selected.
  if (selection !== held) setHeld(selection);
  return {
    selection,
    toggle: (itemId: string) => setHeld((s) => toggleSelected(s, itemId)),
    setPieces: (itemId: string, pieces: number, stock: number) => setHeld((s) => setSelectedPieces(s, itemId, pieces, stock)),
    clear: () => setHeld(new Map()),
  };
}
