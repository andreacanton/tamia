import type { Unit } from "./model.ts";

export interface ParsedEntry {
  name: string;
  /** `unit` is null when the text gave only a number. */
  threshold: { cents: number; unit: Unit | null } | null;
}

const MAX_SUFFIX = /\s+max\s+(\d+(?:[.,]\d+)?)\s*(?:€\s*)?(?:\/\s*(kg|l|pz)\b)?\s*$/i;

/** Splits quick-add text into the item name and an optional trailing "max X [€][/unit]". */
export function parseEntry(text: string): ParsedEntry {
  const trimmed = text.trim().replace(/\s+/g, " ");
  const match = MAX_SUFFIX.exec(trimmed);
  const name = match ? trimmed.slice(0, match.index).trim() : trimmed;
  if (!match || name === "") return { name: trimmed, threshold: null };
  const cents = Math.round(Number.parseFloat(match[1]!.replace(",", ".")) * 100);
  const symbol = match[2]?.toLowerCase();
  const unit: Unit | null = symbol === undefined ? null : symbol === "pz" ? "piece" : (symbol as Unit);
  return { name, threshold: { cents, unit } };
}

const formatAmount = (cents: number) => (cents % 100 === 0 ? String(cents / 100) : (cents / 100).toFixed(2).replace(".", ","));

/**
 * Applies the threshold rules to a parsed "max X": same unit (or none) gives the threshold;
 * a different unit gives no threshold and the original text is appended to the note.
 */
export function thresholdFor(
  item: { unit: Unit; note: string },
  parsed: ParsedEntry["threshold"],
): { threshold: number | null; note: string } {
  if (!parsed) return { threshold: null, note: item.note };
  if (parsed.unit === null || parsed.unit === item.unit) return { threshold: parsed.cents, note: item.note };
  const text = `max ${formatAmount(parsed.cents)} €/${parsed.unit === "piece" ? "pz" : parsed.unit}`;
  return { threshold: null, note: item.note ? `${item.note}; ${text}` : text };
}
