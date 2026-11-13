import { describe, expect, test } from "bun:test";
import { ITEM_STATES } from "@tamia/domain";
import { allStateLabels, stateLabel } from "../src/labels.ts";

describe("state labels", () => {
  test("every domain state has a non-empty label, in domain order", () => {
    expect(allStateLabels().map((s) => s.state)).toEqual([...ITEM_STATES]);
    for (const { label } of allStateLabels()) expect(label.length).toBeGreaterThan(0);
  });

  test("stateLabel returns the label of a state", () => {
    expect(stateLabel("needed")).toBe("Da comprare");
  });
});
