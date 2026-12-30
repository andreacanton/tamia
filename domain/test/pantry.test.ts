import { describe, expect, test } from "bun:test";
import {
  DomainError,
  DomainState,
  PUT_AWAY_MS,
  applyEvents,
  lotsOf,
  nextExpiry,
  cartView,
  offersRebuy,
  parseLotKey,
  piecesLeft,
  pantryView,
  plan,
  project,
  putAwayView,
  readBoughtLots,
  validateEvent,
  type DomainEvent,
  type Intent,
  type Item,
  type ItemEdit,
  type Lot,
  type SheetFields,
} from "../src/index.ts";

const TODAY = "2026-03-10";
let n = 0;
const ctx = (now: number, clientId = "phone-a", today = TODAY) => ({ now, today, clientId, newId: () => `id-${String(++n).padStart(6, "0")}` });

/** What is at home as `{ day: pieces }`, "" for no date. */
type Home = Record<string, number>;
const lots = (home: Home): Lot[] => Object.entries(home).map(([day, pieces]) => ({ expiresOn: day || null, pieces }));
const homeOf = (item: Item): Home => Object.fromEntries(lotsOf(item).map((l) => [l.expiresOn ?? "", l.pieces]));

/** A household with a clock: each step plans on the current state and keeps the events. */
function household(...names: string[]) {
  let state = DomainState.empty;
  const log: DomainEvent[] = [];
  let now = 1000;
  const step = (intent: Intent) => {
    const events = plan(state, intent, ctx(++now));
    for (const e of events) expect(validateEvent(e)).toHaveProperty("event");
    state = applyEvents(state, events);
    log.push(...events);
    return events;
  };
  const id = (name: string) => [...state.items.values()].find((i) => i.name === name)!.id;
  const item = (name: string): Item => state.items.get(id(name))!;
  const edit = (name: string, fields: ItemEdit) => step({ type: "editItem", itemId: id(name), fields });
  const check = (name: string) => step({ type: "check", itemId: id(name) });
  const undo = (events: DomainEvent[]) => step({ type: "undo", events });
  const putAway = (name: string, ...what: { expiresOn?: string; pieces?: number }[]) => step({ type: "putAway", itemId: id(name), lots: what });
  /** From the first lot, or that of the day given. */
  const consume = (...what: [string, number, string?][]) =>
    step({ type: "consume", items: what.map(([name, pieces, day = nextExpiry(item(name))]) => ({ itemId: id(name), expiresOn: day || null, pieces })) });
  const refused = (intent: Intent, message: string) => expect(() => plan(state, intent, ctx(now + 1))).toThrow(new DomainError(message));
  for (const name of names) step({ type: "add", text: name });
  const store = step({ type: "addPlace", name: "Store A" })[0]!.entityId;
  const checkAt = (name: string) => step({ type: "checkAt", itemId: id(name), placeId: store, index: 0 });
  const cart = () => cartView(state, log, store, now).map((r) => r.item.name);
  return {
    step,
    id,
    item,
    home: (name: string) => homeOf(item(name)),
    edit,
    check,
    checkAt,
    undo,
    putAway,
    consume,
    refused,
    cart,
    log,
    store,
    get state() {
      return state;
    },
    get now() {
      return now;
    },
  };
}

const PANTRY_DEFAULTS = {
  track: null,
  expiryNoticeDays: 3,
  stockMin: null,
  shelfDays: null,
  putAwayAt: null,
  boughtExpiry: null, boughtPieces: null,
  lots: [],
};

const names = (rows: { item: Item }[]) => rows.map((r) => r.item.name);
const sheetOf = (i: Item): SheetFields => {
  const { name, quantity, unit, state, threshold, note, dueOn, repeat, noticeDays, track, expiryNoticeDays, stockMin } = i;
  return { name, quantity, unit, state, threshold, note, dueOn, repeat, noticeDays, track, expiryNoticeDays, stockMin, lots: lotsOf(i) };
};

describe("fields", () => {
  test("defaults", () => {
    expect(household("Yogurt").item("Yogurt")).toMatchObject(PANTRY_DEFAULTS);
  });

  test("events accept the values in range and refuse the others", () => {
    const ok = (field: string, value: unknown) =>
      "event" in validateEvent({ id: "e1", entity: "item", entityId: "i1", field, value, at: 1, clientId: "a" });
    for (const [field, value] of [
      ["track", "both"],
      ["track", "none"],
      ["track", null],
      ["expiryNoticeDays", 0],
      ["stockMin", null],
      ["shelfDays", 1],
      ["shelfDays", 3650],
      ["putAwayAt", 5],
    ] as const) {
      expect([field, value, ok(field, value)]).toEqual([field, value, true]);
    }
    for (const [field, value] of [
      ["track", "all"],
      ["expiresOn", "2026-03-20"],
      ["stock", 1],
      ["expiryNoticeDays", null],
      ["expiryNoticeDays", 366],
      ["shelfDays", 0],
      ["shelfDays", 3651],
      ["putAwayAt", 0],
    ] as const) {
      expect([field, value, ok(field, value)]).toEqual([field, value, false]);
    }
  });
});

