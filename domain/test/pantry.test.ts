import { describe, expect, test } from "bun:test";
import {
  DomainError,
  DomainState,
  PUT_AWAY_MS,
  applyEvents,
  cartView,
  offersRebuy,
  pantryView,
  plan,
  project,
  putAwayView,
  validateEvent,
  type DomainEvent,
  type Intent,
  type Item,
  type ItemFields,
  type SheetFields,
} from "../src/index.ts";

const TODAY = "2026-03-10";
let n = 0;
const ctx = (now: number, clientId = "phone-a", today = TODAY) => ({ now, today, clientId, newId: () => `id-${String(++n).padStart(6, "0")}` });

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
  const edit = (name: string, fields: Partial<ItemFields>) => step({ type: "editItem", itemId: id(name), fields });
  const check = (name: string) => step({ type: "check", itemId: id(name) });
  const undo = (events: DomainEvent[]) => step({ type: "undo", events });
  const putAway = (name: string, what: { expiresOn?: string; pieces?: number }) => step({ type: "putAway", itemId: id(name), ...what });
  const consume = (...what: [string, number][]) => step({ type: "consume", items: what.map(([name, pieces]) => ({ itemId: id(name), pieces })) });
  const refused = (intent: Intent, message: string) => expect(() => plan(state, intent, ctx(now + 1))).toThrow(new DomainError(message));
  for (const name of names) step({ type: "add", text: name });
  const store = step({ type: "addPlace", name: "Store A" })[0]!.entityId;
  const checkAt = (name: string) => step({ type: "checkAt", itemId: id(name), placeId: store, index: 0 });
  const cart = () => cartView(state, log, store, now).map((r) => r.item.name);
  return {
    step,
    id,
    item,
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
  expiresOn: null,
  expiryNoticeDays: 3,
  stock: null,
  stockMin: null,
  shelfDays: null,
  putAwayAt: null,
} as const;

