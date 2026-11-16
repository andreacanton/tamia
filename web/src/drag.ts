/**
 * Index a dragged row lands on. `mids` are the vertical midpoints of all rows
 * at their resting positions, `from` is the dragged row's index and `y` the
 * dragged row's current vertical center, in the same coordinate space.
 * The row moves onto a neighbour's index once its center passes that
 * neighbour's midpoint.
 */
export function landingIndex(mids: readonly number[], from: number, y: number): number {
  let to = from;
  while (to + 1 < mids.length && y > mids[to + 1]!) to++;
  while (to > 0 && y < mids[to - 1]!) to--;
  return to;
}
