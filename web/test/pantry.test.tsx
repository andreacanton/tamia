/** @jsxImportSource preact */
import { describe, expect, test } from "bun:test";
import { lotsOf, type Item, type ItemEdit } from "@tamia/domain";
import { PantryFields } from "../src/components/pantry-fields.tsx";
import { createMemoryPersistence, createStore, type Transport } from "../src/store/index.ts";
import {
  chooseTrack,
  openDraft,
  openPantry,
  pantryFields,
  saveDraft,
  stepStock,
  type ItemDraft,
  type LotFields,
  type PantryDraft,
} from "../src/use-item-draft.ts";
import { collectNodes, textContent } from "./vnode.ts";

const noopTransport: Transport = {
  push: async () => {},
  pull: async () => ({ events: [], seq: 0, more: false }),
};

const one: LotFields = { expiresOn: "", halfDate: false, pieces: "1" };
const empty: PantryDraft = { track: null, lots: [one], noticeDays: 3, stock: "1", stockMin: "" };
const lot = (expiresOn: string, pieces = "1"): LotFields => ({ expiresOn, halfDate: false, pieces });

function setup() {
  const store = createStore({ clientId: "c1", transport: noopTransport, persistence: createMemoryPersistence() });
  const itemId = store.dispatch({ type: "add", text: "Passata" })[0]!.entityId;
  const item = () => store.getState().domain.items.get(itemId)!;
  const edit = (fields: ItemEdit) => store.dispatch({ type: "editItem", itemId, fields });
  const withPantry = (opened: Item, patch: Partial<PantryDraft>): ItemDraft => {
    const draft = openDraft(opened);
    return { ...draft, pantry: { ...draft.pantry, ...patch } };
  };
  const save = (opened: Item, draft: ItemDraft) => {
    const res = saveDraft(store, opened, draft);
    if (!res.ok) throw new Error(res.error);
    return res.events;
  };
  const written = (opened: Item, draft: ItemDraft) => save(opened, draft).map((e) => e.field).sort();
  return { store, item, edit, withPantry, save, written };
}

