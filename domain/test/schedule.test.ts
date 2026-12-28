import { describe, expect, test } from "bun:test";
import {
  DomainError,
  DomainState,
  addInterval,
  applyEvents,
  cartView,
  homeView,
  isCalendarDay,
  memoView,
  nextDue,
  parseMemoEntry,
  plan,
  project,
  storeView,
  validateEvent,
  type DomainEvent,
  type Intent,
  type Item,
  type ItemFields,
  type Repeat,
  type SheetFields,
} from "../src/index.ts";

let n = 0;
const ctx = (now: number, today: string, clientId = "phone-a") => ({ now, today, clientId, newId: () => `id-${String(++n).padStart(6, "0")}` });

const every = (count: number, unit: Repeat["unit"], from: Repeat["from"] = "done"): Repeat => ({ every: count, unit, from });

/** A household with a clock: each step plans on the current state and keeps the events. */
function household(...names: string[]) {
  let state = DomainState.empty;
  const log: DomainEvent[] = [];
  let now = 1000;
  const step = (intent: Intent, today = "2026-03-10", clientId = "phone-a") => {
    const events = plan(state, intent, ctx(++now, today, clientId));
    for (const e of events) expect(validateEvent(e)).toHaveProperty("event");
    state = applyEvents(state, events);
    log.push(...events);
    return events;
  };
  const id = (name: string) => [...state.items.values()].find((i) => i.name === name)!.id;
  const item = (name: string): Item => state.items.get(id(name))!;
  const edit = (name: string, fields: Partial<ItemFields>, today?: string) => step({ type: "editItem", itemId: id(name), fields }, today);
  const memo = (name: string, fields: Partial<ItemFields> = {}, today?: string) => edit(name, { state: "reminder", ...fields }, today);
  const check = (name: string, today: string) => step({ type: "check", itemId: id(name) }, today);
  const undo = (events: DomainEvent[], today?: string) => step({ type: "undo", events }, today);
  for (const name of names) step({ type: "add", text: name });
  return {
    step,
    id,
    item,
    edit,
    memo,
    check,
    undo,
    log,
    get state() {
      return state;
    },
    get now() {
      return now;
    },
  };
}

describe("dates", () => {
  test("only days that exist are calendar days", () => {
    for (const day of ["2026-01-31", "2028-02-29", "2000-02-29"]) expect(isCalendarDay(day)).toBe(true);
    for (const day of ["2026-02-30", "2026-02-29", "2100-02-29", "2026-13-01", "2026-00-10", "2026-1-1", "today", 20260101, null]) {
      expect(isCalendarDay(day)).toBe(false);
    }
  });

  test("addInterval keeps to the last day of a short month", () => {
    expect(addInterval("2026-01-31", 1, "month")).toBe("2026-02-28");
    expect(addInterval("2028-01-31", 1, "month")).toBe("2028-02-29");
    expect(addInterval("2028-02-29", 1, "year")).toBe("2029-02-28");
    expect(addInterval("2026-11-30", 3, "month")).toBe("2027-02-28");
    expect(addInterval("2026-12-28", 10, "day")).toBe("2027-01-07");
    expect(addInterval("2026-03-28", 2, "week")).toBe("2026-04-11");
  });

  test("from done counts from the check, early, on time or late", () => {
    for (const [repeat, next] of [
      [every(10, "day"), "2026-03-20"],
      [every(3, "month"), "2026-06-10"],
      [every(1, "year"), "2027-03-10"],
    ] as const) {
      for (const dueOn of ["2026-02-01", "2026-03-10", "2026-04-01"]) expect(nextDue(repeat, dueOn, "2026-03-10")).toBe(next);
    }
  });

  test("from due moves along the series, past both the check and the due day", () => {
    const tenDays = { ...every(10, "day", "due"), anchor: "2026-03-01" };
    expect(nextDue(tenDays, "2026-03-11", "2026-03-09")).toBe("2026-03-21"); // early
    expect(nextDue(tenDays, "2026-03-11", "2026-03-11")).toBe("2026-03-21"); // on time
    expect(nextDue(tenDays, "2026-03-11", "2026-03-21")).toBe("2026-03-31"); // late, on a day of the series
    expect(nextDue(tenDays, "2026-03-11", "2026-03-23")).toBe("2026-03-31");
    expect(nextDue({ ...every(3, "month", "due"), anchor: "2026-01-15" }, "2026-01-15", "2026-05-20")).toBe("2026-07-15");
    expect(nextDue({ ...every(1, "year", "due"), anchor: "2028-02-29" }, "2028-02-29", "2028-03-01")).toBe("2029-02-28");
    expect(nextDue({ ...every(1, "year", "due"), anchor: "2028-02-29" }, "2031-02-28", "2031-02-28")).toBe("2032-02-29");
  });

  test("a monthly series from the 31st goes back to the 31st", () => {
    const monthly = { ...every(1, "month", "due"), anchor: "2026-01-31" };
    const days = ["2026-01-31"];
    for (let k = 0; k < 4; k++) days.push(nextDue(monthly, days[k]!, days[k]!));
    expect(days).toEqual(["2026-01-31", "2026-02-28", "2026-03-31", "2026-04-30", "2026-05-31"]);
  });

  test("a long gap lands on the first day after it", () => {
    expect(nextDue({ ...every(1, "day", "due"), anchor: "2000-01-01" }, "2000-01-01", "2099-12-31")).toBe("2100-01-01");
    expect(nextDue({ ...every(1, "week", "due"), anchor: "2000-01-03" }, "2000-01-03", "2026-03-10")).toBe("2026-03-16");
    expect(nextDue({ ...every(1, "month", "due"), anchor: "2000-01-31" }, "2000-01-31", "2026-03-31")).toBe("2026-04-30");
    expect(nextDue({ ...every(5, "month", "due"), anchor: "2000-01-31" }, "2000-01-31", "2026-03-10")).toBe("2026-04-30");
  });

  test("with no date it restarts from the check", () => {
    expect(nextDue({ ...every(10, "day", "due"), anchor: "2026-01-01" }, null, "2026-03-10")).toBe("2026-03-20");
  });
});