describe("lots", () => {
  test("an event sets the pieces of an item for one day, or for none", () => {
    const ok = (entityId: unknown, value: unknown) => "event" in validateEvent({ id: "e1", entity: "lot", entityId, field: "pieces", value, at: 1, clientId: "a" });
    for (const [key, value] of [["i1|2028-02-29", 0], ["i1|", 9999]] as const) expect([key, ok(key, value)]).toEqual([key, true]);
    for (const [key, value] of [["i1|2026-03-20", -1], ["i1|2026-03-20", 1.5], ["i1|", 10000], ["i1|", null]] as const) expect([key, ok(key, value)]).toEqual([key, false]);
    for (const key of ["i1", "|2026-03-20", "i1|2026-02-30", "i1|domani", "", 7, `${"x".repeat(101)}|`]) expect([key, ok(key, 1)]).toEqual([key, false]);
    expect(parseLotKey("a|b|2026-03-20")).toEqual({ itemId: "a|b", expiresOn: "2026-03-20" });
  });

  test("three yogurts with three dates, each consumed on its own", () => {
    const h = household("Yogurt");
    h.putAway("Yogurt", { expiresOn: "2026-03-25", pieces: 1 }, { expiresOn: "2026-03-12", pieces: 1 }, { expiresOn: "2026-03-18", pieces: 1 });
    expect(h.home("Yogurt")).toEqual({ "2026-03-12": 1, "2026-03-18": 1, "2026-03-25": 1 });
    // The next proposal is the shortest of the three.
    expect(h.item("Yogurt")).toMatchObject({ track: "both", shelfDays: 2 });
    const view = pantryView(h.state, TODAY);
    expect(view.toConsume.map((r) => [r.expiresOn, r.stock])).toEqual([["2026-03-12", 1]]);
    expect(view.later.map((r) => [r.expiresOn, r.stock])).toEqual([["2026-03-18", 1], ["2026-03-25", 1]]);
    expect(new Set([...view.toConsume, ...view.later].map((r) => r.key)).size).toBe(3);
    // The one that was eaten goes, not the nearest.
    const eaten = h.consume(["Yogurt", 1, "2026-03-18"]);
    expect(h.home("Yogurt")).toEqual({ "2026-03-12": 1, "2026-03-25": 1 });
    h.consume(["Yogurt", 1]);
    expect(nextExpiry(h.item("Yogurt"))).toBe("2026-03-25");
    expect(piecesLeft(h.item("Yogurt"))).toBe(1);
    h.undo(eaten);
    expect(h.home("Yogurt")).toEqual({ "2026-03-18": 1, "2026-03-25": 1 });
  });

  test("not counted, each date is one pack", () => {
    const h = household("Latte");
    h.putAway("Latte", { expiresOn: "2026-03-15" }, { expiresOn: "2026-03-30" });
    h.putAway("Latte", { expiresOn: "2026-03-15" });
    expect(h.home("Latte")).toEqual({ "2026-03-15": 1, "2026-03-30": 1 });
    expect(pantryView(h.state, TODAY).later.map((r) => r.stock)).toEqual([null, null]);
    h.consume(["Latte", 1]);
    expect(h.home("Latte")).toEqual({ "2026-03-30": 1 });
  });

  test("the pieces of one item from two dates go in one batch", () => {
    const h = household("Yogurt");
    h.putAway("Yogurt", { expiresOn: "2026-03-12", pieces: 2 }, { expiresOn: "2026-03-18", pieces: 2 });
    const events = h.consume(["Yogurt", 2, "2026-03-12"], ["Yogurt", 1, "2026-03-18"]);
    expect(events).toHaveLength(2);
    expect(h.home("Yogurt")).toEqual({ "2026-03-18": 1 });
  });

  test("buying again is offered by the total, on the first row only", () => {
    const h = household("Yogurt");
    h.edit("Yogurt", { track: "both", stockMin: 2, state: "catalog", lots: lots({ "2026-03-12": 1, "2026-03-18": 1, "2026-03-25": 1 }) });
    const offers = () => {
      const v = pantryView(h.state, TODAY);
      return [...v.toConsume, ...v.stock, ...v.later].map((r) => r.offersRebuy);
    };
    expect(offers()).toEqual([false, false, false]);
    h.consume(["Yogurt", 1]);
    expect(offers()).toEqual([true, false]);
  });

  test("two phones putting away different dates offline keep both", () => {
    const h = household("Yogurt");
    h.putAway("Yogurt", { expiresOn: "2026-03-12", pieces: 1 });
    const put = (day: string): Intent => ({ type: "putAway", itemId: h.id("Yogurt"), lots: [{ expiresOn: day, pieces: 2 }] });
    const a = plan(h.state, put("2026-03-18"), ctx(h.now + 1, "phone-a"));
    const b = plan(h.state, put("2026-03-25"), ctx(h.now + 2, "phone-b"));
    for (const log of [[...h.log, ...a, ...b], [...b, ...a, ...h.log]]) {
      expect(homeOf(project(log).items.get(h.id("Yogurt"))!)).toEqual({ "2026-03-12": 1, "2026-03-18": 2, "2026-03-25": 2 });
    }
  });
});

