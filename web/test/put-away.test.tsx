/** @jsxImportSource preact */
import { describe, expect, test } from "bun:test";
import { addInterval, lotsOf, putAwayView, type ItemEdit } from "@tamia/domain";
import { PutAwayBanner, PutAwayBar, PutAwayItemRow, PutAwaySheet } from "../src/components/put-away-list.tsx";
import { localDay } from "../src/format.ts";
import { cardForm, entryOf, expiryLabel, ghostOf, initialDraft, parseTypedDay, putAwayActions, typeDate, putAwayLabel, typedDay, typedPieces, type CardDraft, type LotDraft } from "../src/put-away.ts";
import { createMemoryPersistence, createStore, type Transport } from "../src/store/index.ts";
import { collectNodes, textContent } from "./vnode.ts";

const today = localDay();
const inDays = (days: number) => addInterval(today, days, "day");

const noopTransport: Transport = {
  push: async () => {},
  pull: async () => ({ events: [], seq: 0, more: false }),
};

function setup() {
  const store = createStore({ clientId: "c1", transport: noopTransport, persistence: createMemoryPersistence() });
  const item = (id: string) => store.getState().domain.items.get(id)!;
  /** An item with these pantry fields, then bought. */
  const bought = (name: string, fields: ItemEdit = {}) => {
    const id = store.dispatch({ type: "add", text: name })[0]!.entityId;
    if (Object.keys(fields).length > 0) store.dispatch({ type: "editItem", itemId: id, fields });
    store.dispatch({ type: "check", itemId: id });
    return id;
  };
  const rows = () => putAwayView(store.getState().domain, Date.now());
  const offers: { label: string; undo(): void }[] = [];
  const actions = putAwayActions(store, (label, events) => offers.push({ label, undo: () => void store.undo(events) }));
  return { store, item, bought, rows, actions, offers };
}

/** The row and the sheet of one purchase, with what they show and what their buttons change in the draft. */
function card(ctx: ReturnType<typeof setup>, id: string, start: Partial<LotDraft> = {}) {
  const row = () => ctx.rows().find((r) => r.item.id === id)!;
  const initial = initialDraft(row());
  let draft: CardDraft = { ...initial, lots: initial.lots.map((lot, i) => (i === 0 ? { ...lot, ...start } : lot)) };
  const opened: string[] = [];
  const closed: string[] = [];
  const rowNodes = () =>
    collectNodes(
      <PutAwayItemRow
        row={row()}
        today={today}
        draft={draft}
        onOpen={(itemId: string) => opened.push(itemId)}
        onDraft={(change: Partial<CardDraft>) => (draft = { ...draft, ...change })}
      />,
    );
  const sheetNodes = () =>
    collectNodes(
      <PutAwaySheet
        row={row()}
        today={today}
        actions={ctx.actions}
        draft={draft}
        onDraft={(change: Partial<CardDraft>) => (draft = { ...draft, ...change })}
        next="Burro"
        onNext={() => closed.push("next")}
        onClose={() => closed.push("close")}
      />,
    );
  const buttons = (nodes: ReturnType<typeof sheetNodes>) => nodes.filter((n) => n.type === "button");
  const press = (nodes: ReturnType<typeof sheetNodes>, label: string) => {
    const found = buttons(nodes).find((n) => textContent(n).startsWith(label) || n.props["aria-label"] === label);
    if (!found) throw new Error(`no button ${label}`);
    (found.props.onClick as (e: unknown) => void)({ currentTarget: { closest: () => null } });
  };
  return {
    opened,
    closed,
    lots: () => draft.lots,
    entry: () => entryOf(row(), draft, today),
    rowText: () => textContent(rowNodes()[0]),
    rowButtons: () => buttons(rowNodes()).map((n) => n.props["aria-label"] ?? textContent(n)),
    tapRow: (label: string) => press(rowNodes(), label),
    // Without the one that covers what is outside the panel, hidden from screen readers.
    sheetButtons: () => buttons(sheetNodes()).filter((n) => n.props["aria-hidden"] !== "true").map((n) => textContent(n)),
    tap: (label: string) => press(sheetNodes(), label),
    type(index: number, text: string) {
      const input = sheetNodes().filter((n) => n.type === "input" && n.props.class === "putaway-date-input")[index]!;
      (input.props.onInput as (e: unknown) => void)({ currentTarget: { value: text } });
    },
    hint: () => textContent(sheetNodes().find((n) => n.props.class?.toString().startsWith("putaway-hint"))!),
  };
}

