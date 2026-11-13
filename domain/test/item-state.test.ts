import { expect, test } from "bun:test";
import { ITEM_STATES, type ItemState } from "../src/index.ts";

test("item states are the four catalog states in order", () => {
  expect(ITEM_STATES).toEqual(["needed", "watchlist", "reminder", "catalog"]);
});

test("item state type accepts each listed state", () => {
  const states: ItemState[] = [...ITEM_STATES];
  expect(states).toHaveLength(4);
});