describe("checking", () => {
  test("a needed item records its purchase, at home and in Store mode; archive and memos do not", () => {
    const h = household("Yogurt", "Latte", "Pane", "Filtri");
    h.edit("Filtri", { state: "reminder" });
    h.check("Yogurt");
    expect(h.item("Yogurt")).toMatchObject({ state: "catalog", boughtAt: h.now });
    const events = h.checkAt("Latte");
    expect(new Set(events.map((e) => e.at))).toEqual(new Set([h.now]));
    expect(h.item("Latte").boughtAt).toBe(h.now);
    h.step({ type: "setState", itemId: h.id("Pane"), state: "catalog" });
    h.check("Filtri");
    expect([h.item("Pane").boughtAt, h.item("Filtri").boughtAt]).toEqual([null, null]);
    expect(names(putAwayView(h.state, h.now))).toEqual(["Latte", "Yogurt"]);
  });

  test("the dates written at the shop wait on the item until it is put away, and a new purchase does not inherit them", () => {
    const h = household("Yogurt");
    h.checkAt("Yogurt");
    const set = (...lots: { expiresOn: string; pieces: number }[]) => h.step({ type: "setBoughtExpiry", itemId: h.id("Yogurt"), lots });
    // Two with one date, one with another; a day written twice is one date.
    set({ expiresOn: "2026-03-20", pieces: 1 }, { expiresOn: "2026-03-12", pieces: 1 }, { expiresOn: "2026-03-12", pieces: 1 });
    expect(h.item("Yogurt").boughtExpiry).toEqual([
      { expiresOn: "2026-03-12", pieces: 2 },
      { expiresOn: "2026-03-20", pieces: 1 },
    ]);
    h.refused({ type: "setBoughtExpiry", itemId: h.id("Yogurt"), lots: [{ expiresOn: "2026-13-40", pieces: 1 }] }, "La data di scadenza non è valida.");
    h.refused({ type: "setBoughtExpiry", itemId: h.id("Yogurt"), lots: [{ expiresOn: "2026-03-12", pieces: 0 }] }, "Il numero di pezzi non è valido.");
    h.refused({ type: "setBoughtExpiry", itemId: h.id("Yogurt"), lots: Array.from({ length: 13 }, (_, i) => ({ expiresOn: `2026-04-${String(i + 1).padStart(2, "0")}`, pieces: 1 })) }, "Troppe date: ne bastano poche.");
    set();
    expect(h.item("Yogurt").boughtExpiry).toBeNull();
    set({ expiresOn: "2026-03-12", pieces: 2 });
    h.putAway("Yogurt", { expiresOn: "2026-03-12", pieces: 2 });
    expect(h.item("Yogurt").boughtExpiry).toBeNull();
    h.edit("Yogurt", { state: "needed" });
    h.checkAt("Yogurt");
    set({ expiresOn: "2026-03-20", pieces: 1 });
    h.edit("Yogurt", { state: "needed" });
    h.checkAt("Yogurt");
    expect(h.item("Yogurt").boughtExpiry).toBeNull();
    expect(() => h.edit("Yogurt", { boughtExpiry: [{ expiresOn: "2026-03-12", pieces: 1 }] })).toThrow();
  });

  test("the count of the list is kept at the check, to start the pieces from, and goes with the purchase", () => {
    const h = household("Yogurt", "Pane");
    h.edit("Yogurt", { quantity: "3" });
    h.checkAt("Yogurt");
    expect(h.item("Yogurt")).toMatchObject({ quantity: null, boughtPieces: 3 });
    h.checkAt("Pane");
    expect(h.item("Pane").boughtPieces).toBeNull();
    h.putAway("Yogurt", { expiresOn: "2026-03-12", pieces: 3 });
    expect(h.item("Yogurt").boughtPieces).toBeNull();
  });

  test("a single day written by the earlier version is read as one piece", () => {
    expect(readBoughtLots("2026-03-12")).toEqual([{ expiresOn: "2026-03-12", pieces: 1 }]);
    expect(readBoughtLots(null)).toBeNull();
    for (const bad of ["ieri", [], [{ expiresOn: "2026-03-12", pieces: 0 }], [{ expiresOn: "2026-03-12", pieces: 1 }, { expiresOn: "2026-03-12", pieces: 1 }], 3]) expect(readBoughtLots(bad)).toBeUndefined();
  });

  test("put back and undo restore a first purchase to none and a later one to the earlier", () => {
    const h = household("Latte");
    h.checkAt("Latte");
    const first = h.item("Latte").boughtAt!;
    const rows = cartView(h.state, h.log, h.store, h.now);
    h.undo(rows[0]!.events);
    expect(h.item("Latte")).toMatchObject({ state: "needed", boughtAt: null });
    expect(h.cart()).toEqual([]);
    expect(putAwayView(h.state, h.now)).toEqual([]);

    h.check("Latte");
    const second = h.item("Latte").boughtAt!;
    expect(second).toBeGreaterThan(first);
    h.edit("Latte", { state: "needed" });
    h.undo(h.checkAt("Latte"));
    expect(h.item("Latte")).toMatchObject({ state: "needed", boughtAt: second });
    expect(h.cart()).toEqual([]);
  });

  test("moved by hand to the watchlist, a needed item checked in the store leaves the cart", () => {
    const h = household("Latte", "Olio");
    h.edit("Olio", { state: "watchlist" });
    h.checkAt("Latte");
    h.checkAt("Olio");
    expect(h.cart()).toEqual(["Olio", "Latte"]);
    const moved = h.edit("Latte", { state: "watchlist" });
    expect(h.cart()).toEqual(["Olio"]);
    // As for a re-add undone, the undo is not a Store mode check: it does not come back into the cart.
    h.undo(moved);
    expect(h.cart()).toEqual(["Olio"]);
    h.edit("Latte", { state: "watchlist" });
    h.checkAt("Latte");
    expect(h.cart()).toEqual(["Latte", "Olio"]);
  });
});