describe("a date typed as on the pack", () => {
  test("day and month: the nearest day to come, this year or the next", () => {
    expect(parseTypedDay("3/1", "2026-12-29")).toBe("2027-01-03");
    expect(parseTypedDay("31/12", "2026-12-29")).toBe("2026-12-31");
    expect(parseTypedDay("29/12", "2026-12-29")).toBe("2026-12-29");
    expect(parseTypedDay("28/12", "2026-12-29")).toBe("2027-12-28");
    expect(parseTypedDay("3.1", "2026-12-29")).toBe("2027-01-03");
    expect(parseTypedDay(" 3 1 ", "2026-12-29")).toBe("2027-01-03");
  });

  test("with the year, as written", () => {
    expect(parseTypedDay("3/1/27", "2026-12-29")).toBe("2027-01-03");
    expect(parseTypedDay("03-01-2027", "2026-12-29")).toBe("2027-01-03");
    expect(parseTypedDay("3/1/2026", "2026-12-29")).toBe("2026-01-03");
  });

  test("the day alone: this month, or the next one", () => {
    expect(parseTypedDay("31", "2026-12-29")).toBe("2026-12-31");
    expect(parseTypedDay("5", "2026-12-29")).toBe("2027-01-05");
    expect(parseTypedDay("31", "2026-02-10")).toBe("2026-03-31");
  });

  test("anything else is not a date", () => {
    for (const text of ["", "ieri", "32/1", "0/1", "3/13", "30/2", "3/1/202", "1/2/3/4", "-"]) expect(parseTypedDay(text, "2026-12-29")).toBeNull();
  });

  test("written back for the field", () => {
    expect(typedDay("2027-01-03")).toBe("3/1/2027");
    expect(parseTypedDay(typedDay("2027-01-03"), "2026-12-29")).toBe("2027-01-03");
  });
});

