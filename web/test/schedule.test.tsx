/** @jsxImportSource preact */
import { describe, expect, test } from "bun:test";
import type { Item } from "@tamia/domain";
import { ScheduleFields, noticeLabel } from "../src/components/schedule-fields.tsx";
import { createMemoryPersistence, createStore, type Transport } from "../src/store/index.ts";
import {
  changeSchedule,
  chooseKind,
  effectiveNotice,
  noticeChoices,
  openDraft,
  openSchedule,
  saveDraft,
  setRepeats,
  scheduleFields,
  type ItemDraft,
  type ScheduleDraft,
} from "../src/use-item-draft.ts";
import { collectNodes, textContent } from "./vnode.ts";

const noopTransport: Transport = {
  push: async () => {},
  pull: async () => ({ events: [], seq: 0, more: false }),
};

const today = "2026-01-31";
const empty: ScheduleDraft = { kind: "none", dueOn: "", every: "1", unit: "month", from: "done", noticeDays: 0, followsEvery: false };

function setup(state: Item["state"] = "reminder") {
  const store = createStore({ clientId: "c1", transport: noopTransport, persistence: createMemoryPersistence() });
  const itemId = store.dispatch({ type: "add", text: "Filtro caraffa" })[0]!.entityId;
  if (state !== "needed") store.dispatch({ type: "editItem", itemId, fields: { state } });
  const item = () => store.getState().domain.items.get(itemId)!;
  const save = (opened: Item, draft: ItemDraft) => {
    const res = saveDraft(store, opened, draft);
    if (!res.ok) throw new Error(res.error);
    return res.events;
  };
  const withSchedule = (opened: Item, patch: Partial<ScheduleDraft>): ItemDraft => {
    const draft = openDraft(opened);
    return { ...draft, schedule: { ...draft.schedule, ...patch } };
  };
  return { store, itemId, item, save, withSchedule };
}

describe("schedule draft", () => {
  test("choosing a kind proposes a date, which follows Ogni until the user writes one", () => {
    expect(chooseKind(empty, "once", today)).toMatchObject({ kind: "once", dueOn: today });
    let repeating = chooseKind(empty, "repeat", today);
    expect(repeating).toMatchObject({ kind: "repeat", every: "1", unit: "month", from: "done", dueOn: "2026-02-28" });
    repeating = changeSchedule(repeating, { every: "3" }, today);
    expect(repeating.dueOn).toBe("2026-04-30");
    repeating = changeSchedule(repeating, { unit: "week" }, today);
    expect(repeating.dueOn).toBe("2026-02-21");
    // Half typed: the date stays.
    expect(changeSchedule(repeating, { every: "" }, today).dueOn).toBe("2026-02-21");
    const typed = changeSchedule(repeating, { dueOn: "2026-03-05" }, today);
    expect(changeSchedule(typed, { every: "5" }, today).dueOn).toBe("2026-03-05");
  });

  test("an existing date is kept between kinds, and Senza data gives back what was typed", () => {
    const once = changeSchedule(chooseKind(empty, "once", today), { dueOn: "2026-05-02" }, today);
    const repeating = changeSchedule(chooseKind(once, "repeat", today), { every: "2", unit: "year" }, today);
    expect(repeating.dueOn).toBe("2026-05-02");
    const back = chooseKind(chooseKind(repeating, "none", today), "repeat", today);
    expect(back).toEqual(repeating);
  });

  test("only notices shorter than the repetition are offered; the choice falls back to the longest", () => {
    const weekly: ScheduleDraft = { ...empty, kind: "repeat", unit: "week", noticeDays: 14 };
    expect(noticeChoices(weekly, 0)).toEqual([0, 1, 2, 3]);
    expect(effectiveNotice(weekly, 0)).toBe(3);
    // The choice is not forgotten while "Ogni" is being changed.
    expect(effectiveNotice({ ...weekly, every: "3" }, 0)).toBe(14);
    expect(noticeChoices({ ...weekly, unit: "day" }, 0)).toEqual([0]);
    expect(noticeChoices({ ...weekly, kind: "once" }, 0)).toEqual([0, 1, 2, 3, 7, 14, 30]);
    // A stored value outside the list is kept.
    expect(noticeChoices({ ...empty, kind: "once", noticeDays: 2 }, 45)).toEqual([0, 1, 2, 3, 7, 14, 30, 45]);
    expect(noticeLabel(45)).toBe("45 giorni prima");
    expect(noticeLabel(30)).toBe("1 mese prima");
  });

  test("converts to the stored fields, or says what is missing", () => {
    const repeating: ScheduleDraft = { ...empty, kind: "repeat", dueOn: "2026-04-01", every: " 3 ", from: "due", noticeDays: 7 };
    expect(scheduleFields(repeating, 0)).toEqual({ dueOn: "2026-04-01", repeat: { every: 3, unit: "month", from: "due" }, noticeDays: 7 });
    expect(scheduleFields({ ...repeating, kind: "once" }, 0)).toEqual({ dueOn: "2026-04-01", repeat: null, noticeDays: 7 });
    expect(scheduleFields({ ...repeating, kind: "none" }, 0)).toEqual({ dueOn: null, repeat: null, noticeDays: 0 });
    for (const every of ["", "0", "366", "1,5", "-1", "due"]) expect(scheduleFields({ ...repeating, every }, 0)).toContain("da 1 a 365");
    expect(scheduleFields({ ...repeating, dueOn: "" }, 0)).toBe("Scrivi la data della prossima volta.");
    expect(scheduleFields({ ...repeating, kind: "once", dueOn: "" }, 0)).toBe("Scrivi il giorno del promemoria.");
  });
});