describe("validation", () => {
  const event = (field: string, value: unknown) => ({ id: "e1", entity: "item", entityId: "i1", field, value, at: 1, clientId: "a" });
  const ok = (field: string, value: unknown) => "event" in validateEvent(event(field, value));

  test("accepts the schedule fields and refuses anything else", () => {
    for (const [field, value] of [
      ["dueOn", "2026-02-28"],
      ["dueOn", null],
      ["doneOn", "2026-02-28"],
      ["repeat", null],
      ["repeat", every(1, "day")],
      ["repeat", every(365, "year", "due")],
      ["repeat", { ...every(2, "week", "due"), anchor: "2026-01-01" }],
      ["noticeDays", 0],
      ["noticeDays", 365],
      ["reminderSince", 5],
      ["reminderSince", null],
    ] as const) {
      expect([field, value, ok(field, value)]).toEqual([field, value, true]);
    }
    for (const [field, value] of [
      ["dueOn", "2026-02-30"],
      ["doneOn", "yesterday"],
      ["repeat", every(0, "day")],
      ["repeat", every(366, "day")],
      ["repeat", every(1.5, "day")],
      ["repeat", { every: 1, unit: "hour", from: "done" }],
      ["repeat", { every: 1, unit: "day", from: "start" }],
      ["repeat", { every: 1, unit: "day" }],
      ["repeat", { ...every(1, "day"), until: "2027-01-01" }],
      ["repeat", { ...every(1, "day"), anchor: "2026-01-01" }],
      ["repeat", { ...every(1, "day", "due"), anchor: "2026-02-30" }],
      ["noticeDays", -1],
      ["noticeDays", 366],
      ["noticeDays", null],
      ["reminderSince", 0],
    ] as const) {
      expect([field, value, ok(field, value)]).toEqual([field, value, false]);
    }
  });

  test("price days stay as loose as before", () => {
    expect(validateEvent({ ...event("price", { cents: 1, observedOn: "2026-02-30" }), entity: "price" })).toHaveProperty("event");
  });

  test("editItem refuses a schedule that makes no sense, in Italian", () => {
    const h = household("Filtri", "Pane");
    h.memo("Filtri");
    const refused = (name: string, fields: Record<string, unknown>, message: string) =>
      expect(() => plan(h.state, { type: "editItem", itemId: h.id(name), fields }, ctx(9999, "2026-03-10"))).toThrow(new DomainError(message));
    refused("Filtri", { dueOn: "2026-02-30" }, "La data non è valida.");
    refused("Filtri", { dueOn: "1999-12-31" }, "La data deve essere tra il 2000 e il 2100.");
    refused("Filtri", { dueOn: "2101-01-01" }, "La data deve essere tra il 2000 e il 2100.");
    refused("Filtri", { repeat: every(1, "day") }, "Per ripetere un memo serve una data.");
    refused("Filtri", { dueOn: null, repeat: every(1, "day") }, "Per ripetere un memo serve una data.");
    refused("Filtri", { noticeDays: 2 }, "Per il preavviso serve una data.");
    refused("Filtri", { noticeDays: -1 }, "Il preavviso non è valido.");
    refused("Filtri", { dueOn: "2026-04-01", repeat: every(0, "day") }, "La ripetizione non è valida.");
    for (const [repeat, days] of [
      [every(3, "day"), 3],
      [every(1, "week"), 7],
      [every(1, "month"), 28],
      [every(1, "year"), 365],
    ] as const) {
      refused("Filtri", { dueOn: "2026-04-01", repeat, noticeDays: days }, "Il preavviso deve essere più corto della ripetizione.");
      expect(plan(h.state, { type: "editItem", itemId: h.id("Filtri"), fields: { dueOn: "2026-04-01", repeat, noticeDays: days - 1 } }, ctx(9999, "2026-03-10")).length).toBeGreaterThan(0);
    }
    refused("Pane", { dueOn: "2026-04-01" }, "Solo un memo può avere una data, una ripetizione o un preavviso.");
    refused("Filtri", { state: "catalog", dueOn: "2026-04-01" }, "Solo un memo può avere una data, una ripetizione o un preavviso.");
    refused("Filtri", { doneOn: "2026-04-01" }, "L'ultima volta si scrive solo spuntando il memo.");
    refused("Filtri", { reminderSince: 5 }, "La data di creazione del memo non si può modificare.");
  });
});

