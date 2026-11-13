import { describe, expect, test } from "bun:test";
import { centsToInput, formatThreshold, inputToCents } from "../src/format.ts";

describe("format", () => {
  test("threshold", () => {
    expect(formatThreshold(900, "l")).toBe("max 9,00 €/l");
    expect(formatThreshold(150, "piece")).toBe("max 1,50 €/pz");
  });
  test("input conversion", () => {
    expect(inputToCents("9,5")).toBe(950);
    expect(inputToCents("")).toBeNull();
    expect(inputToCents("abc")).toBeUndefined();
    expect(centsToInput(900)).toBe("9,00");
    expect(centsToInput(null)).toBe("");
  });
});
