/** @jsxImportSource preact */
import { describe, expect, test } from "bun:test";
import type { HomeRow, Item } from "@tamia/domain";
import { RemindersSection, UpcomingMemos } from "../src/components/list-sections.tsx";
import { dueTag, formatShortDay, localDay, memoAge, onDay, repeatLabel } from "../src/format.ts";
import { MemoList } from "../src/screens/memo.tsx";
import { checkedLabel } from "../src/use-list-actions.ts";
import { msUntilNextDay, watchDay, type DayEnv } from "../src/use-today.ts";
import { collectNodes, textContent } from "./vnode.ts";

const today = "2026-12-28"; // a Monday

/** Noon local time of a day: what `reminderSince` of that day looks like on this phone. */
const noon = (day: string) => new Date(`${day}T12:00:00`).getTime();

function memo(name: string, fields: Partial<Item> = {}): HomeRow {
  const item: Item = {
    id: name,
    name,
    note: "",
    quantity: null,
    unit: "piece",
    state: "reminder",
    placeId: null,
    threshold: null,
    boughtAt: null,
    homeOrder: null,
    reminderOrder: null,
    checkPlace: null,
    dueOn: null,
    repeat: null,
    noticeDays: 0,
    doneOn: null,
    reminderSince: null,
    track: null,
    expiryNoticeDays: 3,
    stockMin: null,
    shelfDays: null,
    putAwayAt: null,
    boughtExpiry: null, boughtPieces: null,
    lots: [],
    ...fields,
  };
  return { item, place: null, price: null };
}

const noop = () => {};
const section = (rows: HomeRow[]) => RemindersSection({ title: "Da ricordare", rows, today, onCheck: noop, onOpen: noop });
const byClass = (tree: unknown, name: string) => collectNodes(tree).filter((n) => String(n.props.class ?? "").split(" ").includes(name));

describe("due tag", () => {
  test("late counts the days, today and tomorrow have their words", () => {
    expect(dueTag("2026-12-27", today)).toEqual({ text: "Da 1 giorno", tone: "late" });
    expect(dueTag("2026-12-26", today)).toEqual({ text: "Da 2 giorni", tone: "late" });
    expect(dueTag("2026-11-28", today)).toEqual({ text: "Da 30 giorni", tone: "late" });
    expect(dueTag(today, today)).toEqual({ text: "Oggi", tone: "today" });
    expect(dueTag("2026-12-29", today)).toEqual({ text: "Domani", tone: "later" });
  });
  test("the weekday up to 7 days, also over the year, then the date with another year", () => {
    expect(dueTag("2026-12-31", today).text).toBe("Gio 31");
    expect(dueTag("2027-01-04", today).text).toBe("Lun 4");
    expect(dueTag("2027-01-05", today).text).toBe("5 gen 2027");
    expect(dueTag("2027-01-18", "2027-01-01").text).toBe("18 gen");
    expect(dueTag("2028-01-18", "2027-01-01").text).toBe("18 gen 2028");
  });
  test("month ends and clock changes count whole days", () => {
    expect(dueTag("2027-03-01", "2027-02-28").text).toBe("Domani");
    expect(dueTag("2028-02-29", "2028-02-28").text).toBe("Domani");
    expect(dueTag("2027-03-28", "2027-03-30").text).toBe("Da 2 giorni");
    expect(dueTag("2027-03-30", "2027-03-27").text).toBe("Mar 30");
  });
});

test("short dates and their article", () => {
  expect(formatShortDay("2026-12-31", today)).toBe("31 dic");
  expect(onDay("2027-03-28", "2027-01-01")).toBe("il 28 mar");
  expect(onDay("2027-03-08", "2027-01-01")).toBe("l'8 mar");
  expect(onDay("2027-03-11", "2027-01-01")).toBe("l'11 mar");
  expect(onDay("2027-03-01", "2027-01-01")).toBe("il 1° mar");
  expect(onDay("2027-03-01", today)).toBe("il 1° mar 2027");
});

test("an undated memo shows its age once it is more than two weeks old", () => {
  expect(memoAge(null, today)).toBeNull();
  expect(memoAge(noon("2026-12-14"), today)).toBeNull();
  expect(memoAge(noon("2026-12-13"), today)).toBe("aggiunto 2 settimane fa");
  expect(memoAge(noon("2026-12-07"), today)).toBe("aggiunto 3 settimane fa");
  expect(memoAge(noon("2026-09-28"), today)).toBe("aggiunto 3 mesi fa");
  expect(memoAge(noon("2025-12-01"), today)).toBe("aggiunto più di un anno fa");
});

test("repetitions, singular and plural", () => {
  expect(repeatLabel({ every: 1, unit: "day" })).toBe("ogni giorno");
  expect(repeatLabel({ every: 1, unit: "week" })).toBe("ogni settimana");
  expect(repeatLabel({ every: 1, unit: "month" })).toBe("ogni mese");
  expect(repeatLabel({ every: 3, unit: "month" })).toBe("ogni 3 mesi");
  expect(repeatLabel({ every: 2, unit: "year" })).toBe("ogni 2 anni");
});

test("the toast of a check says when a repeating memo comes back", () => {
  const repeating = memo("Pulire i filtri", { repeat: { every: 3, unit: "month", from: "done" }, dueOn: "2027-03-28" }).item;
  expect(checkedLabel(repeating, "2027-01-01")).toBe("Fatto: Pulire i filtri · torna il 28 mar");
  expect(checkedLabel({ ...repeating, state: "catalog", repeat: null, dueOn: null }, today)).toBe("Spuntato: Pulire i filtri");
  expect(checkedLabel(memo("Latte", { state: "watchlist" }).item, today)).toBe("Spuntato: Latte");
});