describe("saving a schedule", () => {
  test("a new schedule is saved and opens again as written; Senza data clears it", () => {
    const { item, save, withSchedule } = setup();
    let opened = item();
    save(opened, withSchedule(opened, { kind: "repeat", dueOn: "2026-04-01", every: "3", from: "due", noticeDays: 7 }));
    expect(item()).toMatchObject({ dueOn: "2026-04-01", repeat: { every: 3, unit: "month", from: "due", anchor: "2026-04-01" }, noticeDays: 7 });
    opened = item();
    expect(openSchedule(opened)).toMatchObject({ kind: "repeat", dueOn: "2026-04-01", every: "3", unit: "month", from: "due", noticeDays: 7 });
    expect(save(opened, openDraft(opened))).toEqual([]);
    save(opened, withSchedule(opened, { kind: "none" }));
    expect(item()).toMatchObject({ dueOn: null, repeat: null, noticeDays: 0 });
  });

  test("an untouched schedule is not written over one changed meanwhile", () => {
    const { store, itemId, item, save } = setup();
    store.dispatch({ type: "editItem", itemId, fields: { dueOn: "2026-04-01", noticeDays: 2 } });
    const opened = item();
    store.dispatch({ type: "editItem", itemId, fields: { dueOn: "2026-06-01", noticeDays: 3 } });
    expect(save(opened, { ...openDraft(opened), note: "Scorta" }).map((e) => e.field)).toEqual(["note"]);
    expect(item()).toMatchObject({ dueOn: "2026-06-01", noticeDays: 3 });
  });

  test("an invalid schedule saves nothing; leaving memo saves whatever the fields hold", () => {
    const { store, item, save, withSchedule } = setup();
    const opened = item();
    const log = store.getState().log.length;
    const broken = withSchedule(opened, { kind: "repeat", every: "", dueOn: "" });
    expect(saveDraft(store, opened, { ...broken, note: "x" }).ok).toBe(false);
    expect(saveDraft(store, opened, withSchedule(opened, { kind: "once", dueOn: "1999-12-31" })).ok).toBe(false);
    expect(store.getState().log.length).toBe(log);
    save(opened, { ...broken, state: "needed" });
    expect(item()).toMatchObject({ state: "needed", dueOn: null, repeat: null, noticeDays: 0 });
  });

  test("an item that becomes a memo starts from an empty schedule and can get one in the same save", () => {
    const { item, save, withSchedule } = setup("needed");
    const opened = item();
    expect(openSchedule(opened)).toEqual(empty);
    save(opened, { ...withSchedule(opened, { kind: "once", dueOn: "2026-04-01" }), state: "reminder" });
    expect(item()).toMatchObject({ state: "reminder", dueOn: "2026-04-01", repeat: null, noticeDays: 0 });
  });
});

