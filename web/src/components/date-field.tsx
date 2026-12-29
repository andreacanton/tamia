/** @jsxImportSource preact */
import { ghostOf, typeDate } from "../put-away.ts";

/**
 * The field for a date as written on a pack: a grey "00/00" behind it that the digits fill one by one, so that four digits, "0301",
 * are always enough, and that turns into the date worked out as soon as it can be read ("05/" shows "01/2027" behind it). A year may follow. The text is kept as typed; the date is read from it by `parseTypedDay`.
 */
export function DateField({ value, today, label, invalid, autoFocus, onChange }: { value: string; today: string; label: string; invalid: boolean; autoFocus?: boolean; onChange(text: string): void }) {
  // What is still to come after the text typed: zeros, then the month and the year worked out. The typed part is there too, invisible, to keep the place.
  const rest = ghostOf(value, today);
  return (
    <div class="putaway-date-wrap">
      <span class="putaway-date-ghost" aria-hidden="true">
        <span class="putaway-date-typed">{value}</span>
        {rest}
      </span>
      <input
        class="putaway-date-input"
        inputMode="numeric"
        autoComplete="off"
        autoFocus={autoFocus}
        aria-label={label}
        aria-invalid={invalid}
        value={value}
        onInput={(e) => {
          const next = typeDate(value, e.currentTarget.value);
          // Written back at once: a key that adds nothing (a letter) must not stay in the field.
          e.currentTarget.value = next;
          onChange(next);
        }}
      />
    </div>
  );
}