describe("editing", () => {
  test("entering and leaving memo", () => {
    const h = household("Filtri");
    expect(h.item("Filtri")).toMatchObject({ dueOn: null, repeat: null, noticeDays: 0, doneOn: null, reminderSince: null });
    h.memo("Filtri", { dueOn: "2026-04-01", repeat: every(1, "month"), noticeDays: 2 });
    const since = h.now;
    expect(h.item("Filtri")).toMatchObject({ dueOn: "2026-04-01", repeat: every(1, "month"), noticeDays: 2, reminderSince: since });
    const archived = h.step({ type: "setState", itemId: h.id("Filtri"), state: "catalog" });
    expect(h.item("Filtri")).toMatchObject({ dueOn: null, repeat: null, noticeDays: 0, reminderSince: since });
    h.undo(archived);
    expect(h.item("Filtri")).toMatchObject({ state: "reminder", dueOn: "2026-04-01", repeat: every(1, "month"), noticeDays: 2, reminderSince: since });
    // Quick add leaves memo too.
    h.step({ type: "add", text: "Filtri" });
    expect(h.item("Filtri")).toMatchObject({ state: "needed", dueOn: null, repeat: null, noticeDays: 0 });
  });

  test("clearing the date clears the repetition and the notice", () => {
    const h = household("Filtri");
    h.memo("Filtri", { dueOn: "2026-04-01", repeat: every(1, "month", "due"), noticeDays: 2 });
    h.edit("Filtri", { dueOn: null });
    expect(h.item("Filtri")).toMatchObject({ dueOn: null, repeat: null, noticeDays: 0 });
  });

  test("the anchor follows the date and the repetition counted from the due day", () => {
    const h = household("Filtri");
    h.memo("Filtri", { dueOn: "2026-01-31", repeat: every(1, "month", "due") });
    expect(h.item("Filtri").repeat).toEqual({ ...every(1, "month", "due"), anchor: "2026-01-31" });
    h.check("Filtri", "2026-01-31");
    expect(h.item("Filtri")).toMatchObject({ dueOn: "2026-02-28", repeat: { anchor: "2026-01-31" } });
    // The same repetition again, a passed-back anchor included, or the notice alone: the series stays.
    expect(h.edit("Filtri", { repeat: every(1, "month", "due") })).toEqual([]);
    expect(h.edit("Filtri", { repeat: { ...every(1, "month", "due"), anchor: "2020-01-01" } })).toEqual([]);
    h.edit("Filtri", { noticeDays: 3 });
    h.check("Filtri", "2026-02-27");
    expect(h.item("Filtri").dueOn).toBe("2026-03-31");
    h.edit("Filtri", { repeat: every(2, "month", "due") });
    expect(h.item("Filtri").repeat).toEqual({ ...every(2, "month", "due"), anchor: "2026-03-31" });
    h.edit("Filtri", { dueOn: "2026-04-15" });
    expect(h.item("Filtri").repeat).toEqual({ ...every(2, "month", "due"), anchor: "2026-04-15" });
    h.edit("Filtri", { repeat: { ...h.item("Filtri").repeat!, from: "done" } });
    expect(h.item("Filtri").repeat).toEqual(every(2, "month"));
  });

  test("a stale schedule left by an old app goes when the item becomes a memo again", () => {
    const h = household("Filtri");
    h.memo("Filtri", { dueOn: "2026-04-01", repeat: every(1, "month", "due"), noticeDays: 2 });
    // An old app checks it: only the state changes.
    const old: DomainEvent = { id: "old", entity: "item", entityId: h.id("Filtri"), field: "state", value: "catalog", prev: "reminder", at: 5000, clientId: "old" };
    const stale = h.state.with([old]);
    const item = stale.items.get(h.id("Filtri"))!;
    expect(item).toMatchObject({ state: "catalog", dueOn: "2026-04-01" });
    const become = (fields: Partial<ItemFields>) => {
      const events = plan(stale, { type: "editItem", itemId: item.id, fields: { state: "reminder", ...fields } }, ctx(6000, "2026-03-10"));
      expect(new Set(events.map((e) => e.field)).size).toBe(events.length);
      return applyEvents(stale, events).items.get(item.id)!;
    };
    expect(become({})).toMatchObject({ dueOn: null, repeat: null, noticeDays: 0, reminderSince: 6000 });
    expect(become({ dueOn: "2026-04-01" })).toMatchObject({ dueOn: "2026-04-01", repeat: null, noticeDays: 0 });
    expect(become({ dueOn: "2026-04-01", repeat: every(1, "month", "due"), noticeDays: 2 })).toMatchObject({
      dueOn: "2026-04-01",
      repeat: { ...every(1, "month", "due"), anchor: "2026-04-01" },
      noticeDays: 2,
    });
  });

  test("events without the new fields: the age is the time of the state event", () => {
    const old = (field: "name" | "state", value: string, at: number) =>
      ({ id: `${field}-${at}`, entity: "item", entityId: "i1", field, value, at, clientId: "old" }) as DomainEvent;
    const memo = project([old("name", "Filtri", 1), old("state", "reminder", 70)]).items.get("i1")!;
    expect(memo).toMatchObject({ dueOn: null, repeat: null, noticeDays: 0, doneOn: null, reminderSince: 70 });
  });
});