const names = (rows: { item: Item }[]) => rows.map((r) => r.item.name);
const sheetOf = (i: Item): SheetFields => {
  const { name, quantity, unit, state, threshold, note, dueOn, repeat, noticeDays, track, expiresOn, expiryNoticeDays, stock, stockMin } = i;
  return { name, quantity, unit, state, threshold, note, dueOn, repeat, noticeDays, track, expiresOn, expiryNoticeDays, stock, stockMin };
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
      ["expiresOn", "2028-02-29"],
      ["expiryNoticeDays", 0],
      ["stock", 0],
      ["stock", 9999],
      ["stockMin", null],
      ["shelfDays", 1],
      ["shelfDays", 3650],
      ["putAwayAt", 5],
    ] as const) {
      expect([field, value, ok(field, value)]).toEqual([field, value, true]);
    }
    for (const [field, value] of [
      ["track", "all"],
      ["expiresOn", "2026-02-30"],
      ["expiryNoticeDays", null],
      ["expiryNoticeDays", 366],
      ["stock", -1],
      ["stock", 1.5],
      ["stock", 10000],
      ["shelfDays", 0],
      ["shelfDays", 3651],
      ["putAwayAt", 0],
    ] as const) {
      expect([field, value, ok(field, value)]).toEqual([field, value, false]);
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
  test("takes pieces away down to none, clearing the date only then", () => {
    const h = household("Yogurt");
    h.edit("Yogurt", { track: "both", stock: 3, stockMin: 1, expiresOn: "2026-03-12" });
    h.consume(["Yogurt", 1]);
    expect(h.item("Yogurt")).toMatchObject({ stock: 2, expiresOn: "2026-03-12", state: "needed" });
    h.consume(["Yogurt", 5]);
    expect(h.item("Yogurt")).toMatchObject({ stock: 0, expiresOn: null, track: "both", stockMin: 1, state: "needed" });
    expect(h.consume(["Yogurt", 1])).toEqual([]);
  });

  test("an uncounted item loses its date and keeps the rest", () => {
    const h = household("Yogurt");
    h.putAway("Yogurt", { expiresOn: "2026-03-20" });
    h.consume(["Yogurt", 1]);
    expect(h.item("Yogurt")).toMatchObject({ expiresOn: null, stock: null, track: "expiry", shelfDays: 10 });
  });

  test("several items in one batch, undone together, also the first values ever", () => {
    const h = household("Yogurt", "Caffè");
    h.putAway("Yogurt", { expiresOn: "2026-03-12" });
    h.putAway("Caffè", { pieces: 2 });
    const before = [h.item("Yogurt"), h.item("Caffè")];
    const events = h.consume(["Yogurt", 1], ["Caffè", 1]);
    expect(new Set(events.map((e) => `${e.at} ${e.clientId}`)).size).toBe(1);
    expect([h.item("Yogurt").expiresOn, h.item("Caffè").stock]).toEqual([null, 1]);
    h.undo(events);
    expect([h.item("Yogurt"), h.item("Caffè")]).toEqual(before);
  });

  test("refuses an empty list, a repeated item and less than one piece", () => {
    const h = household("Yogurt");
    const itemId = h.id("Yogurt");
    const consume = (items: { itemId: string; pieces: number }[]): Intent => ({ type: "consume", items });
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
    expect(h.item("Yogurt")).toMatchObject({ track: "expiry", expiresOn: "2026-03-17", shelfDays: 7, stock: null, putAwayAt: h.now });
    h.putAway("Yogurt", { pieces: 4 });
    expect(h.item("Yogurt")).toMatchObject({ track: "both", stock: 4, expiresOn: "2026-03-17", shelfDays: 7 });
    h.putAway("Caffè", { pieces: 2 });
    h.putAway("Caffè", { pieces: 1 });
    expect(h.item("Caffè")).toMatchObject({ track: "count", stock: 3, expiresOn: null });
    h.edit("Pane", { track: "none" });
    h.putAway("Pane", { expiresOn: "2026-03-11", pieces: 1 });
    expect(h.item("Pane")).toMatchObject({ track: "both", stock: 1, expiresOn: "2026-03-11", shelfDays: 1 });
  });

  test("keeps the nearest date while some is at home, else takes the new one", () => {
    const h = household("Yogurt", "Latte");
    h.putAway("Yogurt", { expiresOn: "2026-03-15", pieces: 1 });
    h.putAway("Yogurt", { expiresOn: "2026-03-30" });
    expect(h.item("Yogurt")).toMatchObject({ expiresOn: "2026-03-15", shelfDays: 20 });
    h.putAway("Yogurt", { expiresOn: "2026-03-12" });
    expect(h.item("Yogurt").expiresOn).toBe("2026-03-12");
    // The sheet can leave a date with nothing at home: it is not kept.
    h.edit("Yogurt", { stock: 0 });
    h.putAway("Yogurt", { expiresOn: "2026-03-30", pieces: 2 });
    expect(h.item("Yogurt")).toMatchObject({ expiresOn: "2026-03-30", stock: 2 });
    h.edit("Yogurt", { stock: 0 });
    h.putAway("Yogurt", { pieces: 2 });
    expect(h.item("Yogurt").expiresOn).toBeNull();

    h.putAway("Latte", { expiresOn: "2026-03-15" });
    h.putAway("Latte", { expiresOn: "2026-03-30" });
    expect(h.item("Latte").expiresOn).toBe("2026-03-15");
  });

  test("a date that is not ahead leaves the days it lasted as they were", () => {
    const h = household("Yogurt");
    h.putAway("Yogurt", { expiresOn: TODAY });
    expect(h.item("Yogurt")).toMatchObject({ expiresOn: TODAY, shelfDays: null });
    h.putAway("Yogurt", { expiresOn: "2100-12-31" });
    expect(h.item("Yogurt").shelfDays).toBeNull();
  });

  test("refuses nothing to write and bad values", () => {
    const h = household("Yogurt");
    const itemId = h.id("Yogurt");
    h.refused({ type: "putAway", itemId }, "Scrivi la scadenza o quanti pezzi.");
    h.refused({ type: "putAway", itemId, pieces: 0 }, "Il numero di pezzi non è valido.");
    h.refused({ type: "putAway", itemId, pieces: 10000 }, "Il numero di pezzi è troppo alto (massimo 9999).");
    h.refused({ type: "putAway", itemId, expiresOn: "2026-02-30" }, "La data di scadenza non è valida.");
    h.refused({ type: "putAway", itemId, expiresOn: "2101-01-01" }, "La data deve essere tra il 2000 e il 2100.");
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
    expect(h.item("Sacchetti")).toMatchObject({ track: "none", expiresOn: null, stock: null, shelfDays: 10, putAwayAt: h.now });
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
    h.undo(h.edit("Yogurt", { track: "both", stock: 1, stockMin: 2, expiryNoticeDays: 5, expiresOn: "2026-03-20" }));
    expect(h.item("Yogurt")).toMatchObject(PANTRY_DEFAULTS);
  });
});