describe("consume", () => {
  test("takes pieces away down to none, keeping what is followed", () => {
    const h = household("Yogurt");
    h.edit("Yogurt", { track: "both", stockMin: 1, lots: lots({ "2026-03-12": 3 }) });
    h.consume(["Yogurt", 1]);
    expect(h.home("Yogurt")).toEqual({ "2026-03-12": 2 });
    h.consume(["Yogurt", 5]);
    expect(h.item("Yogurt")).toMatchObject({ lots: [], track: "both", stockMin: 1, state: "needed" });
    expect(piecesLeft(h.item("Yogurt"))).toBe(0);
    expect(h.consume(["Yogurt", 1])).toEqual([]);
  });

  test("an uncounted item loses its date and keeps the rest", () => {
    const h = household("Yogurt");
    h.putAway("Yogurt", { expiresOn: "2026-03-20" });
    h.consume(["Yogurt", 1]);
    expect(h.item("Yogurt")).toMatchObject({ lots: [], track: "expiry", shelfDays: 10 });
  });

  test("several items in one batch, undone together, also the first values ever", () => {
    const h = household("Yogurt", "Caffè");
    h.putAway("Yogurt", { expiresOn: "2026-03-12" });
    h.putAway("Caffè", { pieces: 2 });
    const before = [h.item("Yogurt"), h.item("Caffè")];
    const events = h.consume(["Yogurt", 1], ["Caffè", 1]);
    expect(new Set(events.map((e) => `${e.at} ${e.clientId}`)).size).toBe(1);
    expect([h.home("Yogurt"), h.home("Caffè")]).toEqual([{}, { "": 1 }]);
    h.undo(events);
    expect([h.item("Yogurt"), h.item("Caffè")]).toEqual(before);
  });

  test("refuses an empty list, a repeated item and less than one piece", () => {
    const h = household("Yogurt");
    const itemId = h.id("Yogurt");
    const consume = (items: { itemId: string; pieces: number }[]): Intent => ({ type: "consume", items: items.map((i) => ({ ...i, expiresOn: null })) });
    h.refused(consume([]), "Scegli cosa consumare.");
    h.refused(consume([{ itemId, pieces: 1 }, { itemId, pieces: 1 }]), "Lo stesso articolo è indicato due volte.");
    for (const pieces of [0, -1, 1.5]) h.refused(consume([{ itemId, pieces }]), "Il numero di pezzi non è valido.");
    h.refused(consume([{ itemId: "nope", pieces: 1 }]), "Articolo non trovato.");
  });
});