describe("saveItem", () => {
  const fieldsOf = ({ name, quantity, unit, state, threshold, note, dueOn, repeat, noticeDays, track, expiresOn, expiryNoticeDays, stock, stockMin }: Item): SheetFields =>
    ({ name, quantity, unit, state, threshold, note, dueOn, repeat, noticeDays, track, expiresOn, expiryNoticeDays, stock, stockMin });
  const save = (opened: Item, changes: Partial<SheetFields>): Intent => ({
    type: "saveItem",
    itemId: opened.id,
    opened: fieldsOf(opened),
    fields: { ...fieldsOf(opened), ...changes },
    places: [],
  });

  test("the age of a new memo is the real time, and undo takes it all back", () => {
    const h = household("Filtri");
    const before = h.item("Filtri");
    const events = h.step(save(before, { state: "reminder", dueOn: "2026-04-01", repeat: every(1, "month", "due") }));
    expect(h.item("Filtri")).toMatchObject({ reminderSince: h.now, repeat: { anchor: "2026-04-01" } });
    expect(events.find((e) => e.field === "reminderSince")).toMatchObject({ value: h.now, at: h.now });
    h.undo(events);
    expect(h.item("Filtri")).toEqual({ ...before, reminderSince: expect.any(Number) as unknown as number });
  });

  test("one changed field combines with a change made meanwhile", () => {
    const h = household("Filtri");
    h.memo("Filtri", { dueOn: "2026-04-01", repeat: every(1, "month", "due") });
    const opened = h.item("Filtri");
    h.edit("Filtri", { repeat: every(2, "month", "due") });
    const events = h.step(save(opened, { dueOn: "2026-05-01" }));
    expect(events.map((e) => e.field).sort()).toEqual(["dueOn", "repeat"]);
    expect(h.item("Filtri")).toMatchObject({ dueOn: "2026-05-01", repeat: { ...every(2, "month", "due"), anchor: "2026-05-01" } });
  });

  test("an equal repetition is not a change", () => {
    const h = household("Filtri");
    h.memo("Filtri", { dueOn: "2026-04-01", repeat: every(1, "month", "due") });
    const opened = h.item("Filtri");
    expect(h.step(save(opened, { repeat: every(1, "month", "due") }))).toEqual([]);
  });

  test("a memo moved away meanwhile takes no schedule", () => {
    const h = household("Filtri");
    h.memo("Filtri", { dueOn: "2026-04-01" });
    const opened = h.item("Filtri");
    h.step({ type: "setState", itemId: opened.id, state: "catalog" });
    expect(h.step(save(opened, { dueOn: "2026-05-01", note: "Cantina" })).map((e) => e.field)).toEqual(["note"]);
  });
});