describe("the date field fills as it is typed", () => {
  const typing = (keys: string) => [...keys].reduce((text, key) => typeDate(text, text + key), "");

  test("four digits are enough: a slash follows each pair, then the year if there is one", () => {
    expect(typing("0")).toBe("0");
    expect(typing("03")).toBe("03/");
    expect(typing("0301")).toBe("03/01/");
    expect(typing("030127")).toBe("03/01/27");
    expect(typing("03012027")).toBe("03/01/2027");
    expect(typing("030120271")).toBe("03/01/2027");
    expect(parseTypedDay(typing("0301"), "2026-12-29")).toBe("2027-01-03");
  });

  test("the day alone is enough: the month and the year are the nearest to come", () => {
    expect(parseTypedDay(typing("31"), "2026-12-29")).toBe("2026-12-31");
    expect(parseTypedDay(typing("05"), "2026-12-29")).toBe("2027-01-05");
    expect(parseTypedDay(typing("5"), "2026-12-29")).toBe("2027-01-05");
    expect(entryOf({ item: { id: "a", track: "expiry" }, boughtAt: 1 } as unknown as Parameters<typeof entryOf>[0], { counting: false, lots: [{ text: typing("31"), pieces: "1" }], error: null }, "2026-12-29")).toEqual({
      itemId: "a",
      lots: [{ expiresOn: "2026-12-31", pieces: undefined }],
    });
  });

  test("a slash after one digit pads it, so that 3/1 still works", () => {
    expect(typing("3/")).toBe("03/");
    expect(typing("3/1")).toBe("03/1");
    expect(parseTypedDay(typing("3/1"), "2026-12-29")).toBe("2027-01-03");
    expect(typing("3/1/")).toBe("03/01/");
    expect(typing("/")).toBe("");
  });

  test("other characters are dropped", () => {
    expect(typing("0a3")).toBe("03/");
    expect(typeDate("", "ieri")).toBe("");
  });

  test("a deletion is left as it is, so backspace goes back over the slash; a paste is laid out without a slash at the end", () => {
    expect(typeDate("03/", "03")).toBe("03");
    expect(typeDate("03/0", "03/")).toBe("03/");
    expect(typeDate("03", "030")).toBe("03/0");
    expect(typeDate("", "3/1/2027")).toBe("03/01/2027");
    expect(typeDate("", "0301")).toBe("03/01");
    expect(typeDate("", "31")).toBe("31");
  });

  test("behind the text: the zeros, then the month and the year worked out, nothing once a year is written", () => {
    const behind = (text: string) => text + ghostOf(text, "2026-12-29");
    expect(behind("")).toBe("00/00");
    expect(behind("0")).toBe("00/00");
    expect(behind("05/")).toBe("05/01/2027");
    expect(behind("05/01/")).toBe("05/01/2027");
    expect(behind("31/")).toBe("31/12/2026");
    expect(behind("31/12")).toBe("31/12/2026");
    // Not readable yet: the zeros still to write.
    expect(behind("05/0")).toBe("05/00");
    expect(behind("32/")).toBe("32/00");
    // A year written is the whole of it.
    expect(behind("05/01/2")).toBe("05/01/2");
    expect(behind("05/01/27")).toBe("05/01/27");
    expect(behind("05/01/2027")).toBe("05/01/2027");
  });

});

describe("what a card asks", () => {
  test("follows the item, or both ways while nothing was chosen", () => {
    expect(cardForm(null, false)).toEqual({ pieces: false, dates: true, optionalDate: false, choosing: true });
    expect(cardForm(null, true)).toEqual({ pieces: true, dates: true, optionalDate: true, choosing: true });
    expect(cardForm("expiry", false)).toEqual({ pieces: false, dates: true, optionalDate: false, choosing: false });
    expect(cardForm("count", false)).toEqual({ pieces: true, dates: false, optionalDate: false, choosing: false });
    expect(cardForm("both", false)).toEqual({ pieces: true, dates: true, optionalDate: false, choosing: false });
  });

  test("typed pieces are a whole number or refused", () => {
    expect(typedPieces(" 12 ")).toBe(12);
    for (const text of ["", "1.5", "-1", "due"]) expect(typedPieces(text)).toBeNaN();
  });

  test("words for a date", () => {
    expect(expiryLabel("2026-12-31", "2026-12-28")).toBe("scade gio 31");
    expect(expiryLabel("2026-12-29", "2026-12-28")).toBe("scade domani");
    expect(expiryLabel("2027-01-18", "2026-12-28")).toBe("scade 18 gen 2027");
    expect(expiryLabel("2026-12-26", "2026-12-28")).toBe("scaduto da 2 giorni");
  });
});