describe("putting away", () => {
  test("adds what it takes to what is followed", () => {
    const h = household("Yogurt", "Caffè", "Pane");
    h.putAway("Yogurt", { expiresOn: "2026-03-17" });
    expect(h.item("Yogurt")).toMatchObject({ track: "expiry", shelfDays: 7, putAwayAt: h.now });
    expect(h.home("Yogurt")).toEqual({ "2026-03-17": 1 });
    h.putAway("Yogurt", { pieces: 4 });
    expect(h.item("Yogurt")).toMatchObject({ track: "both", shelfDays: 7 });
    expect(h.home("Yogurt")).toEqual({ "2026-03-17": 1, "": 4 });
    h.putAway("Caffè", { pieces: 2 });
    h.putAway("Caffè", { pieces: 1 });
    expect(h.item("Caffè").track).toBe("count");
    expect(h.home("Caffè")).toEqual({ "": 3 });
    h.edit("Pane", { track: "none" });
    h.putAway("Pane", { expiresOn: "2026-03-11", pieces: 1 });
    expect(h.item("Pane")).toMatchObject({ track: "both", shelfDays: 1 });
    expect(h.home("Pane")).toEqual({ "2026-03-11": 1 });
  });

  test("the pieces of a day add up, those of other days stay", () => {
    const h = household("Yogurt");
    h.putAway("Yogurt", { expiresOn: "2026-03-15", pieces: 1 });
    // Counted already: a date alone is one piece.
    h.putAway("Yogurt", { expiresOn: "2026-03-30" });
    h.putAway("Yogurt", { expiresOn: "2026-03-15", pieces: 2 }, { expiresOn: "2026-03-15", pieces: 1 });
    expect(h.home("Yogurt")).toEqual({ "2026-03-15": 4, "2026-03-30": 1 });
  });

  test("a date that is not ahead leaves the days it lasted as they were", () => {
    const h = household("Yogurt");
    h.putAway("Yogurt", { expiresOn: TODAY });
    expect(h.item("Yogurt").shelfDays).toBeNull();
    h.putAway("Yogurt", { expiresOn: "2100-12-31" });
    expect(h.item("Yogurt").shelfDays).toBeNull();
  });

  test("refuses nothing to write and bad values", () => {
    const h = household("Yogurt");
    const itemId = h.id("Yogurt");
    for (const none of [[], [{}], [{ pieces: 1 }, {}]]) h.refused({ type: "putAway", itemId, lots: none }, "Scrivi la scadenza o quanti pezzi.");
    h.refused({ type: "putAway", itemId, lots: [{ pieces: 0 }] }, "Il numero di pezzi non è valido.");
    h.refused({ type: "putAway", itemId, lots: [{ pieces: 10000 }] }, "Il numero di pezzi è troppo alto (massimo 9999).");
    h.refused({ type: "putAway", itemId, lots: [{ pieces: 9999 }, { expiresOn: TODAY, pieces: 1 }] }, "Il numero di pezzi è troppo alto (massimo 9999).");
    h.refused({ type: "putAway", itemId, lots: [{ expiresOn: "2026-02-30" }] }, "La data di scadenza non è valida.");
    h.refused({ type: "putAway", itemId, lots: [{ expiresOn: "2101-01-01" }] }, "La data deve essere tra il 2000 e il 2100.");
  });

  test("skipping asks no more for this purchase, stopping for any; undo brings everything back", () => {
    const h = household("Yogurt", "Sacchetti");
    h.putAway("Sacchetti", { expiresOn: "2026-03-20", pieces: 2 });
    h.check("Yogurt");
    h.check("Sacchetti");
    const skipped = h.step({ type: "skipPutAway", itemId: h.id("Yogurt") });
    expect(h.item("Yogurt")).toMatchObject({ track: null, putAwayAt: h.now });
    const before = h.item("Sacchetti");
    const stopped = h.step({ type: "stopTracking", itemId: h.id("Sacchetti") });
    expect(h.item("Sacchetti")).toMatchObject({ track: "none", lots: [], shelfDays: 10, putAwayAt: h.now });
    expect(putAwayView(h.state, h.now)).toEqual([]);
    h.undo(stopped);
    expect(h.item("Sacchetti")).toEqual(before);
    h.undo(skipped);
    expect(h.item("Yogurt").putAwayAt).toBeNull();
    expect(names(putAwayView(h.state, h.now))).toEqual(["Sacchetti", "Yogurt"]);

    h.step({ type: "stopTracking", itemId: h.id("Sacchetti") });
    h.edit("Sacchetti", { state: "needed" });
    h.check("Sacchetti");
    expect(names(putAwayView(h.state, h.now))).toEqual(["Yogurt"]);
  });

  test("undo of a first put away restores every default", () => {
    const h = household("Yogurt");
    h.undo(h.putAway("Yogurt", { expiresOn: "2026-03-20", pieces: 2 }));
    expect(h.item("Yogurt")).toMatchObject(PANTRY_DEFAULTS);
    h.undo(h.edit("Yogurt", { track: "both", stockMin: 2, expiryNoticeDays: 5, lots: lots({ "2026-03-20": 1 }) }));
    expect(h.item("Yogurt")).toMatchObject(PANTRY_DEFAULTS);
  });
});

test("a purchase from a phone with its clock ahead is dealt with at once", () => {
  const h = household("Latte");
  const itemId = h.id("Latte");
  const ahead = applyEvents(h.state, plan(h.state, { type: "check", itemId }, ctx(h.now + 60_000, "phone-b")));
  const intents: Intent[] = [{ type: "putAway", itemId, lots: [{ pieces: 1 }] }, { type: "skipPutAway", itemId }, { type: "stopTracking", itemId }];
  for (const intent of intents) {
    const done = applyEvents(ahead, plan(ahead, intent, ctx(h.now + 1)));
    expect(putAwayView(ahead, h.now + 1)).toHaveLength(1);
    expect(putAwayView(done, h.now + 1)).toEqual([]);
  }
});