describe("pantry draft", () => {
  test("opens empty on an item never set, and saving it untouched writes nothing", () => {
    const { item, save } = setup();
    expect(openPantry(item())).toEqual(empty);
    expect(save(item(), openDraft(item()))).toEqual([]);
  });

  test("one piece is proposed, and switching keeps what was typed", () => {
    expect(chooseTrack(empty, "expiry")).toEqual({ ...empty, track: "expiry" });
    expect(chooseTrack(empty, "count").stock).toBe("1");
    const typed: PantryDraft = { ...chooseTrack(empty, "both"), lots: [lot("2026-05-01", "4"), lot("2026-06-01", "2")], stockMin: "2" };
    const counted = chooseTrack(typed, "count");
    expect(counted.stock).toBe("6");
    expect(chooseTrack(counted, "both").lots).toEqual(typed.lots);
    expect(chooseTrack(chooseTrack(typed, "none"), "both").lots).toEqual(typed.lots);
    // Another number is no longer that of those dates.
    expect(chooseTrack({ ...counted, stock: "5" }, "both").lots).toEqual([lot("2026-05-01", "5")]);
    // A half typed date is gone with its input.
    const half = { ...typed, lots: [{ ...lot(""), halfDate: true }] };
    expect(chooseTrack(chooseTrack(half, "count"), "both").lots[0]!.halfDate).toBe(false);
  });

  test("steps whole numbers from 0 to 9999", () => {
    expect([stepStock("", 1), stepStock("", -1), stepStock("0", -1), stepStock("9999", 1), stepStock("1,5", 1)]).toEqual(["1", undefined, undefined, undefined, undefined]);
    expect(stepStock("3", -1)).toBe("2");
  });

  test("saves several dates, opens again as written, and saves only what the final choice uses", () => {
    const { item, save, withPantry } = setup();
    let opened = item();
    save(opened, withPantry(opened, { track: "both", lots: [lot("2026-06-01", " 4 "), lot("2026-05-01", "1")], stockMin: "1", noticeDays: 7 }));
    expect(item()).toMatchObject({ track: "both", stockMin: 1, expiryNoticeDays: 7, lots: [{ expiresOn: "2026-05-01", pieces: 1 }, { expiresOn: "2026-06-01", pieces: 4 }] });
    opened = item();
    expect(openPantry(opened)).toEqual({ track: "both", lots: [lot("2026-05-01", "1"), lot("2026-06-01", "4")], stock: "5", stockMin: "1", noticeDays: 7 });
    save(opened, { ...openDraft(opened), pantry: { ...chooseTrack(openPantry(opened), "count"), noticeDays: 14 } });
    expect(item()).toMatchObject({ track: "count", lots: [{ expiresOn: null, pieces: 5 }], expiryNoticeDays: 7 });
    opened = item();
    save(opened, withPantry(opened, { track: "expiry", stock: "not used", stockMin: "8" }));
    expect(item()).toMatchObject({ track: "expiry", stockMin: 1, lots: [] });
  });

  test("a date is changed, added and removed", () => {
    const { item, edit, save, withPantry } = setup();
    edit({ track: "expiry", lots: [{ expiresOn: "2026-05-01", pieces: 1 }, { expiresOn: "2026-06-01", pieces: 1 }] });
    save(item(), withPantry(item(), { lots: [lot("2026-05-03"), lot("2026-07-01"), lot("")] }));
    expect(lotsOf(item()).map((l) => l.expiresOn)).toEqual(["2026-05-03", "2026-07-01"]);
  });

  test("with no piece left no date is saved", () => {
    const { item, edit, save, withPantry } = setup();
    save(item(), withPantry(item(), { track: "both", lots: [lot("2026-05-01", "0")] }));
    expect(item()).toMatchObject({ track: "both", lots: [] });
    expect(openPantry(item())).toMatchObject({ lots: [lot("", "0")], stock: "0" });
    edit({ lots: [{ expiresOn: "2026-05-01", pieces: 2 }, { expiresOn: "2026-06-01", pieces: 1 }] });
    save(item(), withPantry(item(), { lots: [lot("2026-05-01", "0"), lot("2026-06-01")] }));
    expect(item().lots).toEqual([{ expiresOn: "2026-06-01", pieces: 1 }]);
  });

  test("bad input is refused on the pantry tab and saves nothing", () => {
    const { store, item, withPantry } = setup();
    const opened = item();
    const log = store.getState().log.length;
    const refused = (patch: Partial<PantryDraft>) => saveDraft(store, opened, { ...withPantry(opened, patch), note: "x" });
    const cases: [Partial<PantryDraft>, string][] = [
      [{ track: "count", stock: "" }, "quanti pezzi"],
      [{ track: "count", stock: "1,5" }, "numero intero"],
      [{ track: "count", stock: "-1" }, "numero intero"],
      [{ track: "count", stock: "10000" }, "numero intero"],
      [{ track: "count", stock: "1", stockMin: "due" }, "soglia dei pezzi"],
      [{ track: "both", lots: [lot("2026-05-01"), lot("", "x")] }, "numero intero"],
      [{ track: "expiry", lots: [{ ...one, halfDate: true }] }, "incompleta"],
      [{ track: "expiry", lots: [lot("1999-12-31")] }, "tra il 2000 e il 2100"],
      [{ track: "expiry", lots: [lot("2026-05-01"), lot("200000-01-01")] }, "tra il 2000 e il 2100"],
    ];
    for (const [patch, message] of cases) expect(refused(patch)).toMatchObject({ ok: false, tab: "pantry", error: expect.stringContaining(message) });
    expect(saveDraft(store, opened, { ...openDraft(opened), threshold: "abc" })).toMatchObject({ ok: false, tab: "details" });
    expect(store.getState().log.length).toBe(log);
    // What the choice does not use is not checked.
    expect(pantryFields({ ...empty, track: "none", stock: "x", lots: [{ ...one, halfDate: true }] }, opened)).toMatchObject({ track: "none", lots: [] });
  });

  test("a memo saves no pantry, whatever was typed before choosing it", () => {
    const { item, save, withPantry } = setup();
    const opened = item();
    save(opened, { ...withPantry(opened, { track: "count", stock: "" }), state: "reminder" });
    expect(item()).toMatchObject({ state: "reminder", track: null, lots: [] });
  });

  test("a change made meanwhile on another phone survives", () => {
    const { item, edit, withPantry, written } = setup();
    edit({ track: "both", lots: [{ expiresOn: "2026-05-01", pieces: 3 }] });
    const opened = item();
    const there = [{ expiresOn: "2026-06-01", pieces: 1 }];
    edit({ lots: there });
    expect(written(opened, { ...openDraft(opened), note: "Scorta" })).toEqual(["note"]);
    expect(written(opened, withPantry(opened, { stockMin: "2" }))).toEqual(["stockMin"]);
    expect(item()).toMatchObject({ stockMin: 2, lots: there });
  });
});