describe("schedule fields", () => {
  const render = (schedule: ScheduleDraft, doneOn: string | null = null) => {
    const changes: ScheduleDraft[] = [];
    const nodes = collectNodes(<ScheduleFields name="Filtro" onName={() => {}} schedule={schedule} storedNotice={0} doneOn={doneOn} today={today} onChange={(next) => changes.push(next)} />);
    const names = nodes.filter((n) => n.type === "input" || n.type === "select").map((n) => n.props.name);
    const button = (label: string) => nodes.find((n) => n.type === "button" && textContent(n) === label)!;
    const options = (name: string) =>
      collectNodes(nodes.find((n) => n.props.name === name)!.props.children)
        .filter((n) => n.type === "option")
        .map(textContent);
    return { nodes, names, button, options, changes, text: textContent(nodes[0]) };
  };

  test("each kind shows its own fields", () => {
    expect(render(empty).names).toEqual(["name", "due-on", undefined]);
    expect(render({ ...empty, kind: "once" }).names).toEqual(["name", "due-on", undefined, "notice-days"]);
    const repeating = render({ ...empty, kind: "repeat" });
    expect(repeating.names).toEqual(["name", "due-on", undefined, "every", "every-unit", "notice-days"]);
    expect(repeating.button("Quando lo faccio").props["aria-pressed"]).toBe(true);
    expect(repeating.text).toContain("si conta da quando lo spunti");
    expect(render({ ...empty, kind: "repeat", from: "due" }).text).toContain("anche se lo spunti in ritardo");
  });

  test("units are singular for one, and the last time is read only", () => {
    expect(render({ ...empty, kind: "repeat" }).options("every-unit")).toEqual(["giorno", "settimana", "mese", "anno"]);
    expect(render({ ...empty, kind: "repeat", every: "2" }).options("every-unit")).toEqual(["giorni", "settimane", "mesi", "anni"]);
    expect(render(empty).text).not.toContain("Fatto l'ultima volta");
    expect(render(empty, "2026-01-10").text).toContain("Fatto l'ultima volta: 3 settimane fa · 10/01/2026");
  });

  test("the switch changes the draft", () => {
    const view = render(empty);
    const toggle = view.nodes.find((n) => n.type === "input" && n.props.type === "checkbox")!;
    (toggle.props.onChange as (e: unknown) => void)({ currentTarget: { checked: true } });
    expect(view.changes).toEqual([chooseKind(empty, "repeat", today)]);
  });

  test("the date alone moves between no date and once; the switch off keeps the date", () => {
    expect(changeSchedule(empty, { dueOn: "2026-03-01" }, today).kind).toBe("once");
    expect(changeSchedule({ ...empty, kind: "once", dueOn: "2026-03-01" }, { dueOn: "" }, today).kind).toBe("none");
    const repeating = setRepeats(empty, true, today);
    expect(changeSchedule(repeating, { dueOn: "" }, today).kind).toBe("repeat");
    expect(setRepeats({ ...repeating, dueOn: "2026-03-01", followsEvery: false }, false, today)).toMatchObject({ kind: "once", dueOn: "2026-03-01" });
    expect(setRepeats({ ...repeating, dueOn: "" }, false, today).kind).toBe("none");
    // On and off again leaves nothing: the proposed date goes, a written one stays.
    expect(setRepeats(repeating, false, today)).toEqual(empty);
    expect(setRepeats(changeSchedule(repeating, { dueOn: "2026-03-01" }, today), false, today)).toMatchObject({ kind: "once", dueOn: "2026-03-01" });
  });

  test("a once schedule asks for the day first, then the notice", () => {
    const names = collectNodes(<ScheduleFields name="Filtro" onName={() => {}} schedule={{ ...empty, kind: "once" }} storedNotice={0} doneOn={null} onChange={() => {}} />)
      .map((n) => n.props.name)
      .filter(Boolean);
    expect(names).toEqual(["name", "due-on", "notice-days"]);
  });

});