describe("check and undo", () => {
  test("a repeating memo stays, moves on and comes back on top", () => {
    const h = household("Filtri", "Caldaia", "Piante");
    for (const name of ["Caldaia", "Piante"]) h.memo(name);
    h.memo("Filtri", { dueOn: "2026-03-10", repeat: every(10, "day") });
    h.edit("Filtri", { quantity: "2" });
    h.step({ type: "moveHome", itemId: h.id("Piante"), to: 0 });
    const before = h.item("Filtri");

    const events = h.check("Filtri", "2026-03-12");
    expect(h.item("Filtri")).toMatchObject({ state: "reminder", doneOn: "2026-03-12", dueOn: "2026-03-22", quantity: "2", repeat: every(10, "day") });
    expect(h.item("Filtri").homeOrder).toBeLessThan(h.item("Piante").homeOrder!);
    expect(events.map((e) => e.field).sort()).toEqual(["doneOn", "dueOn", "homeOrder"]);
    expect(memoView(h.state, "2026-03-22").due[0]!.item.name).toBe("Filtri");

    h.undo(events);
    expect(h.item("Filtri")).toEqual(before);
  });

  test("undoing the second check goes back to the first", () => {
    const h = household("Filtri");
    h.memo("Filtri", { dueOn: "2026-01-31", repeat: every(1, "month", "due"), noticeDays: 2 });
    h.check("Filtri", "2026-01-31");
    const first = h.item("Filtri");
    h.undo(h.check("Filtri", "2026-02-28"));
    expect(h.item("Filtri")).toEqual(first);
  });

  test("a check on the same day writes doneOn again", () => {
    const h = household("Filtri");
    h.memo("Filtri", { dueOn: "2026-03-10", repeat: every(10, "day") });
    h.check("Filtri", "2026-03-10");
    expect(h.check("Filtri", "2026-03-10").map((e) => e.field)).toEqual(["doneOn"]);
  });

  test("a repeating memo that lost its date is due and restarts from the check", () => {
    const h = household("Filtri");
    h.memo("Filtri", { dueOn: "2026-04-01", repeat: every(10, "day", "due") });
    const lost = h.state.with([{ id: "lost", entity: "item", entityId: h.id("Filtri"), field: "dueOn", value: null, at: 5000, clientId: "b" }]);
    expect(memoView(lost, "2026-03-10").due.map((r) => r.item.name)).toEqual(["Filtri"]);
    const events = plan(lost, { type: "check", itemId: h.id("Filtri") }, ctx(6000, "2026-03-10"));
    expect(applyEvents(lost, events).items.get(h.id("Filtri"))!.dueOn).toBe("2026-03-20");
  });

  test("any other memo goes to the catalog with no date, and undo keeps its age", () => {
    const h = household("Sarto 2");
    h.memo("Sarto", { dueOn: "2026-03-09", noticeDays: 4 });
    const before = h.item("Sarto");
    const events = h.check("Sarto", "2026-03-10");
    expect(h.item("Sarto")).toMatchObject({ state: "catalog", dueOn: null, noticeDays: 0, doneOn: null });
    h.undo(events);
    expect(h.item("Sarto")).toEqual(before);
  });

  test("a memo from an old log keeps its age through a check and its undo", () => {
    const old = (field: string, value: string, at: number) =>
      ({ id: `${field}-${at}`, entity: "item", entityId: "i1", field, value, at, clientId: "old" }) as DomainEvent;
    const state = project([old("name", "Sarto", 1), old("state", "reminder", 70)]);
    const events = plan(state, { type: "check", itemId: "i1" }, ctx(100, "2026-03-10"));
    const checked = applyEvents(state, events);
    const undone = applyEvents(checked, plan(checked, { type: "undo", events }, ctx(101, "2026-03-10")));
    expect(undone.items.get("i1")).toEqual(state.items.get("i1")!);
  });

  test("events arrive in any order", () => {
    const h = household("Filtri");
    h.memo("Filtri", { dueOn: "2026-03-10", repeat: every(10, "day") });
    h.undo(h.check("Filtri", "2026-03-10"));
    h.check("Filtri", "2026-03-11");
    expect(project([...h.log].reverse()).items.get(h.id("Filtri"))).toEqual(h.item("Filtri"));
  });
});

