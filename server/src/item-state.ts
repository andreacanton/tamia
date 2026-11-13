import { ITEM_STATES, type ItemState } from "@tamia/domain";

/** Validates a state received from a client against the one shared with the web app. */
export function parseItemState(value: unknown): ItemState | null {
  return ITEM_STATES.find((state) => state === value) ?? null;
}
