/** @jsxImportSource preact */
import { DATE_TEMPLATE, typeDate } from "../put-away.ts";

/**
 * The field for a date as written on a pack: a grey "00/00" behind it that the digits fill one by one, so that four digits, "0301",
 * are always enough. A year may follow. The text is kept as typed; the date is read from it by `parseTypedDay`.
 */
export function DateField({ value, label, invalid, autoFocus, onChange }: { value: string; label: string; invalid: boolean; autoFocus?: boolean; onChange(text: string): void }) {
  // The part of the template still to fill, after the text typed: the typed part is there too, invisible, to keep the place.
  const rest = DATE_TEMPLATE.slice(value.length);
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
