/** A count as text: "N" or "xN" (case-insensitive x), N a whole number from 1, no leading zero. Shared with quick add. */
export const COUNT_PATTERN = "x?([1-9]\\d*)";

const COUNT = new RegExp(`^${COUNT_PATTERN}$`, "i");

/**
 * Reads an item's free-text quantity as a count for the stepper: "2" and "x2" give 2,
 * null or blank text gives 1, any other text ("500 g", "0", "1,5") gives null.
 */
export function quantityCount(quantity: string | null): number | null {
  const text = quantity?.trim() ?? "";
  if (text === "") return 1;
  const match = COUNT.exec(text);
  if (!match) return null;
  const n = Number(match[1]);
  return Number.isSafeInteger(n) ? n : null;
}
