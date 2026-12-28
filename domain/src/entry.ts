import type { Unit } from "./model.ts";
import { COUNT_PATTERN } from "./quantity.ts";
import { MAX_EVERY, type Repeat, type RepeatUnit } from "./schedule.ts";

export interface ParsedEntry {
  name: string;
  /** `unit` is null when the text gave only a number. */
  threshold: { cents: number; unit: Unit | null } | null;
  /** A whole number of at least 1, as text; null when the text gave none. */
  quantity: string | null;
}

const QUANTITY_SUFFIX = new RegExp(`\\s+${COUNT_PATTERN}$`, "i");
const MAX_SUFFIX = /\s+max\s+(\d+(?:[.,]\d+)?)\s*(?:€\s*)?(?:\/\s*(kg|l|pz)\b)?\s*$/i;

/**
 * Splits quick-add text into the item name, an optional trailing quantity ("N" or "xN")
 * and an optional trailing "max X [€][/unit]" after it.
 */
export function parseEntry(text: string): ParsedEntry {
  const trimmed = text.trim().replace(/\s+/g, " ");
  const { rest, threshold } = splitThreshold(trimmed);
  const match = QUANTITY_SUFFIX.exec(rest);
  if (!match) return { name: rest, threshold, quantity: null };
  return { name: rest.slice(0, match.index), threshold, quantity: match[1]! };
}

function splitThreshold(trimmed: string): { rest: string; threshold: ParsedEntry["threshold"] } {
  const match = MAX_SUFFIX.exec(trimmed);
  const rest = match ? trimmed.slice(0, match.index).trim() : trimmed;
  if (!match || rest === "") return { rest: trimmed, threshold: null };
  const cents = Math.round(Number.parseFloat(match[1]!.replace(",", ".")) * 100);
  const symbol = match[2]?.toLowerCase();
  const unit: Unit | null = symbol === undefined ? null : symbol === "pz" ? "piece" : (symbol as Unit);
  return { rest, threshold: { cents, unit } };
}

export interface ParsedMemo {
  name: string;
  /** Null when the text ends with no repetition. */
  repeat: Repeat | null;
}

const NUMBER_WORDS = ["due", "tre", "quattro", "cinque", "sei", "sette", "otto", "nove", "dieci"];
const REPEAT_WORDS: Record<string, RepeatUnit> = {
  giorno: "day",
  giorni: "day",
  settimana: "week",
  settimane: "week",
  mese: "month",
  mesi: "month",
  anno: "year",
  anni: "year",
};
const SINGULAR_WORDS = ["giorno", "settimana", "mese", "anno"];
const REPEAT_SUFFIX = new RegExp(`\\s+ogni(?:\\s+([1-9]\\d*|${NUMBER_WORDS.join("|")}))?\\s+(${Object.keys(REPEAT_WORDS).join("|")})$`, "i");

/**
 * Splits the text of a memo into its name and an optional trailing repetition ("ogni mese", "ogni 3 mesi"),
 * counted from the day it is done. A memo has no quantity and no "max X": every other word is its name.
 */
export function parseMemoEntry(text: string): ParsedMemo {
  const trimmed = text.trim().replace(/\s+/g, " ");
  const match = REPEAT_SUFFIX.exec(trimmed);
  if (!match) return { name: trimmed, repeat: null };
  const count = match[1]?.toLowerCase();
  const word = match[2]!.toLowerCase();
  // With no number only the singular: "ogni mesi" is not a repetition.
  const every = count === undefined ? (SINGULAR_WORDS.includes(word) ? 1 : 0) : NUMBER_WORDS.includes(count) ? NUMBER_WORDS.indexOf(count) + 2 : Number(count);
  if (every < 1 || every > MAX_EVERY) return { name: trimmed, repeat: null };
  return { name: trimmed.slice(0, match.index), repeat: { every, unit: REPEAT_WORDS[word]!, from: "done" } };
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
