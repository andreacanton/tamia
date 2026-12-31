/** @jsxImportSource preact */
import { MAX_STOCK, tracksCount, tracksExpiry, type Track } from "@tamia/domain";
import { NEW_LOT, chooseTrack, nothingToExpire, stepStock, withUsualNotices, type LotFields, type PantryDraft } from "../use-item-draft.ts";
import { MinusIcon, PlusIcon } from "./icons.tsx";
import { noticeLabel } from "./schedule-fields.tsx";

/** Pieces at home with − and +. `suffix` tells the dates of an item apart: "" for the first one. */
function StockField({ id, name, value, suffix = "", onChange }: { id: string; name: string; value: string; suffix?: string; onChange(value: string): void }) {
  const down = stepStock(value, -1);
  const up = stepStock(value, 1);
  return (
    <div class="qty-row">
      <label class="qty-row-label" for={id}>
        Quanti in casa{suffix}
      </label>
      <div class="qty-field">
        <button type="button" class="qty-field-btn" aria-label={`Un pezzo in meno in casa${suffix}`} disabled={down === undefined} onClick={() => down !== undefined && onChange(down)}>
          <MinusIcon size={18} />
        </button>
        <input
          id={id}
          name={name}
          class="qty-field-input"
          inputMode="numeric"
          maxLength={String(MAX_STOCK).length}
          autocomplete="off"
          style={{ width: "6ch" }}
          value={value}
          onInput={(e) => onChange(e.currentTarget.value)}
        />
        <button type="button" class="qty-field-btn" aria-label={`Un pezzo in più in casa${suffix}`} disabled={up === undefined} onClick={() => up !== undefined && onChange(up)}>
          <PlusIcon size={18} />
        </button>
      </div>
    </div>
  );
}

interface LotFieldsProps {
  lot: LotFields;
  index: number;
  track: Track;
  onChange(patch: Partial<LotFields>): void;
  /** Missing on the only date. */
  onRemove?: () => void;
}

/** One expiry date, with its pieces when they are counted. */
function LotRow({ lot, index, track, onChange, onRemove }: LotFieldsProps) {
  const suffix = index === 0 ? "" : ` ${index + 1}`;
  const id = index === 0 ? "" : `-${index + 1}`;
  const gone = nothingToExpire(track, lot);
  const empty = tracksCount(track) ? "Vuota se non ha una scadenza." : "Vuota se ora non ne hai in casa.";
  const help = gone ? "Con 0 pezzi in casa non c'è niente che scada." : onRemove ? null : empty;
  // Half a date leaves the value empty and may fire no input event: keys and leaving the field are watched too.
  const readDate = ({ currentTarget }: { currentTarget: HTMLInputElement }) => {
    const { value, validity } = currentTarget;
    const halfDate = validity.badInput;
    if (value !== lot.expiresOn || halfDate !== lot.halfDate) onChange({ expiresOn: value, halfDate });
  };
  return (
    <div class={onRemove ? "lot-fields lot-fields--many" : "lot-fields"}>
      {tracksCount(track) ? (
        <StockField id={`item-lot-pieces${id}`} name="lot-pieces" value={lot.pieces} suffix={suffix} onChange={(pieces) => onChange({ pieces })} />
      ) : null}
      <div class="sheet-field">
        <label class="sheet-field-label" for={`item-expires-on${id}`}>
          Scadenza{suffix}
        </label>
        <div class="lot-date">
          <input
            id={`item-expires-on${id}`}
            name="expires-on"
            type="date"
            disabled={gone}
            aria-describedby={help ? `item-expires-on-help${id}` : undefined}
            value={gone ? "" : lot.expiresOn}
            onInput={readDate}
            onKeyUp={readDate}
            onBlur={readDate}
          />
          {onRemove ? (
            <button type="button" class="lot-remove" aria-label={`Togli la scadenza ${index + 1}`} onClick={onRemove}>
              Togli
            </button>
          ) : null}
        </div>
        {help ? (
          <p class="schedule-help" id={`item-expires-on-help${id}`}>
            {help}
          </p>
        ) : null}
      </div>
    </div>
  );
}

interface PantryFieldsProps {
  pantry: PantryDraft;
  /** The notice the item had when the sheet opened. */
  storedNotice: number;
  onChange(next: PantryDraft): void;
}

/**
 * The "In casa" card: the pieces at home, always there to be counted, and an expiry date when there is one. What is
 * followed (`track`) follows from what is written: pieces make it "count", a date adds "expiry", and an item set up
 * before by its dates alone keeps them, with "+ Quantità" for the pieces. "Non seguire più" is the only way back to
 * nothing. It only changes the draft.
 */
export function PantryFields({ pantry, storedNotice, onChange }: PantryFieldsProps) {
  const { track, lots, stock, stockMin, noticeDays } = pantry;
  const change = (patch: Partial<PantryDraft>) => onChange({ ...pantry, ...patch });
  const followed = track !== null && track !== "none";
  const dates = tracksExpiry(track);
  const counted = tracksCount(track);

  return (
    <div class="sheet-details-form">
      {followed ? null : (
        <>
          {/* Nothing is followed until a piece is counted or a date is written. */}
          <StockField id="item-stock" name="stock" value="0" onChange={(value) => onChange({ ...chooseTrack(pantry, "count"), stock: value })} />
          <button type="button" class="lot-add" onClick={() => onChange(chooseTrack(pantry, "both"))}>
            + Scadenza
          </button>
        </>
      )}

      {dates ? (
        <>
          {lots.map((lot, index) => (
            <LotRow
              key={index}
              lot={lot}
              index={index}
              track={track!}
              onChange={(patch) => change({ lots: lots.map((l, i) => (i === index ? { ...l, ...patch } : l)) })}
              onRemove={lots.length > 1 ? () => change({ lots: lots.filter((_, i) => i !== index) }) : undefined}
            />
          ))}
          <button type="button" class="lot-add" onClick={() => change({ lots: [...lots, NEW_LOT] })}>
            + Altra scadenza
          </button>
        </>
      ) : null}

      {followed && !dates ? (
        <>
          <StockField id="item-stock" name="stock" value={stock} onChange={(value) => change({ stock: value })} />
          <button type="button" class="lot-add" onClick={() => onChange(chooseTrack(pantry, "both"))}>
            + Scadenza
          </button>
        </>
      ) : null}
      {dates && !counted ? (
        <button type="button" class="lot-add" onClick={() => onChange(chooseTrack(pantry, "both"))}>
          + Quantità
        </button>
      ) : null}
      {dates && counted ? (
        <button type="button" class="lot-add" onClick={() => onChange(chooseTrack(pantry, "count"))}>
          Senza scadenze
        </button>
      ) : null}

      {counted ? (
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
      ) : null}

      {/* Label beside the select, not around it: its options would become part of the field's name. */}
      {dates ? (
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
      ) : null}

      {followed ? (
        <button type="button" class="lot-add" onClick={() => onChange(chooseTrack(pantry, "none"))}>
          Non seguire più
        </button>
      ) : null}
    </div>
  );
}
