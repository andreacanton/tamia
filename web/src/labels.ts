import type { ItemState } from "@tamia/domain";
import { ITEM_STATES } from "@tamia/domain";

/** Italian label for each item state; the Record type makes a missing state a type error. */
const STATE_LABELS: Record<ItemState, string> = {
  needed: "Da comprare",
  watchlist: "Da tenere d'occhio",
  reminder: "Promemoria",
  catalog: "Catalogo",
};

export function stateLabel(state: ItemState): string {
  return STATE_LABELS[state];
}

export function allStateLabels(): { state: ItemState; label: string }[] {
  return ITEM_STATES.map((state) => ({ state, label: STATE_LABELS[state] }));
}
