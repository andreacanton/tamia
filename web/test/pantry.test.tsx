/** @jsxImportSource preact */
import { describe, expect, test } from "bun:test";
import type { Item } from "@tamia/domain";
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
  type PantryDraft,
} from "../src/use-item-draft.ts";
import { collectNodes, textContent } from "./vnode.ts";

const noopTransport: Transport = {
  push: async () => {},
  pull: async () => ({ events: [], seq: 0, more: false }),
};

const empty: PantryDraft = { track: null, expiresOn: "", halfDate: false, noticeDays: 3, stock: "", stockMin: "" };

function setup() {
  const store = createStore({ clientId: "c1", transport: noopTransport, persistence: createMemoryPersistence() });
  const itemId = store.dispatch({ type: "add", text: "Passata" })[0]!.entityId;
  const item = () => store.getState().domain.items.get(itemId)!;
  const edit = (fields: Partial<Item>) => store.dispatch({ type: "editItem", itemId, fields });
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

  test("counting proposes one piece once, and switching keeps what was typed", () => {
    expect(chooseTrack(empty, "expiry")).toMatchObject({ track: "expiry", stock: "" });
    expect(chooseTrack(empty, "none").stock).toBe("");
    const counted = chooseTrack(empty, "count");
    expect(counted.stock).toBe("1");
    expect(chooseTrack({ ...counted, stock: "" }, "both").stock).toBe("");
    const typed: PantryDraft = { ...chooseTrack(counted, "both"), stock: "4", stockMin: "2", expiresOn: "2026-05-01" };
    expect(chooseTrack(chooseTrack(typed, "none"), "both")).toEqual(typed);
    // A half typed date is gone with its input.
    expect(chooseTrack({ ...chooseTrack({ ...typed, halfDate: true }, "count") }, "both").halfDate).toBe(false);
  });

  test("steps whole numbers from 0 to 9999", () => {
    expect([stepStock("", 1), stepStock("", -1), stepStock("0", -1), stepStock("9999", 1), stepStock("1,5", 1)]).toEqual(["1", undefined, undefined, undefined, undefined]);
    expect(stepStock("3", -1)).toBe("2");
  });

  test("saves both, opens again as written, and saves only what the final choice uses", () => {
    const { item, save, withPantry } = setup();
    let opened = item();
    save(opened, withPantry(opened, { track: "both", stock: " 4 ", stockMin: "1", expiresOn: "2026-05-01", noticeDays: 7 }));
    expect(item()).toMatchObject({ track: "both", stock: 4, stockMin: 1, expiresOn: "2026-05-01", expiryNoticeDays: 7 });
    opened = item();
    expect(openPantry(opened)).toEqual({ ...empty, track: "both", stock: "4", stockMin: "1", expiresOn: "2026-05-01", noticeDays: 7 });
    save(opened, withPantry(opened, { track: "count", expiresOn: "2026-09-09", noticeDays: 14 }));
    expect(item()).toMatchObject({ track: "count", stock: 4, expiresOn: null, expiryNoticeDays: 7 });
    opened = item();
    save(opened, withPantry(opened, { track: "expiry", stock: "not used", stockMin: "8" }));
    expect(item()).toMatchObject({ track: "expiry", stock: null, stockMin: 1, expiresOn: null });
  });

  test("with no piece left no date is saved", () => {
    const { item, save, withPantry } = setup();
    save(item(), withPantry(item(), { track: "both", stock: "0", expiresOn: "2026-05-01" }));
    expect(item()).toMatchObject({ track: "both", stock: 0, expiresOn: null });
    const other = setup();
    other.edit({ track: "both", stock: 2, expiresOn: "2026-05-01" });
    other.save(other.item(), other.withPantry(other.item(), { stock: "0" }));
    expect(other.item()).toMatchObject({ stock: 0, expiresOn: null });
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
      [{ track: "expiry", halfDate: true }, "incompleta"],
      [{ track: "expiry", expiresOn: "1999-12-31" }, "tra il 2000 e il 2100"],
      [{ track: "expiry", expiresOn: "200000-01-01" }, "tra il 2000 e il 2100"],
    ];
    for (const [patch, message] of cases) expect(refused(patch)).toMatchObject({ ok: false, tab: "pantry", error: expect.stringContaining(message) });
    expect(saveDraft(store, opened, { ...openDraft(opened), threshold: "abc" })).toMatchObject({ ok: false, tab: "details" });
    expect(store.getState().log.length).toBe(log);
    // What the choice does not use is not checked.
    expect(pantryFields({ ...empty, track: "none", stock: "x", halfDate: true }, opened)).toMatchObject({ track: "none", stock: null, expiresOn: null });
  });

  test("a memo saves no pantry, whatever was typed before choosing it", () => {
    const { item, save, withPantry } = setup();
    const opened = item();
    save(opened, { ...withPantry(opened, { track: "count", stock: "" }), state: "reminder" });
    expect(item()).toMatchObject({ state: "reminder", track: null, stock: null });
  });

  test("a change made meanwhile on another phone survives", () => {
    const { item, edit, withPantry, written } = setup();
    edit({ track: "both", stock: 3, expiresOn: "2026-05-01" });
    const opened = item();
    edit({ stock: 1, expiresOn: "2026-06-01" });
    expect(written(opened, { ...openDraft(opened), note: "Scorta" })).toEqual(["note"]);
    expect(written(opened, withPantry(opened, { stockMin: "2" }))).toEqual(["stockMin"]);
    expect(item()).toMatchObject({ stock: 1, stockMin: 2, expiresOn: "2026-06-01" });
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

  test("each choice shows its own fields; never set has none pressed and a hint", () => {
    const unset = render(empty);
    expect(unset.names).toEqual([]);
    expect(unset.pressed).toEqual([]);
    expect(unset.text).toContain("in casa");
    expect(render({ ...empty, track: "none" }).pressed).toEqual(["Niente"]);
    expect(render({ ...empty, track: "expiry" }).names).toEqual(["expires-on", "expiry-notice-days"]);
    expect(render({ ...empty, track: "count" }).names).toEqual(["stock", "stock-min"]);
    const both = render({ ...empty, track: "both", stock: "2" });
    expect(both.names).toEqual(["stock", "stock-min", "expires-on", "expiry-notice-days"]);
    expect(both.named("expires-on").props.disabled).toBe(false);
    expect(both.text).toContain("Vuoto: quando sono finiti.");
  });

  test("with no piece left the date is disabled and says why; the typed one is kept", () => {
    const view = render({ ...empty, track: "both", stock: "0", expiresOn: "2026-05-01" });
    expect(view.named("expires-on").props).toMatchObject({ disabled: true, value: "" });
    expect(view.text).toContain("non c'è niente che scada");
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
    click(view.button("Entrambe"));
    expect(view.changes.map((c) => [c.track, c.stock])).toEqual([["count", "0"], ["both", "1"]]);
    const dated = render({ ...empty, track: "expiry" });
    const blur = dated.named("expires-on").props.onBlur as (e: unknown) => void;
    blur({ currentTarget: { value: "", validity: { badInput: false } } });
    blur({ currentTarget: { value: "", validity: { badInput: true } } });
    expect(dated.changes).toEqual([{ ...empty, track: "expiry", halfDate: true }]);
  });
});