test("a purchase from a phone with its clock ahead is dealt with at once", () => {
  const h = household("Latte");
  const itemId = h.id("Latte");
  const ahead = applyEvents(h.state, plan(h.state, { type: "check", itemId }, ctx(h.now + 60_000, "phone-b")));
  const intents: Intent[] = [{ type: "putAway", itemId, pieces: 1 }, { type: "skipPutAway", itemId }, { type: "stopTracking", itemId }];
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
    refused({ track: "expiry", expiresOn: "2026-02-30" }, "La data di scadenza non è valida.");
    refused({ track: "expiry", expiresOn: "1999-12-31" }, "La data deve essere tra il 2000 e il 2100.");
    refused({ expiryNoticeDays: -1 }, "Il preavviso non è valido.");
    refused({ track: "count", stock: 10000 }, "Il numero di pezzi non è valido.");
    refused({ track: "count", stock: 1, stockMin: -1 }, "La soglia dei pezzi non è valida.");
    refused({ expiresOn: "2026-03-20" }, "Per una scadenza va scelto di seguire la scadenza.");
    refused({ track: "count", stock: 1, expiresOn: "2026-03-20" }, "Per una scadenza va scelto di seguire la scadenza.");
    refused({ stock: 1 }, "Per contare i pezzi va scelto di seguire la quantità.");
    refused({ track: "expiry", stockMin: 1 }, "Per contare i pezzi va scelto di seguire la quantità.");
    refused({ track: "count" }, "Scrivi quanti pezzi ci sono in casa.");
    refused({ shelfDays: 3 }, "Questo dato si scrive solo mettendo via la spesa.");
    refused({ putAwayAt: 3 }, "Questo dato si scrive solo mettendo via la spesa.");
    h.edit("Yogurt", { track: "count", stock: 1 });
    refused({ stock: null }, "Scrivi quanti pezzi ci sono in casa.");
  });

  test("what is no longer followed is cleared; threshold, notice and days lasted stay", () => {
    const h = household("Yogurt");
    h.putAway("Yogurt", { expiresOn: "2026-03-20", pieces: 2 });
    h.edit("Yogurt", { stockMin: 1, expiryNoticeDays: 5 });
    const before = h.item("Yogurt");
    const events = h.edit("Yogurt", { track: "count" });
    expect(h.item("Yogurt")).toMatchObject({ expiresOn: null, stock: 2, stockMin: 1, expiryNoticeDays: 5, shelfDays: 10 });
    h.undo(events);
    expect(h.item("Yogurt")).toEqual(before);
    h.edit("Yogurt", { track: null });
    expect(h.item("Yogurt")).toMatchObject({ expiresOn: null, stock: null, stockMin: 1, expiryNoticeDays: 5, shelfDays: 10 });
  });
});

test("no piece left, nothing to expire: the date goes with an edit to 0, and a leftover one is not shown", () => {
  const h = household("Yogurt");
  h.putAway("Yogurt", { expiresOn: TODAY, pieces: 2 });
  const emptied = h.edit("Yogurt", { stock: 0 });
  expect(h.item("Yogurt")).toMatchObject({ track: "both", stock: 0, expiresOn: null });
  h.undo(emptied);
  expect(h.item("Yogurt")).toMatchObject({ stock: 2, expiresOn: TODAY });
  h.edit("Yogurt", { stock: 0 });
  h.edit("Yogurt", { expiresOn: TODAY });
  expect(pantryView(h.state, TODAY)).toMatchObject({ toConsume: [], stock: [{ stock: 0 }], later: [] });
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
    const events = h.step(save(h.item("Yogurt"), { track: "both", stock: 2, expiresOn: "2026-03-20" }));
    expect(events.map((e) => e.field).sort()).toEqual(["expiresOn", "stock", "track"]);
    expect(h.step(save(h.item("Yogurt"), { note: "Intero" })).map((e) => e.field)).toEqual(["note"]);
  });

  test("drops what no longer fits the item as another phone left it", () => {
    const h = household("Yogurt");
    h.putAway("Yogurt", { expiresOn: "2026-03-20", pieces: 2 });
    const opened = h.item("Yogurt");
    h.edit("Yogurt", { track: "count" });
    expect(h.step(save(opened, { expiresOn: "2026-03-25", note: "Intero" })).map((e) => e.field)).toEqual(["note"]);
    h.edit("Yogurt", { track: "expiry" });
    expect(h.step(save(opened, { stock: 5, stockMin: 1 }))).toEqual([]);
    h.edit("Yogurt", { state: "reminder" });
    expect(h.step(save(opened, { track: "none", stock: 5 }))).toEqual([]);
  });

  test("counting chosen on an item another phone stopped counting takes the number of the sheet", () => {
    const h = household("Yogurt");
    h.putAway("Yogurt", { pieces: 2 });
    const opened = h.item("Yogurt");
    h.edit("Yogurt", { track: "none" });
    h.step(save(opened, { track: "both" }));
    expect(h.item("Yogurt")).toMatchObject({ track: "both", stock: 2 });
  });

  test("a mistake in the sheet is refused; a memo to be drops the pantry changes", () => {
    const h = household("Yogurt");
    const opened = h.item("Yogurt");
    h.refused(save(opened, { expiresOn: "2026-03-20" }), "Per una scadenza va scelto di seguire la scadenza.");
    h.refused(save(opened, { stock: 2 }), "Per contare i pezzi va scelto di seguire la quantità.");
    h.refused(save(opened, { track: "count" }), "Scrivi quanti pezzi ci sono in casa.");
    h.step(save(opened, { state: "reminder", stock: 2 }));
    expect(h.item("Yogurt")).toMatchObject({ state: "reminder", stock: null });
  });
});