describe("putAwayView", () => {
  test("lasts 7 days from the purchase, newest first then by name, with the days it lasted", () => {
    const h = household("Burro", "Arance");
    h.putAway("Burro", { expiresOn: "2026-03-20" });
    h.check("Burro");
    const at = h.now;
    expect(putAwayView(h.state, at + PUT_AWAY_MS)).toEqual([{ item: h.item("Burro"), boughtAt: at, suggestedDays: 10 }]);
    expect(putAwayView(h.state, at + PUT_AWAY_MS + 1)).toEqual([]);
    const tie = applyEvents(h.state, [{ id: "tie", entity: "item", entityId: h.id("Arance"), field: "boughtAt", value: at, at, clientId: "z" }]);
    // Still needed: not asked.
    expect(names(putAwayView(tie, at))).toEqual(["Burro"]);
    const home = applyEvents(tie, [{ id: "tie2", entity: "item", entityId: h.id("Arance"), field: "state", value: "catalog", at, clientId: "z" }]);
    expect(names(putAwayView(home, at))).toEqual(["Arance", "Burro"]);
  });

  test("a watchlist purchase is asked, one back to buy or become a memo is not", () => {
    const h = household("Olio");
    h.edit("Olio", { state: "watchlist" });
    h.check("Olio");
    expect(names(putAwayView(h.state, h.now))).toEqual(["Olio"]);
    for (const state of ["needed", "reminder"] as const) {
      const events = h.edit("Olio", { state });
      expect(putAwayView(h.state, h.now)).toEqual([]);
      h.undo(events);
    }
  });
});

describe("editItem", () => {
  test("refuses values that do not fit, in Italian", () => {
    const h = household("Yogurt");
    const refused = (fields: Record<string, unknown>, message: string) => h.refused({ type: "editItem", itemId: h.id("Yogurt"), fields }, message);
    refused({ track: "all" }, "La scelta di cosa seguire non è valida.");
    refused({ track: "expiry", lots: lots({ "2026-02-30": 1 }) }, "La data di scadenza non è valida.");
    refused({ track: "expiry", lots: lots({ "1999-12-31": 1 }) }, "La data deve essere tra il 2000 e il 2100.");
    refused({ expiryNoticeDays: -1 }, "Il preavviso non è valido.");
    refused({ track: "count", lots: lots({ "": 10000 }) }, "Il numero di pezzi non è valido.");
    refused({ track: "count", stockMin: -1 }, "La soglia dei pezzi non è valida.");
    refused({ lots: lots({ "2026-03-20": 1 }) }, "Per una scadenza va scelto di seguire la scadenza.");
    refused({ track: "count", lots: lots({ "2026-03-20": 1 }) }, "Per una scadenza va scelto di seguire la scadenza.");
    refused({ track: "both", lots: lots({ "2026-03-20": 9999, "": 1 }) }, "Il numero di pezzi è troppo alto (massimo 9999).");
    refused({ lots: lots({ "": 1 }) }, "Per contare i pezzi va scelto di seguire la quantità.");
    refused({ track: "expiry", stockMin: 1 }, "Per contare i pezzi va scelto di seguire la quantità.");
    refused({ shelfDays: 3 }, "Questo dato si scrive solo mettendo via la spesa.");
    refused({ putAwayAt: 3 }, "Questo dato si scrive solo mettendo via la spesa.");
  });

  test("a new choice turns the lots into what it can hold; threshold, notice and days lasted stay", () => {
    const h = household("Yogurt");
    h.putAway("Yogurt", { expiresOn: "2026-03-20", pieces: 2 }, { expiresOn: "2026-03-25", pieces: 1 }, { pieces: 4 });
    h.edit("Yogurt", { stockMin: 1, expiryNoticeDays: 5 });
    const before = h.item("Yogurt");
    const events = h.edit("Yogurt", { track: "count" });
    expect(h.home("Yogurt")).toEqual({ "": 7 });
    expect(h.item("Yogurt")).toMatchObject({ stockMin: 1, expiryNoticeDays: 5, shelfDays: 10 });
    h.undo(events);
    expect(h.item("Yogurt")).toEqual(before);
    h.edit("Yogurt", { track: "expiry" });
    h.edit("Yogurt", { track: "both" });
    expect(h.home("Yogurt")).toEqual({ "2026-03-20": 1, "2026-03-25": 1 });
    h.edit("Yogurt", { track: null });
    expect(h.item("Yogurt")).toMatchObject({ lots: [], stockMin: 1, expiryNoticeDays: 5, shelfDays: 10 });
  });
});

