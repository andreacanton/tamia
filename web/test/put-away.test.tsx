/** @jsxImportSource preact */
import { describe, expect, test } from "bun:test";
import { addInterval, DomainError, putAwayView, type Item } from "@tamia/domain";
import { EMPTY_DRAFT, PutAwayBanner, PutAwayCardView, type CardDraft } from "../src/components/put-away-list.tsx";
import { localDay } from "../src/format.ts";
import { cardForm, durationChoices, expiryLabel, putAwayActions, putAwayLabel, typedPieces } from "../src/put-away.ts";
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
  let draft = { ...EMPTY_DRAFT, ...start };
  const opened: string[] = [];
  const nodes = () =>
    collectNodes(
      <PutAwayCardView
        row={ctx.rows().find((r) => r.item.id === id)!}
        today={today}
        actions={ctx.actions}
        onOpen={(itemId) => opened.push(itemId)}
        draft={draft}
        onDraft={(change) => (draft = { ...draft, ...change })}
      />,
    );
  const buttons = () => nodes().filter((n) => n.type === "button");
  return {
    opened,
    draft: () => draft,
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

describe("put away cards", () => {
  test("never chosen: durations, a date, counting, skip and do not follow", () => {
    const ctx = setup();
    const id = ctx.bought("Panna");
    const c = card(ctx, id);
    expect(c.buttons()).toEqual(["Panna", "3 giorni", "1 settimana", "2 settimane", "1 mese", "Data…", "Conta i pezzi", "Salta", "Non seguire"]);
    expect(c.text()).toContain("Comprato oggi");
    expect(c.inputs()).toHaveLength(0);
    c.tap("Panna");
    expect(c.opened).toEqual([id]);

    c.tap("1 settimana");
    expect(ctx.item(id)).toMatchObject({ track: "expiry", expiresOn: inDays(7), shelfDays: 7 });
    expect(ctx.offers[0]!.label).toStartWith("Messo via: Panna · scade ");
    expect(ctx.rows()).toHaveLength(0);
    ctx.offers[0]!.undo();
    expect(ctx.rows()).toHaveLength(1);
  });

  test("counting writes nothing until the pieces are put away", () => {
    const ctx = setup();
    const id = ctx.bought("Spugne");
    const c = card(ctx, id);
    c.tap("Conta i pezzi");
    expect(ctx.item(id).track).toBeNull();
    expect(c.buttons()).toContain("Aggiungi 1");
    c.tap("+");
    c.tap("+");
    c.tap("Aggiungi 3");
    expect(ctx.item(id)).toMatchObject({ track: "count", stock: 3, expiresOn: null });
    expect(ctx.offers[0]!.label).toBe("Messo via: Spugne · ne restano 3");
  });

  test("counted: says what is at home and adds to it", () => {
    const ctx = setup();
    const id = ctx.bought("Caffè", { track: "count", stock: 2 });
    const c = card(ctx, id, { pieces: "4" });
    expect(c.text()).toContain("Ne restano 2");
    expect(c.buttons()).toEqual(["Caffè", "−", "+", "Aggiungi 4", "Salta"]);
    c.tap("Aggiungi 4");
    expect(ctx.item(id).stock).toBe(6);
  });

  test("both: a duration puts away pieces and date together", () => {
    const ctx = setup();
    const id = ctx.bought("Yogurt", { track: "both", stock: 1, expiresOn: inDays(2) });
    const c = card(ctx, id, { pieces: "3" });
    expect(c.buttons().some((b) => b.startsWith("Aggiungi"))).toBe(false);
    c.tap("2 settimane");
    // The nearer date at home stands, and the toast says so.
    expect(ctx.item(id)).toMatchObject({ stock: 4, expiresOn: inDays(2), shelfDays: 14 });
    expect(ctx.offers[0]!.label).toBe(putAwayLabel(ctx.item(id), today));
    expect(ctx.offers[0]!.label).toContain(expiryLabel(inDays(2), today));
  });

  test("a proposal stands first with its day in words", () => {
    const ctx = setup();
    const id = ctx.bought("Ricotta", { track: "expiry" });
    ctx.actions.putAway(id, { days: 5 });
    // Bought after it was last put away, not within the same millisecond.
    Bun.sleepSync(2);
    ctx.store.dispatch({ type: "setState", itemId: id, state: "needed" });
    ctx.store.dispatch({ type: "check", itemId: id });
    const buttons = card(ctx, id).buttons();
    expect(buttons[1]).toStartWith("5 giorni");
    expect(buttons[1]).toEndWith(", come l'ultima volta");
    expect(buttons.slice(2)).toEqual(["3 giorni", "1 settimana", "2 settimane", "1 mese", "Data…", "Salta"]);
  });

  test("the date input opens, and a refusal is shown on the card", () => {
    const ctx = setup();
    const id = ctx.bought("Burro");
    const c = card(ctx, id);
    c.tap("Data…");
    expect(c.inputs()[0]!.props.type).toBe("date");
    c.tap("Metti via");
    expect(c.draft().error).toBe("La data di scadenza non è valida.");
    expect(c.text()).toContain("La data di scadenza non è valida.");
    expect(ctx.offers).toHaveLength(0);

    const counted = card(ctx, id, { counting: true, pieces: "0" });
    expect(counted.buttons()).toContain("Aggiungi");
    counted.tap("Aggiungi");
    expect(counted.draft().error).not.toBeNull();
    expect(() => ctx.actions.putAway(id, { pieces: 0 })).toThrow(DomainError);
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

  test("the banner counts, and is not there with nothing to put away", () => {
    expect(collectNodes(<PutAwayBanner count={0} />)).toHaveLength(0);
    expect(textContent(<PutAwayBanner count={1} />)).toBe("Metti via la spesa1 articolo");
    expect(textContent(<PutAwayBanner count={3} />)).toContain("3 articoli");
  });
});
