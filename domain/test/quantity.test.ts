import { expect, test } from "bun:test";
import { normalizeQuantity, quantityCount } from "../src/index.ts";

test("quantityCount reads a count from numeric text, with no quantity counting as 1", () => {
  expect(quantityCount(null)).toBe(1);
  expect(quantityCount("")).toBe(1);
  expect(quantityCount("   ")).toBe(1);
  expect(quantityCount("2")).toBe(2);
  expect(quantityCount(" 12 ")).toBe(12);
  expect(quantityCount("x2")).toBe(2);
  expect(quantityCount("X3")).toBe(3);
});

test("quantityCount gives null for free text that is not a count", () => {
  for (const text of ["500 g", "2 confezioni", "0", "x0", "02", "1,5", "1.5", "-1", "x", "x 2", "99999999999999999999"]) {
    expect(quantityCount(text)).toBeNull();
  }
});

test("normalizeQuantity stores a count as its number and other text as typed", () => {
  for (const [typed, stored] of [["x2", "2"], [" X12 ", "12"], ["3", "3"], ["500 g", "500 g"], ["x 2", "x 2"], ["2x", "2x"], ["  ", null], [null, null]] as const) {
    expect(normalizeQuantity(typed)).toBe(stored);
  }
});
