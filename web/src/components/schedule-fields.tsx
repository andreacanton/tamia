/** @jsxImportSource preact */
import { MAX_EVERY, REPEAT_UNITS, type RepeatFrom, type RepeatUnit } from "@tamia/domain";
import { formatAgo, formatDay, localDay } from "../format.ts";
import {
  changeSchedule,
  chooseKind,
  effectiveNotice,
  noticeChoices,
  parseEvery,
  type ScheduleDraft,
  type ScheduleKind,
} from "../use-item-draft.ts";

const KIND_CHOICES: [ScheduleKind, string][] = [
  ["none", "Senza data"],
  ["once", "Una volta"],
  ["repeat", "Si ripete"],
];

const FROM_CHOICES: [RepeatFrom, string][] = [
  ["done", "Quando lo faccio"],
  ["due", "Dalla scadenza"],
];

const FROM_HELP: Record<RepeatFrom, string> = {
  done: "La prossima volta si conta da quando lo spunti.",
  due: "La prossima volta segue il calendario, anche se lo spunti in ritardo.",
};

/** Singular and plural. */
const UNIT_NAMES: Record<RepeatUnit, [string, string]> = {
  day: ["giorno", "giorni"],
  week: ["settimana", "settimane"],
  month: ["mese", "mesi"],
  year: ["anno", "anni"],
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
  /** The notice the memo had when the sheet opened. */
  storedNotice: number;
  doneOn: string | null;
  onChange(next: ScheduleDraft): void;
  today?: string;
}

/** When a memo is to do: with no date, once or repeating. It only changes the draft. */
export function ScheduleFields({ schedule, storedNotice, doneOn, onChange, today = localDay() }: ScheduleFieldsProps) {
  const { kind, every, unit, from } = schedule;
  const change = (patch: Parameters<typeof changeSchedule>[1]) => onChange(changeSchedule(schedule, patch, today));
  const one = parseEvery(every) === 1;

  const date = (label: string) => (
    <label class="sheet-field">
      <span class="sheet-field-label">{label}</span>
      <input name="due-on" type="date" value={schedule.dueOn} onInput={(e) => change({ dueOn: e.currentTarget.value })} />
    </label>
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
      <div class="sheet-field">
        <span class="sheet-field-label" id="item-when-label">
          Quando
        </span>
        <div class="unit-segmented" role="group" aria-labelledby="item-when-label">
          {KIND_CHOICES.map(([k, label]) => (
            <button
              key={k}
              type="button"
              aria-pressed={kind === k}
              class={`unit-seg-btn${kind === k ? " is-active" : ""}`}
              onClick={() => kind !== k && onChange(chooseKind(schedule, k, today))}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {kind === "once" ? (
        <>
          {date("Giorno")}
          {notice}
        </>
      ) : null}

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
                    {UNIT_NAMES[u][one ? 0 : 1]}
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
          {date("Prossima volta")}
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