test("no piece left, nothing to expire", () => {
  const h = household("Yogurt");
  h.putAway("Yogurt", { expiresOn: TODAY, pieces: 2 });
  const emptied = h.edit("Yogurt", { lots: lots({ [TODAY]: 0 }) });
  expect(pantryView(h.state, TODAY)).toMatchObject({ toConsume: [], stock: [{ stock: 0, expiresOn: null }], later: [] });
  h.undo(emptied);
  expect(h.home("Yogurt")).toEqual({ [TODAY]: 2 });
});

describe("saveItem", () => {
  /** What the sheet saves: `opened` as it was when opened, plus the user's changes. */
  const save = (opened: Item, changes: Partial<SheetFields>): Intent => ({
    type: "saveItem",
    itemId: opened.id,
    opened: sheetOf(opened),
    fields: { ...sheetOf(opened), ...changes },
    places: [],
  });

  test("writes only what changed", () => {
    const h = household("Yogurt");
    expect(h.step(save(h.item("Yogurt"), {}))).toEqual([]);
    const events = h.step(save(h.item("Yogurt"), { track: "both", lots: lots({ "2026-03-20": 2 }) }));
    expect(events.map((e) => e.field).sort()).toEqual(["pieces", "track"]);
    expect(h.step(save(h.item("Yogurt"), { note: "Intero" })).map((e) => e.field)).toEqual(["note"]);
  });

  test("drops what no longer fits the item as another phone left it", () => {
    const h = household("Yogurt");
    h.putAway("Yogurt", { expiresOn: "2026-03-20", pieces: 2 });
    const opened = h.item("Yogurt");
    h.edit("Yogurt", { track: "count" });
    expect(h.step(save(opened, { lots: lots({ "2026-03-25": 2 }), note: "Intero" })).map((e) => e.field)).toEqual(["note"]);
    expect(h.home("Yogurt")).toEqual({ "": 2 });
    h.edit("Yogurt", { track: "expiry" });
    expect(h.step(save(opened, { lots: lots({ "2026-03-20": 2, "": 5 }), stockMin: 1 }))).toEqual([]);
    h.edit("Yogurt", { state: "reminder" });
    expect(h.step(save(opened, { track: "none", lots: [] }))).toEqual([]);
  });

  test("counting chosen on an item another phone stopped counting takes the number of the sheet", () => {
    const h = household("Yogurt");
    h.putAway("Yogurt", { pieces: 2 });
    const opened = h.item("Yogurt");
    h.edit("Yogurt", { track: "none" });
    h.step(save(opened, { track: "both" }));
    expect(h.item("Yogurt").track).toBe("both");
    expect(h.home("Yogurt")).toEqual({ "": 2 });
  });

  test("only the days changed in the sheet are written over those of another phone", () => {
    const h = household("Yogurt");
    h.putAway("Yogurt", { expiresOn: "2026-03-20", pieces: 2 }, { expiresOn: "2026-03-25", pieces: 1 });
    const opened = h.item("Yogurt");
    h.consume(["Yogurt", 1, "2026-03-20"]);
    h.putAway("Yogurt", { expiresOn: "2026-04-01", pieces: 3 });
    // The pack of the 25th was of the 26th.
    const events = h.step(save(opened, { lots: lots({ "2026-03-20": 2, "2026-03-26": 1 }) }));
    expect(events).toHaveLength(2);
    expect(h.home("Yogurt")).toEqual({ "2026-03-20": 1, "2026-03-26": 1, "2026-04-01": 3 });
  });

  test("a date left by another phone on an item not followed is written when it is typed again", () => {
    const h = household("Yogurt");
    const itemId = h.id("Yogurt");
    const put = plan(h.state, { type: "putAway", itemId, lots: [{ expiresOn: "2026-03-20", pieces: 2 }] }, ctx(h.now + 1, "phone-b"));
    const state = applyEvents(h.state, [...put, ...plan(h.state, { type: "stopTracking", itemId }, ctx(h.now + 2))]);
    const left = state.items.get(itemId)!;
    expect([left.lots.length, homeOf(left)]).toEqual([1, {}]);
    const typed = plan(state, save(left, { track: "both", lots: lots({ "2026-03-20": 2 }) }), ctx(h.now + 3));
    expect(homeOf(applyEvents(state, typed).items.get(itemId)!)).toEqual({ "2026-03-20": 2 });
    // Followed again with nothing typed, it starts clean.
    const clean = plan(state, save(left, { track: "both" }), ctx(h.now + 3));
    expect(homeOf(applyEvents(state, clean).items.get(itemId)!)).toEqual({});
  });

  test("counting instead of dates, over a date another phone added", () => {
    const h = household("Yogurt");
    h.putAway("Yogurt", { expiresOn: "2026-03-20", pieces: 2 });
    const opened = h.item("Yogurt");
    h.putAway("Yogurt", { expiresOn: "2026-04-01", pieces: 3 });
    h.step(save(opened, { track: "count", lots: lots({ "": 2 }) }));
    expect(h.home("Yogurt")).toEqual({ "": 5 });
  });

  test("a mistake in the sheet is refused; a memo to be drops the pantry changes", () => {
    const h = household("Yogurt");
    const opened = h.item("Yogurt");
    h.refused(save(opened, { lots: lots({ "2026-03-20": 1 }) }), "Per una scadenza va scelto di seguire la scadenza.");
    h.refused(save(opened, { lots: lots({ "": 2 }) }), "Per contare i pezzi va scelto di seguire la quantità.");
    h.step(save(opened, { state: "reminder", lots: lots({ "": 2 }) }));
    expect(h.item("Yogurt")).toMatchObject({ state: "reminder", lots: [] });
  });
});