describe("views", () => {
  const names = (rows: { item: Item }[]) => rows.map((r) => r.item.name);

  test("due and upcoming, with the notice", () => {
    const h = household("Antifurto", "Bollo", "Caldaia", "Divano", "Estintore");
    h.memo("Antifurto");
    h.memo("Bollo", { dueOn: "2026-04-10", noticeDays: 7 });
    h.memo("Caldaia", { dueOn: "2026-03-01" });
    h.memo("Divano", { dueOn: "2026-03-10" });
    h.memo("Estintore", { dueOn: "2026-03-20" });
    const view = memoView(h.state, "2026-03-10");
    expect(names(view.due)).toEqual(["Caldaia", "Divano", "Antifurto"]);
    expect(names(view.upcoming)).toEqual(["Estintore", "Bollo"]);
    expect(names(memoView(h.state, "2026-04-02").due)).not.toContain("Bollo");
    expect(names(memoView(h.state, "2026-04-03").due)).toContain("Bollo");
    const home = homeView(h.state, "2026-03-10");
    expect([names(home.reminders), names(home.upcoming)]).toEqual([names(view.due), names(view.upcoming)]);
  });

  test("moveHome moves among the memos to do only", () => {
    const h = household("Antifurto", "Bollo", "Caldaia");
    h.memo("Antifurto");
    h.memo("Bollo", { dueOn: "2026-06-01" });
    h.memo("Caldaia");
    expect(h.step({ type: "moveHome", itemId: h.id("Bollo"), to: 0 })).toEqual([]);
    h.step({ type: "moveHome", itemId: h.id("Caldaia"), to: 0 });
    expect(names(homeView(h.state, "2026-03-10").reminders)).toEqual(["Caldaia", "Antifurto"]);
    expect(() => h.step({ type: "moveHome", itemId: h.id("Caldaia"), to: 2 })).toThrow(DomainError);
  });

  test("at its place a repeating memo shows only when due", () => {
    const h = household("Antifurto", "Bollo", "Caldaia");
    const place = h.step({ type: "addPlace", name: "Store A" })[0]!.entityId;
    h.memo("Antifurto", { placeId: place });
    h.memo("Bollo", { placeId: place, dueOn: "2026-06-01" });
    h.memo("Caldaia", { placeId: place, dueOn: "2026-06-01", repeat: every(1, "year") });
    expect(names(storeView(h.state, place, "2026-03-10").reminders)).toEqual(["Bollo", "Antifurto"]);
    expect(names(storeView(h.state, place, "2026-06-01").reminders)).toEqual(["Bollo", "Caldaia", "Antifurto"]);
  });
});

describe("shared cart of a repeating memo", () => {
  function setup() {
    const h = household("Filtri");
    const a = h.step({ type: "addPlace", name: "Store A" })[0]!.entityId;
    h.memo("Filtri", { placeId: a, dueOn: "2026-03-10", repeat: every(10, "day") });
    const check = (today: string) => h.step({ type: "checkAt", itemId: h.id("Filtri"), placeId: a, index: 0 }, today);
    const cart = (log: readonly DomainEvent[] = h.log) => cartView(h.state, log, a, h.now);
    return { h, a, check, cart };
  }

  test("a check puts it in the cart, and putting it back restores it", () => {
    const { h, check, cart } = setup();
    const before = h.item("Filtri");
    check("2026-03-10");
    expect(cart().map((r) => r.item.name)).toEqual(["Filtri"]);
    expect(cart([...h.log].reverse()).map((r) => r.item.name)).toEqual(["Filtri"]);
    expect(cart()[0]!.events.map((e) => e.field).sort()).toEqual(["checkPlace", "doneOn", "dueOn", "homeOrder", "weight"]);
    h.undo(cart()[0]!.events);
    expect(h.item("Filtri")).toEqual(before);
    expect(h.state.routes.size).toBe(0);
    expect(cart()).toEqual([]);
    expect(cart([...h.log].reverse())).toEqual([]);
  });

  test("undoing a second check in the same place does not count as a check", () => {
    const { h, check, cart } = setup();
    check("2026-03-10");
    const first = h.item("Filtri");
    h.undo(check("2026-03-20"));
    expect(h.item("Filtri")).toEqual(first);
    expect(cart()).toEqual([]);
    check("2026-03-20");
    h.undo(cart()[0]!.events);
    expect(h.item("Filtri")).toEqual(first);
    expect(cart()).toEqual([]);
  });

  test("checked at home it is not in the cart; archived after a check it leaves it", () => {
    const { h, check, cart } = setup();
    h.check("Filtri", "2026-03-10");
    expect(cart()).toEqual([]);
    check("2026-03-20");
    h.step({ type: "setState", itemId: h.id("Filtri"), state: "catalog" });
    expect(cart()).toEqual([]);
  });
});

