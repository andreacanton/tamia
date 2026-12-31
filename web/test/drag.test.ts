import { describe, expect, test } from "bun:test";
import { groupRange, landingIndex } from "../src/components/row-drag.ts";

// Four rows of height 40 stacked from 0: midpoints 20, 60, 100, 140.
const mids = [20, 60, 100, 140];

describe("landingIndex", () => {
  test("past the next row's midpoint lands on its index", () => {
    expect(landingIndex(mids, 0, 61)).toBe(1);
    expect(landingIndex(mids, 1, 101)).toBe(2);
    expect(landingIndex(mids, 3, 59)).toBe(1);
    expect(landingIndex(mids, 2, 19)).toBe(0);
  });

  test("not past the next row's midpoint stays put", () => {
    expect(landingIndex(mids, 0, 60)).toBe(0);
    expect(landingIndex(mids, 1, 60)).toBe(1);
    expect(landingIndex(mids, 2, 100)).toBe(2);
    expect(landingIndex(mids, 2, 61)).toBe(2);
  });

  test("above the first row lands 0", () => {
    expect(landingIndex(mids, 3, -500)).toBe(0);
  });

  test("below the last row lands last", () => {
    expect(landingIndex(mids, 0, 900)).toBe(3);
  });

  test("a single row stays put", () => {
    expect(landingIndex([20], 0, 500)).toBe(0);
  });
});

describe("groupRange", () => {
  // Four rows: two to buy, then two watched.
  test("a row of the first group stays in 0..boundary-1, or crosses to boundary-1..end", () => {
    expect(groupRange(1, 2, 4, false)).toEqual([0, 1]);
    expect(groupRange(1, 2, 4, true)).toEqual([1, 3]);
  });
  test("a row of the second group stays in boundary..end, or crosses to 0..boundary", () => {
    expect(groupRange(2, 2, 4, true)).toEqual([2, 3]);
    expect(groupRange(2, 2, 4, false)).toEqual([0, 2]);
  });
});