describe("pantryView", () => {
  test("splits into to consume, stock and later, from the day of notice", () => {
    const h = household("Yogurt", "Burro", "Latte", "Uova", "Caffè", "Riso", "Farina", "Pane", "Filtri");
    h.edit("Yogurt", { track: "expiry", lots: lots({ "2026-03-13": 1 }) }); // day of notice
    h.edit("Burro", { track: "expiry", lots: lots({ "2026-03-14": 1 }) }); // one day before it
    h.edit("Latte", { track: "expiry", lots: lots({ "2026-03-01": 1 }) }); // expired
    h.edit("Uova", { track: "both", lots: lots({ "2026-03-13": 6 }) });
    h.edit("Caffè", { track: "both", lots: lots({ "2026-04-01": 1 }), state: "catalog" });
    h.edit("Riso", { track: "count", lots: lots({ "": 0 }), state: "catalog" });
    h.edit("Farina", { track: "expiry" }); // nothing at home
    h.edit("Pane", { track: "none" });
    h.edit("Filtri", { track: "count", lots: lots({ "": 1 }), state: "reminder" });
    const view = pantryView(h.state, TODAY);
    expect(names(view.toConsume)).toEqual(["Latte", "Uova", "Yogurt"]);
    // A counted item with a date still to come is "later", like one followed only by date.
    expect(names(view.stock)).toEqual(["Riso"]);
    expect(names(view.later)).toEqual(["Burro", "Caffè"]);
    expect(view.tracked).toBe(7);
    expect(view.toConsume.map((r) => r.stock)).toEqual([null, 6, null]);
    expect(view.stock.map((r) => r.offersRebuy)).toEqual([true]);
  });

  test("buying again is offered at the threshold, unless already to buy", () => {
    const h = household("Caffè");
    h.edit("Caffè", { track: "count", lots: lots({ "": 2 }), stockMin: 1, state: "catalog" });
    expect(offersRebuy(h.item("Caffè"))).toBe(false);
    h.consume(["Caffè", 1]);
    expect(offersRebuy(h.item("Caffè"))).toBe(true);
    h.edit("Caffè", { state: "watchlist" });
    expect(offersRebuy(h.item("Caffè"))).toBe(true);
    for (const state of ["needed", "reminder"] as const) {
      h.edit("Caffè", { state });
      expect(offersRebuy(h.item("Caffè"))).toBe(false);
    }
  });
});

test("two phones, one stopping to count while the other puts more away: the dates left can still be consumed", () => {
  const h = household("Yogurt");
  h.putAway("Yogurt", { expiresOn: TODAY, pieces: 2 });
  const itemId = h.id("Yogurt");
  const counted = plan(h.state, { type: "editItem", itemId, fields: { track: "count" } }, ctx(h.now + 2, "phone-b"));
  const put = plan(h.state, { type: "putAway", itemId, lots: [{ expiresOn: "2026-03-20", pieces: 1 }] }, ctx(h.now + 1));
  let state = applyEvents(h.state, [...counted, ...put]);
  // Only counted now: the date nobody follows is a piece like the others.
  expect(homeOf(state.items.get(itemId)!)).toEqual({ "": 3 });
  expect(pantryView(state, TODAY)).toMatchObject({ toConsume: [], stock: [{ stock: 3, expiresOn: null }], later: [] });
  state = applyEvents(state, plan(state, { type: "consume", items: [{ itemId, expiresOn: null, pieces: 3 }] }, ctx(h.now + 4)));
  expect(piecesLeft(state.items.get(itemId)!)).toBe(0);
  expect(state.items.get(itemId)!.lots).toEqual([]);
});

test("two phones consuming offline: the later number wins, in any order of arrival", () => {
  const h = household("Yogurt");
  h.putAway("Yogurt", { pieces: 3 });
  const intent: Intent = { type: "consume", items: [{ itemId: h.id("Yogurt"), expiresOn: null, pieces: 1 }] };
  const a = plan(h.state, intent, ctx(h.now + 1, "phone-a"));
  const b = plan(h.state, intent, ctx(h.now + 2, "phone-b"));
  for (const log of [
    [...h.log, ...a, ...b],
    [...b, ...a, ...h.log],
  ]) {
    expect(piecesLeft(project(log).items.get(h.id("Yogurt"))!)).toBe(2);
  }
});