describe("the text of a memo", () => {
  test("a trailing repetition is read, counted from the day it is done", () => {
    const table: [string, string, number, Repeat["unit"]][] = [
      ["Pulire i filtri ogni 3 mesi", "Pulire i filtri", 3, "month"],
      ["Annaffiare ogni giorno", "Annaffiare", 1, "day"],
      ["Spazzare ogni settimana", "Spazzare", 1, "week"],
      ["Bollette ogni mese", "Bollette", 1, "month"],
      ["Revisione ogni anno", "Revisione", 1, "year"],
      ["  Filtri   OGNI  2   Settimane ", "Filtri", 2, "week"],
      ["Filtri ogni 1 mesi", "Filtri", 1, "month"],
      ["Filtri ogni 3 mese", "Filtri", 3, "month"],
      ["Filtri ogni 365 giorni", "Filtri", 365, "day"],
      ["Filtri ogni due mesi", "Filtri", 2, "month"],
      ["Filtri ogni Dieci anni", "Filtri", 10, "year"],
      ["Chiamare interno 3 ogni 2 anni", "Chiamare interno 3", 2, "year"],
    ];
    for (const [text, name, count, unit] of table) expect(parseMemoEntry(text)).toEqual({ name, repeat: every(count, unit) });
  });

  test("anything else stays in the name, numbers and max X too", () => {
    for (const text of [
      "Chiamare interno 3",
      "Vite x2",
      "Olio max 9 €/l",
      "Filtri ogni 0 giorni",
      "Filtri ogni 400 giorni",
      "Filtri ogni tanto",
      "Filtri ogni mesi",
      "Filtri ogni 3",
      "Filtri ogni 1,5 mesi",
      "Filtri ogni undici mesi",
      "Filtri ogni mese in cantina",
      "Filtriogni mese",
      "ogni mese",
      "ogni 3 mesi",
    ]) {
      expect(parseMemoEntry(text)).toEqual({ name: text, repeat: null });
    }
  });
});

