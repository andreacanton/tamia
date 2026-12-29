import { parseLotKey, type PantryRow } from "@tamia/domain";
import { useState } from "preact/hooks";

/** The pantry rows selected to consume, by their key, with the pieces chosen of each. */
export type PantrySelection = ReadonlyMap<string, number>;

/** The row of a counted item with nothing at home has nothing to consume. */
export const canConsume = (row: PantryRow): boolean => row.stock !== 0;

/**
 * What still holds of `selection` in the rows shown now: the rows gone or with nothing left leave it, and the
 * pieces go down to what is at home. Returns `selection` itself when all of it holds.
 */
export function pruneSelection(selection: PantrySelection, rows: readonly PantryRow[]): PantrySelection {
  const next = new Map<string, number>();
  for (const row of rows) {
    const pieces = selection.get(row.key);
    if (pieces !== undefined && canConsume(row)) next.set(row.key, Math.min(pieces, row.stock ?? 1));
  }
  const same = next.size === selection.size && [...next].every(([key, pieces]) => selection.get(key) === pieces);
  return same ? selection : next;
}

/** Selects one piece of the row, or takes it out. */
export function toggleSelected(selection: PantrySelection, key: string): PantrySelection {
  const next = new Map(selection);
  if (!next.delete(key)) next.set(key, 1);
  return next;
}

/** The pieces of a selected row, from 1 to its `stock`. */
export function setSelectedPieces(selection: PantrySelection, key: string, pieces: number, stock: number): PantrySelection {
  if (!selection.has(key)) return selection;
  return new Map(selection).set(key, Math.max(1, Math.min(pieces, stock)));
}

export const selectedPieces = (selection: PantrySelection): number => [...selection.values()].reduce((sum, n) => sum + n, 0);

/** The lots of the `consume` intent. */
export const consumeItems = (selection: PantrySelection) => [...selection].map(([key, pieces]) => ({ ...parseLotKey(key)!, pieces }));

/** The selection of a screen listing `rows`, kept true to them. */
export function usePantrySelection(rows: readonly PantryRow[]) {
  const [held, setHeld] = useState<PantrySelection>(new Map());
  const selection = pruneSelection(held, rows);
  // Written back while rendering: a row that left does not come back selected.
  if (selection !== held) setHeld(selection);
  return {
    selection,
    toggle: (key: string) => setHeld((s) => toggleSelected(s, key)),
    setPieces: (key: string, pieces: number, stock: number) => setHeld((s) => setSelectedPieces(s, key, pieces, stock)),
    clear: () => setHeld(new Map()),
  };
}
