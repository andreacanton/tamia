/** @jsxImportSource preact */
import { MAX_EVERY, MAX_TEXT, REPEAT_UNITS, type RepeatFrom, type RepeatUnit } from "@tamia/domain";
import { CloseIcon } from "./icons.tsx";
import { formatAgo, formatDay, localDay, REPEAT_UNIT_NAMES } from "../format.ts";
import {
  changeSchedule,
  effectiveNotice,
  noticeChoices,
  parseEvery,
  setRepeats,
  type ScheduleDraft,
} from "../use-item-draft.ts";

const FROM_CHOICES: [RepeatFrom, string][] = [
  ["done", "Quando lo faccio"],
  ["due", "Dalla scadenza"],
];

const FROM_HELP: Record<RepeatFrom, string> = {
  done: "La prossima volta si conta da quando lo spunti.",
  due: "La prossima volta segue il calendario, anche se lo spunti in ritardo.",
};

const NOTICE_NAMES: Record<number, string> = {
  0: "Il giorno stesso",
  1: "1 giorno prima",
  7: "1 settimana prima",
  14: "2 settimane prima",
  30: "1 mese prima",
};

export const noticeLabel = (days: number): string => NOTICE_NAMES[days] ?? `${days} giorni prima`;

interface ScheduleFieldsProps {
  schedule: ScheduleDraft;
  name: string;
  onName(next: string): void;
  /** The notice the memo had when the sheet opened. */
  storedNotice: number;
  doneOn: string | null;
  onChange(next: ScheduleDraft): void;
  today?: string;
}

/** The one card of a memo: its title, an optional date and a "Si ripete" switch. It only changes the draft. */
export function ScheduleFields({ name, onName, schedule, storedNotice, doneOn, onChange, today = localDay() }: ScheduleFieldsProps) {
  const { kind, every, unit, from } = schedule;
  const change = (patch: Parameters<typeof changeSchedule>[1]) => onChange(changeSchedule(schedule, patch, today));
  const one = parseEvery(every) === 1;

  // The label is beside the row, not around it, so the button is not part of the field's name.
  const date = (
    <div class="sheet-field">
      <label class="sheet-field-label" for="item-due-on">
        {kind === "repeat" ? "Prossima volta" : "Data"}
      </label>
      <div class="date-clear-row">
        <input id="item-due-on" name="due-on" type="date" value={schedule.dueOn} onInput={(e) => change({ dueOn: e.currentTarget.value })} />
        {schedule.dueOn !== "" ? (
          <button type="button" class="date-clear" aria-label="Togli la data" onClick={() => change({ dueOn: "" })}>
            <CloseIcon size={16} />
          </button>
        ) : null}
      </div>
    </div>
  );
  // Label beside the select, not around it: its options would become part of the field's name.
  const notice = (
    <div class="sheet-field">
      <label class="sheet-field-label" for="item-notice">
        Avvisa
      </label>
      <select id="item-notice" name="notice-days" value={String(effectiveNotice(schedule, storedNotice))} onChange={(e) => change({ noticeDays: Number(e.currentTarget.value) })}>
        {noticeChoices(schedule, storedNotice).map((days) => (
          <option key={days} value={String(days)}>
            {noticeLabel(days)}
          </option>
        ))}
      </select>
    </div>
  );

  return (
    <div class="schedule-fields">
      <label class="sheet-field">
        <span class="sheet-field-label">Titolo</span>
        <input name="name" maxLength={MAX_TEXT} autocomplete="off" value={name} onInput={(e) => onName(e.currentTarget.value)} />
      </label>
      {date}
      <label class="check watch-check item-switch">
        <input type="checkbox" checked={kind === "repeat"} onChange={(e) => onChange(setRepeats(schedule, e.currentTarget.checked, today))} />
        Si ripete
      </label>
      {kind !== "none" && kind !== "repeat" ? notice : null}

      {kind === "repeat" ? (
        <>
          <div class="sheet-field">
            <label class="sheet-field-label" for="item-every">
              Ogni
            </label>
            <div class="every-field">
              <input
                id="item-every"
                name="every"
                inputMode="numeric"
                maxLength={String(MAX_EVERY).length}
                autocomplete="off"
                value={every}
                onInput={(e) => change({ every: e.currentTarget.value })}
              />
              <select name="every-unit" aria-label="Unità di tempo" value={unit} onChange={(e) => change({ unit: e.currentTarget.value as RepeatUnit })}>
                {REPEAT_UNITS.map((u) => (
                  <option key={u} value={u}>
                    {REPEAT_UNIT_NAMES[u][one ? 0 : 1]}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div class="sheet-field">
            <span class="sheet-field-label" id="item-from-label">
              Riparte da
            </span>
            <div class="unit-segmented unit-segmented--two" role="group" aria-labelledby="item-from-label">
              {FROM_CHOICES.map(([f, label]) => (
                <button
                  key={f}
                  type="button"
                  aria-pressed={from === f}
                  class={`unit-seg-btn${from === f ? " is-active" : ""}`}
                  onClick={() => change({ from: f })}
                >
                  {label}
                </button>
              ))}
            </div>
            <p class="schedule-help">{FROM_HELP[from]}</p>
          </div>
          {notice}
        </>
      ) : null}

      {doneOn ? (
        <p class="schedule-done">
          Fatto l'ultima volta: <strong>{`${formatAgo(doneOn, today)} · ${formatDay(doneOn)}`}</strong>
        </p>
      ) : null}
    </div>
  );
}