describe("put away rows and sheets", () => {
  test("never chosen: nothing is proposed, the date is written, and nothing is ready until it is", () => {
    const ctx = setup();
    const id = ctx.bought("Panna");
    const c = card(ctx, id);
    expect(c.rowText()).toContain("Comprato oggi");
    expect(c.rowText()).toContain("Scrivi la data");
    expect(c.sheetButtons()).toEqual(["Conta i pezzi", "Salta", "Non seguire", "", "Hanno date diverse?", "Avanti · Burro"]);
    c.tapRow(`Apri Panna`);
    expect(c.opened).toEqual([id]);
    expect(c.entry()).toBeNull();

    c.type(0, "3/1");
    expect(c.hint()).toBe("Giorno e mese, come sulla confezione");
    expect(c.entry()).toEqual({ itemId: id, lots: [{ expiresOn: parseTypedDay("3/1", today)!, pieces: undefined }] });
    expect(c.rowText()).not.toContain("Scrivi la data");
    // Something that is not a date is not ready, and says so.
    c.type(0, "3213");
    expect(c.entry()).toBeNull();
    expect(c.hint()).toContain("Non è una data");
    expect(ctx.rows()).toHaveLength(1);
    expect(ctx.offers).toHaveLength(0);
  });

  test("the date written at the shop is already there, and a last duration is not proposed", () => {
    const ctx = setup();
    const id = ctx.bought("Ricotta", { track: "expiry" });
    ctx.actions.putAwayMany([{ itemId: id, lots: [{ expiresOn: inDays(5) }] }]);
    Bun.sleepSync(2);
    ctx.store.dispatch({ type: "setState", itemId: id, state: "needed" });
    ctx.store.dispatch({ type: "checkAt", itemId: id, placeId: ctx.store.dispatch({ type: "addPlace", name: "Negozio" })[0]!.entityId, index: 0 });
    expect(card(ctx, id).entry()).toBeNull();
    ctx.store.dispatch({ type: "setBoughtExpiry", itemId: id, lots: [{ expiresOn: inDays(6), pieces: 1 }] });
    const c = card(ctx, id, {});
    expect(c.lots()[0]!.text).toBe(typedDay(inDays(6)));
    expect(c.entry()).toEqual({ itemId: id, lots: [{ expiresOn: inDays(6), pieces: undefined }] });
    ctx.actions.putAwayMany([c.entry()!]);
    expect(ctx.item(id).boughtExpiry).toBeNull();
  });

  test("two yogurts with one date and one with another, written at the shop, are there at home with their pieces", () => {
    const ctx = setup();
    const id = ctx.bought("Yogurt", { track: "both" });
    ctx.store.dispatch({ type: "setBoughtExpiry", itemId: id, lots: [{ expiresOn: inDays(10), pieces: 1 }, { expiresOn: inDays(4), pieces: 2 }] });
    const c = card(ctx, id);
    expect(c.lots()).toEqual([
      { text: typedDay(inDays(4)), pieces: "2" },
      { text: typedDay(inDays(10)), pieces: "1" },
    ]);
    expect(c.entry()).toEqual({ itemId: id, lots: [{ expiresOn: inDays(4), pieces: 2 }, { expiresOn: inDays(10), pieces: 1 }] });
    ctx.actions.putAwayMany([c.entry()!]);
    expect(lotsOf(ctx.item(id))).toEqual([{ expiresOn: inDays(4), pieces: 2 }, { expiresOn: inDays(10), pieces: 1 }]);
    expect(ctx.item(id).boughtExpiry).toBeNull();
  });

  test("pieces written at the shop for an item never chosen are counted, so they are not lost", () => {
    const ctx = setup();
    const id = ctx.bought("Budino");
    ctx.store.dispatch({ type: "setBoughtExpiry", itemId: id, lots: [{ expiresOn: inDays(4), pieces: 3 }] });
    expect(initialDraft(ctx.rows()[0]!).counting).toBe(true);
    ctx.actions.putAwayMany([card(ctx, id, {}).entry()!]);
    expect(ctx.item(id)).toMatchObject({ track: "both", lots: [{ expiresOn: inDays(4), pieces: 3 }] });
    const single = ctx.bought("Panna");
    ctx.store.dispatch({ type: "setBoughtExpiry", itemId: single, lots: [{ expiresOn: inDays(4), pieces: 1 }] });
    expect(initialDraft(ctx.rows().find((r) => r.item.id === single)!).counting).toBe(false);
  });

  test("counting writes nothing until the pieces are put away", () => {
    const ctx = setup();
    const id = ctx.bought("Spugne");
    const c = card(ctx, id);
    c.tap("Conta i pezzi");
    expect(ctx.item(id).track).toBeNull();
    // Counting only: the date is optional on the first.
    expect(c.entry()).toEqual({ itemId: id, lots: [{ pieces: 1 }] });
    c.tap(`Un pezzo in più di Spugne`);
    c.tap(`Un pezzo in più di Spugne`);
    expect(c.entry()).toEqual({ itemId: id, lots: [{ pieces: 3 }] });
    expect(ctx.item(id).track).toBeNull();
    ctx.actions.putAwayMany([c.entry()!]);
    expect(ctx.item(id)).toMatchObject({ track: "count", lots: [{ expiresOn: null, pieces: 3 }] });
    expect(ctx.offers[0]!.label).toBe("Messo via: Spugne · ne restano 3");
  });

  test("counted: the pieces are on the row, ready at once", () => {
    const ctx = setup();
    const id = ctx.bought("Caffè", { track: "count", lots: [{ expiresOn: null, pieces: 2 }] });
    const c = card(ctx, id, { pieces: "4" });
    expect(c.rowText()).toContain("Ne restano 2");
    expect(c.rowButtons()).toEqual(["Apri Caffè", "Un pezzo in meno di Caffè", "Un pezzo in più di Caffè"]);
    expect(c.entry()).toEqual({ itemId: id, lots: [{ pieces: 4 }] });
    ctx.actions.putAwayMany([c.entry()!]);
    expect(lotsOf(ctx.item(id))).toEqual([{ expiresOn: null, pieces: 6 }]);
  });

  test("packs with different dates: each one is written before the card is ready", () => {
    const ctx = setup();
    const id = ctx.bought("Yogurt", { track: "both" });
    const c = card(ctx, id, { text: typedDay(inDays(3)) });
    c.tap("Hanno date diverse?");
    expect(c.entry()).toBeNull();
    expect(c.lots()).toHaveLength(2);
    c.type(1, typedDay(inDays(7)));
    c.tap("Un pezzo in più di Yogurt, data 2");
    expect(c.entry()).toEqual({ itemId: id, lots: [{ expiresOn: inDays(3), pieces: 1 }, { expiresOn: inDays(7), pieces: 2 }] });
    ctx.actions.putAwayMany([c.entry()!]);
    expect(lotsOf(ctx.item(id))).toEqual([{ expiresOn: inDays(3), pieces: 1 }, { expiresOn: inDays(7), pieces: 2 }]);
    expect(ctx.offers[0]!.label).toContain("ne restano 3");
    ctx.offers[0]!.undo();
    c.tap("Togli la data 2 di Yogurt");
    expect(c.lots()).toHaveLength(1);
  });

  test("the first time, pieces and dates together: the first date is optional, an added one is not", () => {
    const ctx = setup();
    const id = ctx.bought("Yogurt");
    const c = card(ctx, id);
    c.tap("Conta i pezzi");
    expect(textContent(collectNodes(<PutAwaySheet row={ctx.rows()[0]!} today={today} actions={ctx.actions} draft={{ counting: true, lots: c.lots(), error: null }} onDraft={() => {}} next={null} onNext={() => {}} onClose={() => {}} />)[0])).toContain("Scade il (facoltativo)");
    c.tap("Un pezzo in più di Yogurt");
    c.type(0, typedDay(inDays(3)));
    // Two pieces, two dates: the second one is split off, the total stays.
    c.tap("Hanno date diverse?");
    expect(c.entry()).toBeNull();
    c.type(1, typedDay(inDays(7)));
    expect(c.entry()).toEqual({ itemId: id, lots: [{ expiresOn: inDays(3), pieces: 1 }, { expiresOn: inDays(7), pieces: 1 }] });
    ctx.actions.putAwayMany([c.entry()!]);
    expect(ctx.item(id)).toMatchObject({ track: "both", lots: [{ expiresOn: inDays(3), pieces: 1 }, { expiresOn: inDays(7), pieces: 1 }] });
  });

  test("a refusal of the domain stays on the card", () => {
    const ctx = setup();
    const id = ctx.bought("Burro");
    const bad = ctx.actions.putAwayMany([{ itemId: id, lots: [{ expiresOn: "ieri" }] }]);
    expect(bad.get(id)).toBe("La data di scadenza non è valida.");
    expect(ctx.offers).toHaveLength(0);
    expect(ctx.actions.putAwayMany([{ itemId: id, lots: [{ pieces: 0 }] }]).get(id)).toBe("Il numero di pezzi non è valido.");
  });

  test("the cards ready are put away together, with one toast and one undo", () => {
    const ctx = setup();
    const a = ctx.bought("Latte");
    const b = ctx.bought("Ricotta");
    const left = ctx.bought("Hummus");
    const caffe = ctx.bought("Caffè", { track: "count", lots: [{ expiresOn: null, pieces: 1 }] });
    const entries = [
      card(ctx, a, { text: typedDay(inDays(7)) }).entry(),
      card(ctx, b, { text: typedDay(inDays(14)) }).entry(),
      card(ctx, left).entry(),
      card(ctx, caffe).entry(),
    ].flatMap((e) => e ?? []);
    expect(entries).toHaveLength(3);
    expect(ctx.actions.putAwayMany(entries).size).toBe(0);
    expect(ctx.offers).toHaveLength(1);
    expect(ctx.offers[0]!.label).toBe("Messi via 3 articoli");
    expect(ctx.rows().map((r) => r.item.id)).toEqual([left]);
    expect(lotsOf(ctx.item(a))).toEqual([{ expiresOn: inDays(7), pieces: 1 }]);
    ctx.offers[0]!.undo();
    expect(ctx.rows()).toHaveLength(4);
  });

  test("the card the domain refuses stays, the others go", () => {
    const ctx = setup();
    const ok = ctx.bought("Latte");
    const bad = ctx.bought("Burro");
    const refused = ctx.actions.putAwayMany([
      { itemId: ok, lots: [{ expiresOn: inDays(7) }] },
      { itemId: bad, lots: [{ expiresOn: "ieri" }] },
    ]);
    expect([...refused.keys()]).toEqual([bad]);
    expect(ctx.offers[0]!.label).toStartWith("Messo via: Latte");
    expect(ctx.rows().map((r) => r.item.id)).toEqual([bad]);
  });

  test("skip and do not follow close the sheet, each with its undo", () => {
    const ctx = setup();
    const skipped = ctx.bought("Pane");
    const stopped = ctx.bought("Sacchetti");
    const one = card(ctx, skipped);
    one.tap("Salta");
    const two = card(ctx, stopped);
    two.tap("Non seguire");
    expect(one.closed).toEqual(["close"]);
    expect(ctx.offers.map((o) => o.label)).toEqual(["Saltato: Pane", "Non seguito: Sacchetti"]);
    expect(ctx.rows()).toHaveLength(0);
    expect(ctx.item(skipped).track).toBeNull();
    expect(ctx.item(stopped).track).toBe("none");
    ctx.offers[1]!.undo();
    expect(ctx.rows().map((r) => r.item.id)).toEqual([stopped]);
  });

  test("the bar counts the cards ready, says what waits, and is off with none", () => {
    expect(textContent(<PutAwayBar ready={4} waiting={0} onConfirm={() => {}} />)).toBe("Metti 4 in dispensa");
    expect(textContent(<PutAwayBar ready={4} waiting={2} onConfirm={() => {}} />)).toContain("2 articoli restano qui finché non scrivi la data");
    const none = collectNodes(<PutAwayBar ready={0} waiting={3} onConfirm={() => {}} />).find((n) => n.type === "button")!;
    expect(none.props.disabled).toBe(true);
    expect(textContent(none)).toBe("Scrivi le date");
  });

  test("the banner counts, and is not there with nothing to put away", () => {
    expect(collectNodes(<PutAwayBanner count={0} />)).toHaveLength(0);
    expect(textContent(<PutAwayBanner count={1} />)).toBe("Metti via la spesa1 articolo");
    expect(textContent(<PutAwayBanner count={3} />)).toContain("3 articoli");
  });
});
