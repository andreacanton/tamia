import { describe, expect, test } from "bun:test";
import { brandsLabel, centsToInput, formatMax, formatThreshold, inputToCents, inputToQuantity, quantityLabel, stepQuantity } from "../src/format.ts";

describe("format", () => {
  test("threshold", () => {
    expect(formatThreshold(900, "l")).toBe("max 9,00 €/l");
    expect(formatThreshold(150, "piece")).toBe("max 1,50 €/pz");
    expect(formatMax(900)).toBe("max 9,00 €");
  });
  test("brands: a name alone for one price, each with its price for more", () => {
    const price = (cents: number, brand?: string) => ({ cents, observedOn: "2026-03-01", ...(brand && { brand }) });
    expect(brandsLabel([])).toBeNull();
    expect(brandsLabel([price(240)])).toBeNull();
    expect(brandsLabel([price(240, "Marca A")])).toBe("Marca A");
    expect(brandsLabel([price(240, "Marca A"), price(310)])).toBe("Marca A 2,40 € · Senza marca 3,10 €");
  });
  test("input conversion", () => {
    expect(inputToCents("9,5")).toBe(950);
    expect(inputToCents("")).toBeNull();
    expect(inputToCents("abc")).toBeUndefined();
    expect(centsToInput(900)).toBe("9,00");
    expect(centsToInput(null)).toBe("");
  });
  test("quantity input", () => {
    expect(inputToQuantity("0,5")).toBe(0.5);
    expect(inputToQuantity("1.5")).toBe(1.5);
    expect(inputToQuantity("1.000")).toBeUndefined();
    expect(inputToQuantity("1000")).toBe(1000);
    expect(inputToQuantity("0")).toBeUndefined();
    expect(inputToQuantity("")).toBeUndefined();
  });

  test("quantity label: \"× N\" from 2 up, free text as is, nothing for 1", () => {
    expect(quantityLabel(null)).toBeNull();
    expect(quantityLabel("1")).toBeNull();
    expect(quantityLabel("2")).toBe("× 2");
    expect(quantityLabel("x4")).toBe("× 4");
    expect(quantityLabel(" 500 g ")).toBe("500 g");
  });

  test("quantity step: by one on counts, 1 stored as null, nothing on free text", () => {
    expect(stepQuantity(null, 1)).toBe("2");
    expect(stepQuantity(null, -1)).toBeUndefined();
    expect(stepQuantity("2", -1)).toBeNull();
    expect(stepQuantity("x2", 1)).toBe("3");
    expect(stepQuantity("10", -1)).toBe("9");
    expect(stepQuantity("500 g", 1)).toBeUndefined();
    expect(stepQuantity("500 g", -1)).toBeUndefined();
  });
});
