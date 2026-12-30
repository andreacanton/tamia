/**
 * The dates of the memos: calendar days as `YYYY-MM-DD`, repetitions and notice. The arithmetic is done on
 * UTC midnights of day strings, never in local time, and nothing here reads a clock: "today" comes from outside.
 */

export const REPEAT_UNITS = ["day", "week", "month", "year"] as const;
export type RepeatUnit = (typeof REPEAT_UNITS)[number];

/** What a repetition restarts from: the day the memo is checked, or the day it was due. */
export const REPEAT_FROM = ["done", "due"] as const;
export type RepeatFrom = (typeof REPEAT_FROM)[number];

export interface Repeat {
  /** 1 to 365. */
  every: number;
  unit: RepeatUnit;
  from: RepeatFrom;
  /**
   * Only for `from: "due"`, set by `plan`: the day the series counts from, so that a month shorter than
   * the anchor day does not move the following ones.
   */
  anchor?: string;
}

export const MAX_EVERY = 365;
export const MAX_NOTICE_DAYS = 365;

const DAY_MS = 86_400_000;
const toDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** A day that exists: "2026-02-30" does not. */
export function isCalendarDay(v: unknown): v is string {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const ms = Date.parse(v);
  return !Number.isNaN(ms) && toDay(ms) === v;
}

export function isRepeat(v: unknown): v is Repeat {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return false;
  const { every, unit, from, anchor, ...unknown } = v as Record<string, unknown>;
  return (
    Object.keys(unknown).length === 0 &&
    Number.isInteger(every) &&
    (every as number) >= 1 &&
    (every as number) <= MAX_EVERY &&
    REPEAT_UNITS.includes(unit as RepeatUnit) &&
    REPEAT_FROM.includes(from as RepeatFrom) &&
    (anchor === undefined || (from === "due" && isCalendarDay(anchor)))
  );
}

export const isNoticeDays = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= MAX_NOTICE_DAYS;

/** The same repetition, anchors aside. */
export const sameRepeat = (a: Repeat | null, b: Repeat | null): boolean =>
  a === null || b === null ? a === b : a.every === b.every && a.unit === b.unit && a.from === b.from;

export const addDays = (day: string, days: number): string => toDay(Date.parse(day) + days * DAY_MS);
export const daysBetween = (from: string, to: string): number => (Date.parse(to) - Date.parse(from)) / DAY_MS;

/** `day` plus `every` units; a month or a year that is too short gives its last day. */
export function addInterval(day: string, every: number, unit: RepeatUnit): string {
  if (unit === "day" || unit === "week") return addDays(day, unit === "week" ? every * 7 : every);
  const [y, m, d] = day.split("-").map(Number) as [number, number, number];
  const months = y * 12 + (m - 1) + (unit === "year" ? every * 12 : every);
  const year = Math.floor(months / 12);
  const month = months - year * 12;
  const last = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return toDay(Date.UTC(year, month, Math.min(d, last)));
}

const SHORTEST_DAYS: Record<RepeatUnit, number> = { day: 1, week: 7, month: 28, year: 365 };

/** The shortest a repetition can last, in days: the notice must be shorter than this. */
export const shortestInterval = ({ every, unit }: Repeat): number => every * SHORTEST_DAYS[unit];

/** Whole repetitions from `from` to `to`, rounded down: a month or year repetition counts calendar months. */
function repetitionsBetween(from: string, to: string, { every, unit }: Repeat): number {
  if (unit === "day" || unit === "week") return Math.floor((Date.parse(to) - Date.parse(from)) / DAY_MS / (unit === "week" ? every * 7 : every));
  const month = (day: string) => Number(day.slice(0, 4)) * 12 + Number(day.slice(5, 7));
  return Math.floor((month(to) - month(from)) / (unit === "year" ? every * 12 : every));
}

/**
 * The next day of a repeating memo due on `dueOn` and checked on `today`. From "done", one repetition after
 * the check. From "due", the first day of the series (anchor + k repetitions) after both the check and
 * `dueOn`. A memo that lost its date restarts from the check.
 */
export function nextDue(repeat: Repeat, dueOn: string | null, today: string): string {
  const { every, unit, from } = repeat;
  if (from === "done" || dueOn === null) return addInterval(today, every, unit);
  const anchor = repeat.anchor ?? dueOn;
  const after = today > dueOn ? today : dueOn;
  // Jump close to `after`, then step past it.
  let k = Math.max(0, repetitionsBetween(anchor, after, repeat));
  let next = addInterval(anchor, k * every, unit);
  while (next <= after) next = addInterval(anchor, ++k * every, unit);
  return next;
}

/** The day a dated memo enters "to do". */
export const noticeStart = (dueOn: string, noticeDays: number): string => addDays(dueOn, -noticeDays);

/** True when a memo is to do on `today`: with no date, or from its notice day on. */
export const isDue = (memo: { dueOn: string | null; noticeDays: number }, today: string): boolean =>
  memo.dueOn === null || today >= noticeStart(memo.dueOn, memo.noticeDays);