describe("quick add of a memo", () => {
  const addMemo = (h: ReturnType<typeof household>, text: string, today?: string) => h.step({ type: "add", text, as: "reminder" }, today);

  test("a typed repetition keeps the due day as the start of a memo that counts from it", () => {
    const h = household("Affitto");
    h.memo("Affitto", { dueOn: "2026-03-31", repeat: every(1, "month", "due") });
    addMemo(h, "Affitto ogni 2 mesi", "2026-03-10");
    expect(h.item("Affitto")).toMatchObject({ dueOn: "2026-05-10", repeat: { ...every(2, "month", "due"), anchor: "2026-05-10" } });
  });
  const scheduleOf = ({ state, dueOn, repeat, noticeDays }: Item) => ({ state, dueOn, repeat, noticeDays });
  const quarterly = { state: "reminder" as const, dueOn: "2026-06-10", repeat: every(3, "month"), noticeDays: 0 };
  const noSchedule = { state: "reminder" as const, dueOn: null, repeat: null, noticeDays: 0 };

  test("a new name makes a memo, one interval away when it repeats", () => {
    const h = household();
    addMemo(h, "Pulire i filtri ogni 3 mesi");
    addMemo(h, "Chiamare interno 3");
    expect(scheduleOf(h.item("Pulire i filtri"))).toEqual(quarterly);
    expect(h.item("Pulire i filtri")).toMatchObject({ unit: "piece", quantity: null, threshold: null, note: "", reminderSince: expect.any(Number) });
    expect(scheduleOf(h.item("Chiamare interno 3"))).toEqual(noSchedule);
    expect(h.item("Chiamare interno 3").quantity).toBeNull();
    expect(memoView(h.state, "2026-03-10").upcoming.map((r) => r.item.name)).toEqual(["Pulire i filtri"]);
  });

  test("an item of that name becomes the memo, from the catalog, the list and the watchlist", () => {
    const h = household("Filtri", "Orlo", "Bollo");
    h.step({ type: "setState", itemId: h.id("Filtri"), state: "catalog" });
    h.edit("Bollo", { state: "watchlist" });
    for (const text of ["filtri ogni 3 mesi", "Orlo", "BOLLO ogni 3 mesi"]) {
      const events = addMemo(h, text);
      expect(new Set(events.map((e) => e.field)).size).toBe(events.length);
    }
    expect(h.state.items.size).toBe(3);
    expect(scheduleOf(h.item("Filtri"))).toEqual(quarterly);
    expect(scheduleOf(h.item("Orlo"))).toEqual(noSchedule);
    expect(scheduleOf(h.item("Bollo"))).toEqual(quarterly);
  });

  test("a schedule left on a catalog item is dropped", () => {
    const h = household("Filtri", "Orlo");
    for (const name of ["Filtri", "Orlo"]) {
      h.step({ type: "setState", itemId: h.id(name), state: "catalog" });
      const stale = (field: "dueOn" | "noticeDays", value: unknown) => ({ id: `stale-${name}-${field}`, entity: "item" as const, entityId: h.id(name), field, value, at: h.now, clientId: "old" }) as DomainEvent;
      h.log.push(stale("dueOn", "2020-01-01"), stale("noticeDays", 3));
    }
    let state = project(h.log);
    for (const text of ["Filtri ogni 3 mesi", "Orlo"]) state = applyEvents(state, plan(state, { type: "add", text, as: "reminder" }, ctx(h.now + 1, "2026-03-10")));
    expect([...state.items.values()].map(scheduleOf)).toEqual([quarterly, noSchedule]);
  });

  test("on a memo a repetition replaces date and repetition, keeping a notice still shorter; without one nothing changes", () => {
    const h = household("Filtri");
    h.memo("Filtri", { dueOn: "2026-12-01", repeat: every(1, "year", "due"), noticeDays: 30 });
    expect(addMemo(h, "Filtri")).toEqual([]);
    addMemo(h, "Filtri ogni 3 mesi");
    const repeat = { ...every(3, "month", "due"), anchor: quarterly.dueOn };
    expect(scheduleOf(h.item("Filtri"))).toEqual({ ...quarterly, repeat, noticeDays: 30 });
    expect(addMemo(h, "Filtri ogni 3 mesi")).toEqual([]);
    addMemo(h, "Filtri ogni 2 settimane");
    expect(scheduleOf(h.item("Filtri"))).toEqual({ state: "reminder", dueOn: "2026-03-24", repeat: { ...every(2, "week", "due"), anchor: "2026-03-24" }, noticeDays: 0 });
  });

  test("undo of a new memo leaves it in the catalog with no schedule", () => {
    const h = household();
    const events = addMemo(h, "Pulire i filtri ogni 3 mesi");
    const made = h.item("Pulire i filtri");
    h.undo(events);
    expect(h.item("Pulire i filtri")).toEqual({ ...made, state: "catalog", dueOn: null, repeat: null });
    expect(memoView(h.state, "2030-01-01")).toEqual({ due: [], upcoming: [] });
  });

  test("undo of the other cases brings the item back as it was", () => {
    const h = household("Filtri", "Orlo", "Bollo");
    h.edit("Orlo", { quantity: "2" });
    h.memo("Bollo", { dueOn: "2026-12-01", repeat: every(1, "year", "due"), noticeDays: 30 });
    h.step({ type: "setState", itemId: h.id("Filtri"), state: "catalog" });
    for (const [name, text] of [["Filtri", "Filtri ogni 3 mesi"], ["Orlo", "Orlo"], ["Bollo", "Bollo ogni mese"]] as const) {
      const before = h.item(name);
      h.undo(addMemo(h, text));
      // The age written when it became a memo stays, unused outside the memos.
      expect(h.item(name)).toEqual({ ...before, reminderSince: expect.anything() as never, ...(before.state === "reminder" && { reminderSince: before.reminderSince }) });
    }
  });

  test("an empty or over-long name is refused", () => {
    const h = household();
    expect(() => addMemo(h, "   ")).toThrow(DomainError);
    expect(() => addMemo(h, `${"a".repeat(501)} ogni mese`)).toThrow(DomainError);
  });
});
