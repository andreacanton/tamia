/** @jsxImportSource preact */
import { describe, expect, test } from "bun:test";
import { addInterval, DomainError, putAwayView, type Item } from "@tamia/domain";
import { PutAwayBanner, PutAwayBar, PutAwayCard } from "../src/components/put-away-list.tsx";
import { localDay } from "../src/format.ts";
import { cardForm, durationChoices, entryOf, expiryLabel, initialDraft, putAwayActions, putAwayLabel, typedPieces, type CardDraft } from "../src/put-away.ts";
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
  const bought = (name: string, fields: Partial<Item> = {}) => {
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

/** The card of one purchase, with what it shows and what its buttons change in the draft. */
function card(ctx: ReturnType<typeof setup>, id: string, start: Partial<CardDraft> = {}) {
  const row = () => ctx.rows().find((r) => r.item.id === id)!;
  let draft: CardDraft = { ...initialDraft(row()), ...start };
  const opened: string[] = [];
  const nodes = () =>
    collectNodes(
      <PutAwayCard
        row={row()}
        today={today}
        actions={ctx.actions}
        onOpen={(itemId: string) => opened.push(itemId)}
        draft={draft}
        onDraft={(change: Partial<CardDraft>) => (draft = { ...draft, ...change })}
      />,
    );
  const buttons = () => nodes().filter((n) => n.type === "button");
  return {
    opened,
    draft: () => draft,
    entry: () => entryOf(row(), draft),
    text: () => textContent(nodes()[0]),
    buttons: () => buttons().map((n) => textContent(n)),
    inputs: () => nodes().filter((n) => n.type === "input"),
    tap(label: string) {
      const found = buttons().find((n) => textContent(n).startsWith(label));
      if (!found) throw new Error(`no button ${label}`);
      (found.props.onClick as () => void)();
    },
  };
}

describe("duration choices", () => {
  const list = (suggested: number | null) => durationChoices(suggested).map((c) => `${c.proposed ? "*" : ""}${c.label}`);

  test("the four usual ones, in order, with none proposed the first time", () => {
    expect(list(null)).toEqual(["3 giorni", "1 settimana", "2 settimane", "1 mese"]);
    expect(durationChoices(null).map((c) => c.days)).toEqual([3, 7, 14, 30]);
  });

  test("the one of last time comes first, not twice", () => {
    expect(list(14)).toEqual(["*2 settimane", "3 giorni", "1 settimana", "1 mese"]);
    expect(list(30)).toEqual(["*1 mese", "3 giorni", "1 settimana", "2 settimane"]);
  });

  test("another duration is an extra button", () => {
    expect(list(5)).toEqual(["*5 giorni", "3 giorni", "1 settimana", "2 settimane", "1 mese"]);
    expect(list(1)[0]).toBe("*1 giorno");
  });
});

describe("what a card asks", () => {
  test("follows the item, or both ways while nothing was chosen", () => {
    expect(cardForm(null, false)).toEqual({ pieces: false, dates: true, choosing: true });
    expect(cardForm(null, true)).toEqual({ pieces: true, dates: false, choosing: true });
    expect(cardForm("expiry", false)).toEqual({ pieces: false, dates: true, choosing: false });
    expect(cardForm("count", false)).toEqual({ pieces: true, dates: false, choosing: false });
    expect(cardForm("both", false)).toEqual({ pieces: true, dates: true, choosing: false });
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

test("a card with Data… open and no date is not ready, also with a duration of last time", () => {
  const row = { item: { id: "a", track: "expiry" }, boughtAt: 1, suggestedDays: 7 } as unknown as Parameters<typeof entryOf>[0];
  expect(entryOf(row, initialDraft(row))).toMatchObject({ days: 7 });
  expect(entryOf(row, { ...initialDraft(row), dateOpen: true })).toBeNull();
  expect(entryOf(row, { ...initialDraft(row), dateOpen: true, date: "2026-03-10" })).toMatchObject({ expiresOn: "2026-03-10" });
});

describe("put away cards", () => {
  test("never chosen: durations, a date, counting, skip and do not follow; nothing is ready until one is chosen", () => {
    const ctx = setup();
    const id = ctx.bought("Panna");
    const c = card(ctx, id);
    expect(c.buttons()).toEqual(["Panna", "3 giorni", "1 settimana", "2 settimane", "1 mese", "Data…", "Conta i pezzi", "Salta", "Non seguire"]);
    expect(c.text()).toContain("Comprato oggi");
    expect(c.inputs()).toHaveLength(0);
    c.tap("Panna");
    expect(c.opened).toEqual([id]);
    expect(c.entry()).toBeNull();

    c.tap("1 settimana");
    expect(c.draft().days).toBe(7);
    expect(c.entry()).toEqual({ itemId: id, days: 7, pieces: undefined });
    // A tap on the chosen one takes it back, and a tap does not write anything.
    c.tap("1 settimana");
    expect(c.entry()).toBeNull();
    expect(ctx.rows()).toHaveLength(1);
    expect(ctx.offers).toHaveLength(0);
  });

  test("counting writes nothing until the pieces are put away", () => {
    const ctx = setup();
    const id = ctx.bought("Spugne");
    const c = card(ctx, id);
    c.tap("Conta i pezzi");
    expect(ctx.item(id).track).toBeNull();
    c.tap("+");
    c.tap("+");
    expect(c.entry()).toEqual({ itemId: id, pieces: 3 });
    expect(ctx.item(id).track).toBeNull();
    ctx.actions.putAwayMany([c.entry()!]);
    expect(ctx.item(id)).toMatchObject({ track: "count", stock: 3, expiresOn: null });
    expect(ctx.offers[0]!.label).toBe("Messo via: Spugne · ne restano 3");
  });

  test("counted: says what is at home, and is ready with its pieces", () => {
    const ctx = setup();
    const id = ctx.bought("Caffè", { track: "count", stock: 2 });
    const c = card(ctx, id, { pieces: "4" });
    expect(c.text()).toContain("Ne restano 2");
    expect(c.buttons()).toEqual(["Caffè", "−", "+", "Salta"]);
    expect(c.entry()).toEqual({ itemId: id, pieces: 4 });
    ctx.actions.putAwayMany([c.entry()!]);
    expect(ctx.item(id).stock).toBe(6);
  });

  test("both: a duration puts away pieces and date together", () => {
    const ctx = setup();
    const id = ctx.bought("Yogurt", { track: "both", stock: 1, expiresOn: inDays(2) });
    const c = card(ctx, id, { pieces: "3" });
    expect(c.entry()).toBeNull();
    c.tap("2 settimane");
    expect(c.entry()).toEqual({ itemId: id, days: 14, pieces: 3 });
    ctx.actions.putAwayMany([c.entry()!]);
    // The nearer date at home stands, and the toast says so.
    expect(ctx.item(id)).toMatchObject({ stock: 4, expiresOn: inDays(2), shelfDays: 14 });
    expect(ctx.offers[0]!.label).toBe(putAwayLabel(ctx.item(id), today));
    expect(ctx.offers[0]!.label).toContain(expiryLabel(inDays(2), today));
  });

  test("a proposal stands first, with its day in words, and is already chosen", () => {
    const ctx = setup();
    const id = ctx.bought("Ricotta", { track: "expiry" });
    ctx.actions.putAway(id, { days: 5 });
    // Bought after it was last put away, not within the same millisecond.
    Bun.sleepSync(2);
    ctx.store.dispatch({ type: "setState", itemId: id, state: "needed" });
    ctx.store.dispatch({ type: "check", itemId: id });
    const c = card(ctx, id);
    const buttons = c.buttons();
    expect(buttons[1]).toStartWith("5 giorni");
    expect(buttons[1]).toEndWith(", come l'ultima volta");
    expect(buttons.slice(2)).toEqual(["3 giorni", "1 settimana", "2 settimane", "1 mese", "Data…", "Salta"]);
    expect(c.entry()).toEqual({ itemId: id, days: 5, pieces: undefined });
  });

  test("a typed date is ready once it is typed, and a refusal stays on the card", () => {
    const ctx = setup();
    const id = ctx.bought("Burro");
    const c = card(ctx, id);
    c.tap("Data…");
    expect(c.inputs()[0]!.props.type).toBe("date");
    expect(c.entry()).toBeNull();
    c.tap("1 mese");
    expect(c.draft()).toMatchObject({ days: 30, dateOpen: false });
    c.tap("Data…");
    (c.inputs()[0]!.props.onInput as (e: unknown) => void)({ currentTarget: { value: inDays(40) } });
    expect(c.entry()).toEqual({ itemId: id, expiresOn: inDays(40), pieces: undefined });

    const bad = ctx.actions.putAwayMany([{ itemId: id, expiresOn: "ieri" }]);
    expect(bad.get(id)).toBe("La data di scadenza non è valida.");
    expect(ctx.offers).toHaveLength(0);
    expect(() => ctx.actions.putAway(id, { pieces: 0 })).toThrow(DomainError);
  });

  test("the cards ready are put away together, with one toast and one undo", () => {
    const ctx = setup();
    const a = ctx.bought("Latte");
    const b = ctx.bought("Ricotta");
    const left = ctx.bought("Hummus");
    const caffe = ctx.bought("Caffè", { track: "count", stock: 1 });
    const entries = [
      card(ctx, a, { days: 7 }).entry(),
      card(ctx, b, { days: 14 }).entry(),
      card(ctx, left, { days: null }).entry(),
      card(ctx, caffe).entry(),
    ].flatMap((e) => e ?? []);
    expect(entries).toHaveLength(3);
    expect(ctx.actions.putAwayMany(entries).size).toBe(0);
    expect(ctx.offers).toHaveLength(1);
    expect(ctx.offers[0]!.label).toBe("Messi via 3 articoli");
    expect(ctx.rows().map((r) => r.item.id)).toEqual([left]);
    expect(ctx.item(a).expiresOn).toBe(inDays(7));
    ctx.offers[0]!.undo();
    expect(ctx.rows()).toHaveLength(4);
  });

  test("the card the domain refuses stays, the others go", () => {
    const ctx = setup();
    const ok = ctx.bought("Latte");
    const bad = ctx.bought("Burro");
    const refused = ctx.actions.putAwayMany([
      { itemId: ok, days: 7 },
      { itemId: bad, expiresOn: "ieri" },
    ]);
    expect([...refused.keys()]).toEqual([bad]);
    expect(ctx.offers[0]!.label).toStartWith("Messo via: Latte");
    expect(ctx.rows().map((r) => r.item.id)).toEqual([bad]);
  });

  test("skip and do not follow, each with its undo", () => {
    const ctx = setup();
    const skipped = ctx.bought("Pane");
    const stopped = ctx.bought("Sacchetti");
    card(ctx, skipped).tap("Salta");
    card(ctx, stopped).tap("Non seguire");
    expect(ctx.offers.map((o) => o.label)).toEqual(["Saltato: Pane", "Non seguito: Sacchetti"]);
    expect(ctx.rows()).toHaveLength(0);
    expect(ctx.item(skipped).track).toBeNull();
    expect(ctx.item(stopped).track).toBe("none");
    ctx.offers[1]!.undo();
    expect(ctx.rows().map((r) => r.item.id)).toEqual([stopped]);
  });

  test("the bar counts the cards ready, and waits with none", () => {
    expect(textContent(<PutAwayBar ready={4} onConfirm={() => {}} />)).toBe("Metti 4 in dispensa");
    const none = collectNodes(<PutAwayBar ready={0} onConfirm={() => {}} />).find((n) => n.type === "button")!;
    expect(none.props.disabled).toBe(true);
    expect(textContent(none)).toBe("Scegli le scadenze");
  });

  test("the banner counts, and is not there with nothing to put away", () => {
    expect(collectNodes(<PutAwayBanner count={0} />)).toHaveLength(0);
    expect(textContent(<PutAwayBanner count={1} />)).toBe("Metti via la spesa1 articolo");
    expect(textContent(<PutAwayBanner count={3} />)).toContain("3 articoli");
  });
});
