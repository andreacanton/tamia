import { describe, expect, test } from "bun:test";
import { ITEM_STATES } from "@tamia/domain";
import { parseItemState } from "../src/item-state.ts";

describe("parseItemState", () => {
  test("accepts every state defined by the domain", () => {
    for (const state of ITEM_STATES) expect(parseItemState(state)).toBe(state);
  });

  test("rejects unknown or non-string values", () => {
    expect(parseItemState("archived")).toBeNull();
    expect(parseItemState("")).toBeNull();
    expect(parseItemState(undefined)).toBeNull();
    expect(parseItemState(3)).toBeNull();
  });
});
