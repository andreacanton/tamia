import { byExpiry, parseLotKey, type PantryRow } from "@tamia/domain";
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

/** What one row holds to consume: its pieces, or the one pack of an item that is not counted. */
export const capacityOf = (row: PantryRow): number => row.stock ?? 1;

/** The rows of one item, earliest date first and what has no date last: the order they are eaten in. */
export const lotsOfItem = (rows: readonly PantryRow[], itemId: string): PantryRow[] =>
  rows.filter((r) => r.item.id === itemId && canConsume(r)).sort((a, b) => byExpiry(a, b));

/** The pieces selected of an item, over all its rows. */
export const selectedOfItem = (selection: PantrySelection, lots: readonly PantryRow[]): number =>
  lots.reduce((sum, row) => sum + (selection.get(row.key) ?? 0), 0);

/** How many pieces of an item can be consumed in all. */
export const capacityOfItem = (lots: readonly PantryRow[]): number => lots.reduce((sum, row) => sum + capacityOf(row), 0);

/**
 * Selects `total` pieces of an item, from the earliest date on: what is not chosen by hand is eaten in the order it expires.
 * 0 takes the item out of the selection.
 */
export function selectFirst(selection: PantrySelection, lots: readonly PantryRow[], total: number): PantrySelection {
  const next = new Map(selection);
  for (const row of lots) next.delete(row.key);
  let left = Math.max(0, Math.min(total, capacityOfItem(lots)));
  for (const row of lots) {
    if (left === 0) break;
    const take = Math.min(left, capacityOf(row));
    next.set(row.key, take);
    left -= take;
  }
  return next;
}

/** What is selected of each date of an item, as "2 del gio 31", in the order of the dates. */
export function selectionParts(selection: PantrySelection, lots: readonly PantryRow[]): { row: PantryRow; pieces: number }[] {
  return lots.flatMap((row) => {
    const pieces = selection.get(row.key);
    return pieces ? [{ row, pieces }] : [];
  });
}

/** One date of an item set by hand, from 0 to what it holds. */
export function setLotPieces(selection: PantrySelection, row: PantryRow, pieces: number): PantrySelection {
  const next = new Map(selection);
  const n = Math.max(0, Math.min(pieces, capacityOf(row)));
  if (n === 0) next.delete(row.key);
  else next.set(row.key, n);
  return next;
}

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
    /** The pieces of one item, eaten from the earliest date; 0 takes it out. */
    setItemPieces: (lots: readonly PantryRow[], total: number) => setHeld((s) => selectFirst(s, lots, total)),
    setLot: (row: PantryRow, pieces: number) => setHeld((s) => setLotPieces(s, row, pieces)),
    clear: () => setHeld(new Map()),
  };
}