describe("pantry fields", () => {
  const render = (pantry: PantryDraft, storedNotice = 3) => {
    const changes: PantryDraft[] = [];
    const nodes = collectNodes(<PantryFields pantry={pantry} storedNotice={storedNotice} onChange={(next) => changes.push(next)} />);
    const names = nodes.filter((n) => n.type === "input" || n.type === "select").map((n) => n.props.name);
    const named = (name: string) => nodes.find((n) => n.props.name === name)!;
    const button = (label: string) => nodes.find((n) => n.type === "button" && (textContent(n) === label || n.props["aria-label"] === label))!;
    const pressed = nodes.filter((n) => n.props["aria-pressed"] === true).map(textContent);
    return { nodes, names, named, button, pressed, changes, text: textContent(nodes[0]) };
  };

  test("each state of what is followed shows its own fields; nothing followed shows the count at 0 and a date to add", () => {
    for (const unset of [render(empty), render({ ...empty, track: "none" })]) {
      expect(unset.names).toEqual(["stock"]);
      expect(unset.named("stock").props.value).toBe("0");
      expect(unset.button("+ Scadenza")).toBeDefined();
      expect(unset.button("Non seguire più")).toBeUndefined();
    }
    const dated = render({ ...empty, track: "expiry" });
    expect(dated.names).toEqual(["expires-on", "expiry-notice-days"]);
    expect(dated.button("+ Quantità")).toBeDefined();
    const counted = render({ ...empty, track: "count" });
    expect(counted.names).toEqual(["stock", "stock-min"]);
    expect(counted.button("+ Scadenza")).toBeDefined();
    expect(counted.button("Non seguire più")).toBeDefined();
    const both = render({ ...empty, track: "both" });
    expect(both.names).toEqual(["lot-pieces", "expires-on", "stock-min", "expiry-notice-days"]);
    expect(both.button("Togli la scadenza 1")).toBeUndefined();
    expect(both.button("Senza scadenze")).toBeDefined();
    expect(both.named("expires-on").props.disabled).toBe(false);
    expect(both.text).toContain("Vuoto: quando sono finiti.");
  });

  test("with no piece left the date is disabled and says why; the typed one is kept", () => {
    const view = render({ ...empty, track: "both", lots: [lot("2026-05-01", "0")] });
    expect(view.named("expires-on").props).toMatchObject({ disabled: true, value: "" });
    expect(view.text).toContain("non c'è niente che scada");
  });

  test("dates are added and removed", () => {
    const click = (n: { props: Record<string, unknown> }) => (n.props.onClick as () => void)();
    const lots = [lot("2026-05-01"), lot("2026-06-01", "2")];
    const view = render({ ...empty, track: "both", lots });
    expect(view.names.filter((n) => n === "expires-on")).toHaveLength(2);
    expect(view.text).toContain("Scadenza 2");
    click(view.button("+ Altra scadenza"));
    click(view.button("Togli la scadenza 1"));
    click(view.button("Un pezzo in più in casa 2"));
    expect(view.changes.map((c) => c.lots)).toEqual([[...lots, one], [lots[1]!], [lots[0]!, lot("2026-06-01", "3")]]);
  });

  test("the notice offered includes the stored one", () => {
    const view = render({ ...empty, track: "expiry" }, 45);
    const options = collectNodes(view.named("expiry-notice-days").props.children).map(textContent);
    expect(options).toContain("45 giorni prima");
    expect(view.named("expiry-notice-days").props.value).toBe("3");
  });

  test("buttons and the date input change the draft", () => {
    const click = (n: { props: Record<string, unknown> }) => (n.props.onClick as () => void)();
    const view = render({ ...empty, track: "count", stock: "1" });
    expect(view.button("Un pezzo in più in casa").props.disabled).toBe(false);
    click(view.button("Un pezzo in meno in casa"));
    click(view.button("+ Scadenza"));
    click(view.button("Non seguire più"));
    expect(view.changes.map((c) => [c.track, c.stock])).toEqual([["count", "0"], ["both", "1"], ["none", "1"]]);
    // Counting a piece of what is followed by nothing makes it followed by its count.
    const unset = render(empty);
    (unset.named("stock").props.onInput as (e: unknown) => void)({ currentTarget: { value: "2" } });
    expect(unset.changes.map((c) => [c.track, c.stock])).toEqual([["count", "2"]]);
    const dated = render({ ...empty, track: "expiry" });
    const blur = dated.named("expires-on").props.onBlur as (e: unknown) => void;
    blur({ currentTarget: { value: "", validity: { badInput: false } } });
    blur({ currentTarget: { value: "", validity: { badInput: true } } });
    expect(dated.changes).toEqual([{ ...empty, track: "expiry", lots: [{ ...one, halfDate: true }] }]);
  });
});