describe("memo rows", () => {
  test("a dated row has its tag and no age; an undated old one its age and no tag", () => {
    const dated = section([memo("Filtri", { dueOn: "2026-12-26", reminderSince: noon("2026-01-01") })]);
    expect(byClass(dated, "due-tag--late").map(textContent)).toEqual(["Da 2 giorni"]);
    expect(textContent(dated)).not.toContain("aggiunto");
    const undated = section([memo("Orlo", { reminderSince: noon("2026-12-01"), note: "Sarta" })]);
    expect(byClass(undated, "due-tag")).toEqual([]);
    expect(textContent(undated)).toContain("aggiunto 3 settimane fa · Sarta");
  });
  test("a repeating row writes its repetition once, after a mark that is not read out", () => {
    const tree = section([memo("Piante", { dueOn: today, note: "Balcone", repeat: { every: 2, unit: "week", from: "done" } })]);
    const mark = byClass(tree, "repeat-mark")[0]!;
    expect(mark.props["aria-hidden"]).toBe("true");
    expect(mark.props["aria-label"]).toBeUndefined();
    expect(byClass(tree, "item-meta").map(textContent)).toEqual(["ogni 2 settimane · Balcone"]);
  });
});

describe("upcoming row", () => {
  test("counts them, names the next one with its short date and links to the Memo screen", () => {
    const rows = [memo("Pulire i filtri", { dueOn: "2026-12-31" }), memo("Bollo", { dueOn: "2027-02-01" })];
    const tree = UpcomingMemos({ rows, today });
    expect(textContent(tree)).toBe("2 in arrivo · Pulire i filtri, gio 31");
    expect(collectNodes(tree)[0]!.props.href).toBe("#/memo");
    expect(textContent(UpcomingMemos({ rows: [memo("Bollo", { dueOn: "2026-12-29" })], today }))).toBe("1 in arrivo · Bollo, domani");
    expect(UpcomingMemos({ rows: [], today })).toBeNull();
  });
  test("an empty section with a link keeps the title and shows no count", () => {
    const tree = RemindersSection({ title: "Da ricordare", rows: [], today, onCheck: noop, onOpen: noop, action: <a href="#/memo">Tutti</a> });
    expect(textContent(tree)).toBe("Da ricordareTutti");
    expect(byClass(tree, "section-count")).toEqual([]);
  });
});

describe("MemoList", () => {
  const list = (due: HomeRow[], upcoming: HomeRow[]) => MemoList({ view: { due, upcoming }, today, onCheck: noop, onOpen: noop });
  const headings = (tree: unknown) => collectNodes(tree).filter((n) => n.type === "h2").map(textContent);

  test("two groups, the upcoming one only when it has rows", () => {
    expect(headings(list([memo("Orlo")], [memo("Bollo", { dueOn: "2027-02-01" })]))).toEqual(["Da fare", "In arrivo"]);
    expect(headings(list([memo("Orlo")], []))).toEqual(["Da fare"]);
  });
  test("empty states: nothing at all, and nothing due", () => {
    expect(headings(list([], []))).toEqual([]);
    expect(textContent(list([], []))).toContain("Nessun promemoria.");
    expect(textContent(list([], [memo("Bollo", { dueOn: "2027-02-01" })]))).toContain("Niente da fare per ora.");
  });
});

describe("day change", () => {
  function fakeEnv(start: Date) {
    const env = {
      time: start,
      timers: [] as { run: () => void; ms: number }[],
      wake: noop as () => void,
      stopped: false,
    };
    const dayEnv: DayEnv = {
      now: () => env.time,
      setTimeout: (run, ms) => {
        const timer = { run, ms };
        env.timers = [timer];
        return timer;
      },
      clearTimeout: () => (env.timers = []),
      onWake: (wake) => {
        env.wake = wake;
        return () => (env.stopped = true);
      },
    };
    return { env, dayEnv };
  }

  test("milliseconds to the next local midnight", () => {
    expect(msUntilNextDay(new Date(2026, 11, 31, 23, 59, 59))).toBe(1000);
    expect(msUntilNextDay(new Date(2026, 11, 28, 23, 0))).toBe(3_600_000);
  });

  test("the timer is set to midnight, at most an hour ahead, and reports the new day", () => {
    const { env, dayEnv } = fakeEnv(new Date(2026, 11, 28, 12, 0));
    const days: string[] = [];
    const stop = watchDay((day) => days.push(day), dayEnv);
    expect(days).toEqual(["2026-12-28"]);
    expect(env.timers[0]!.ms).toBe(3_600_000);
    env.time = new Date(2026, 11, 28, 23, 50);
    env.timers[0]!.run();
    expect(env.timers[0]!.ms).toBe(600_000);
    env.time = new Date(2026, 11, 29, 0, 0);
    env.timers[0]!.run();
    expect(days.at(-1)).toBe("2026-12-29");
    stop();
    expect(env.timers).toEqual([]);
    expect(env.stopped).toBe(true);
  });

  test("a wake after a suspension reports the day without waiting for the timer", () => {
    const { env, dayEnv } = fakeEnv(new Date(2026, 11, 28, 22, 0));
    const days: string[] = [];
    watchDay((day) => days.push(day), dayEnv);
    env.time = new Date(2027, 0, 2, 8, 0);
    env.wake();
    expect(days).toEqual(["2026-12-28", localDay(env.time)]);
    expect(env.timers).toHaveLength(1);
  });
});
