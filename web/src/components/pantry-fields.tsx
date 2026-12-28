/** @jsxImportSource preact */
import { MAX_STOCK, tracksCount, tracksExpiry, type Track } from "@tamia/domain";
import { chooseTrack, nothingToExpire, stepStock, withUsualNotices, type PantryDraft } from "../use-item-draft.ts";
import { noticeLabel } from "./schedule-fields.tsx";

const TRACK_CHOICES: [Track, string][] = [
  ["none", "Niente"],
  ["expiry", "Scadenza"],
  ["count", "Quantità"],
  ["both", "Entrambe"],
];

interface PantryFieldsProps {
  pantry: PantryDraft;
  /** The notice the item had when the sheet opened. */
  storedNotice: number;
  onChange(next: PantryDraft): void;
}

/** The "Dispensa" tab: what to follow of what is at home, and its values. It only changes the draft. */
export function PantryFields({ pantry, storedNotice, onChange }: PantryFieldsProps) {
  const { track, stock, stockMin, noticeDays } = pantry;
  const change = (patch: Partial<PantryDraft>) => onChange({ ...pantry, ...patch });
  const gone = nothingToExpire(pantry);
  const down = stepStock(stock, -1);
  const up = stepStock(stock, 1);
  // Half a date leaves the value empty and may fire no input event: keys and leaving the field are watched too.
  const readDate = ({ currentTarget }: { currentTarget: HTMLInputElement }) => {
    const { value, validity } = currentTarget;
    const halfDate = validity.badInput;
    if (value !== pantry.expiresOn || halfDate !== pantry.halfDate) change({ expiresOn: value, halfDate });
  };

  return (
    <div class="sheet-details-form">
      <div class="sheet-field">
        <span class="sheet-field-label" id="item-track-label">
          Cosa seguire
        </span>
        <div class="unit-segmented unit-segmented--four" role="group" aria-labelledby="item-track-label">
          {TRACK_CHOICES.map(([t, label]) => (
            <button
              key={t}
              type="button"
              aria-pressed={track === t}
              class={`unit-seg-btn${track === t ? " is-active" : ""}`}
              onClick={() => track !== t && onChange(chooseTrack(pantry, t))}
            >
              {label}
            </button>
          ))}
        </div>
        {track === null ? <p class="schedule-help">Scegli cosa tenere d'occhio di quello che hai in casa.</p> : null}
      </div>

      {tracksCount(track) ? (
        <>
          <div class="qty-row">
            <label class="qty-row-label" for="item-stock">
              Quanti in casa
            </label>
            <div class="qty-field">
              <button type="button" class="qty-field-btn" aria-label="Un pezzo in meno in casa" disabled={down === undefined} onClick={() => down !== undefined && change({ stock: down })}>
                −
              </button>
              <input
                id="item-stock"
                name="stock"
                class="qty-field-input"
                inputMode="numeric"
                maxLength={String(MAX_STOCK).length}
                autocomplete="off"
                style={{ width: "6ch" }}
                value={stock}
                onInput={(e) => change({ stock: e.currentTarget.value })}
              />
              <button type="button" class="qty-field-btn" aria-label="Un pezzo in più in casa" disabled={up === undefined} onClick={() => up !== undefined && change({ stock: up })}>
                +
              </button>
            </div>
          </div>
          <div class="sheet-field">
            <label class="sheet-field-label" for="item-stock-min">
              Proponi di ricomprare quando ne restano
            </label>
            <input
              id="item-stock-min"
              name="stock-min"
              inputMode="numeric"
              maxLength={String(MAX_STOCK).length}
              autocomplete="off"
              aria-describedby="item-stock-min-help"
              value={stockMin}
              onInput={(e) => change({ stockMin: e.currentTarget.value })}
            />
            <p class="schedule-help" id="item-stock-min-help">
              Vuoto: quando sono finiti.
            </p>
          </div>
        </>
      ) : null}

      {tracksExpiry(track) ? (
        <>
          <div class="sheet-field">
            <label class="sheet-field-label" for="item-expires-on">
              Scadenza
            </label>
            <input
              id="item-expires-on"
              name="expires-on"
              type="date"
              disabled={gone}
              aria-describedby="item-expires-on-help"
              value={gone ? "" : pantry.expiresOn}
              onInput={readDate}
              onKeyUp={readDate}
              onBlur={readDate}
            />
            <p class="schedule-help" id="item-expires-on-help">
              {gone ? "Con 0 pezzi in casa non c'è niente che scada." : "Vuota se ora non ne hai in casa."}
            </p>
          </div>
          {/* Label beside the select, not around it: its options would become part of the field's name. */}
          <div class="sheet-field">
            <label class="sheet-field-label" for="item-expiry-notice">
              Avvisa
            </label>
            <select id="item-expiry-notice" name="expiry-notice-days" value={String(noticeDays)} onChange={(e) => change({ noticeDays: Number(e.currentTarget.value) })}>
              {withUsualNotices(storedNotice, noticeDays).map((days) => (
                <option key={days} value={String(days)}>
                  {noticeLabel(days)}
                </option>
              ))}
            </select>
          </div>
        </>
      ) : null}
    </div>
  );
}