describe("pantryView", () => {
  test("splits into to consume, stock and later, from the day of notice", () => {
    const h = household("Yogurt", "Burro", "Latte", "Uova", "Caffè", "Riso", "Farina", "Pane", "Filtri");
    h.edit("Yogurt", { track: "expiry", expiresOn: "2026-03-13" }); // day of notice
    h.edit("Burro", { track: "expiry", expiresOn: "2026-03-14" }); // one day before it
    h.edit("Latte", { track: "expiry", expiresOn: "2026-03-01" }); // expired
    h.edit("Uova", { track: "both", stock: 6, expiresOn: "2026-03-13" });
    h.edit("Caffè", { track: "both", stock: 1, expiresOn: "2026-04-01", state: "catalog" });
    h.edit("Riso", { track: "count", stock: 0, state: "catalog" });
    h.edit("Farina", { track: "expiry" }); // nothing at home
    h.edit("Pane", { track: "none" });
    h.edit("Filtri", { track: "count", stock: 1, state: "reminder" });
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
    h.edit("Caffè", { track: "count", stock: 2, stockMin: 1, state: "catalog" });
    expect(offersRebuy(h.item("Caffè"))).toBe(false);
    h.consume(["Caffè", 1]);
    expect(offersRebuy(h.item("Caffè"))).toBe(true);
    h.edit("Caffè", { state: "watchlist" });
    expect(offersRebuy(h.item("Caffè"))).toBe(true);
    for (const state of ["needed", "reminder"] as const) {
      h.edit("Caffè", { state });
      expect(offersRebuy(h.item("Caffè"))).toBe(false);
    }
    // A stored null reads as no pieces.
    const bare = applyEvents(h.state, [{ id: "z", entity: "item", entityId: h.id("Caffè"), field: "stock", value: null, at: h.now + 1, clientId: "z" }]);
    const view = pantryView(applyEvents(bare, [{ id: "z2", entity: "item", entityId: h.id("Caffè"), field: "state", value: "catalog", at: h.now + 1, clientId: "z" }]), TODAY);
    expect(view.stock[0]).toMatchObject({ stock: 0, offersRebuy: true });
  });
});

test("two phones, one stopping to count: a date left with no number can still be consumed", () => {
  const h = household("Yogurt");
  h.putAway("Yogurt", { expiresOn: TODAY, pieces: 2 });
  const itemId = h.id("Yogurt");
  const stop = plan(h.state, { type: "stopTracking", itemId }, ctx(h.now + 1, "phone-b"));
  // The other phone starts from "none" for the choice and the date only.
  const edited = plan(h.state, { type: "editItem", itemId, fields: { expiresOn: "2026-03-11" } }, ctx(h.now + 2));
  const track: DomainEvent = { id: "late-track", entity: "item", entityId: itemId, field: "track", value: "both", at: h.now + 3, clientId: "phone-a" };
  const state = applyEvents(h.state, [...stop, ...edited, track]);
  expect(state.items.get(itemId)).toMatchObject({ track: "both", stock: null, expiresOn: "2026-03-11" });
  expect(pantryView(state, TODAY)).toMatchObject({ toConsume: [{ stock: null, offersRebuy: false }], stock: [], later: [] });
  const done = applyEvents(state, plan(state, { type: "consume", items: [{ itemId, pieces: 1 }] }, ctx(h.now + 4)));
  expect(pantryView(done, TODAY)).toMatchObject({ toConsume: [], stock: [{ stock: 0, offersRebuy: false }] });
});

test("two phones consuming offline: the later number wins, in any order of arrival", () => {
  const h = household("Yogurt");
  h.putAway("Yogurt", { pieces: 3 });
  const intent: Intent = { type: "consume", items: [{ itemId: h.id("Yogurt"), pieces: 1 }] };
  const a = plan(h.state, intent, ctx(h.now + 1, "phone-a"));
  const b = plan(h.state, intent, ctx(h.now + 2, "phone-b"));
  for (const log of [
    [...h.log, ...a, ...b],
    [...b, ...a, ...h.log],
  ]) {
    expect(project(log).items.get(h.id("Yogurt"))!.stock).toBe(2);
  }
});
