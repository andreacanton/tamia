import { describe, expect, test } from "bun:test";
import { MAX_CENTS, MAX_TEXT, centsError, textError } from "../src/limits.ts";

describe("limits", () => {
  test("text up to the limit passes, longer gets an Italian error", () => {
    expect(textError("Il nome", "a".repeat(MAX_TEXT))).toBeUndefined();
    expect(textError("Il nome", "a".repeat(MAX_TEXT + 1))).toBe("Il nome è troppo lungo (massimo 500 caratteri).");
  });

  test("amounts up to the limit pass, higher get an error, empty passes", () => {
    expect(centsError("La soglia", MAX_CENTS)).toBeUndefined();
    expect(centsError("La soglia", MAX_CENTS + 1)).toContain("troppo alto");
    expect(centsError("La soglia", null)).toBeUndefined();
  });
});
