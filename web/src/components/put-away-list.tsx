/** @jsxImportSource preact */
import { DomainError, MAX_STOCK, piecesLeft, type PutAwayRow } from "@tamia/domain";
import { dueTag, formatAgo, localDay, stockLabel } from "../format.ts";
import { cardForm, entryOf, newLot, parseTypedDay, typedPieces, type CardDraft, type LotDraft, type PutAwayActions } from "../put-away.ts";
import { ChevronRightIcon, CloseIcon, MoreIcon } from "./icons.tsx";
import { LotsEditor } from "./lots-editor.tsx";

/** The count on the Home banner and under the title of the screen. */
export const putAwayCount = (n: number) => (n === 1 ? "1 articolo" : `${n} articoli`);

/** The way in from Home, there while something is to put away. */
export function PutAwayBanner({ count }: { count: number }) {
  if (count === 0) return null;
  return (
    <a href="#/metti-via" class="put-away-banner" data-motion="put-away-banner">
      <span class="put-away-banner-title">Metti via la spesa</span>
      <span class="put-away-banner-count">{putAwayCount(count)}</span>
      <ChevronRightIcon size={18} />
    </a>
  );
}

/** What a stepper of pieces shows and does; a typed text that is not a number starts again from 1. */
export function PiecesStepper({ value, label, onChange }: { value: string; label: string; onChange(pieces: string): void }) {
  const typed = typedPieces(value);
  const valid = typed >= 1 && typed <= MAX_STOCK;
  const step = (delta: 1 | -1) => onChange(String(valid ? typed + delta : 1));
  return (
    <div class="putaway-stepper">
      <button type="button" class="qty-field-btn" aria-label={`Un pezzo in meno di ${label}`} disabled={!(typed > 1)} onClick={() => step(-1)}>
        −
      </button>
      <input
        class="qty-field-input putaway-pieces-input"
        inputMode="numeric"
        maxLength={4}
        autoComplete="off"
        aria-label={`Quanti di ${label}`}
        value={value}
        onFocus={(e) => e.currentTarget.select()}
        onInput={(e) => onChange(e.currentTarget.value)}
      />
      <button type="button" class="qty-field-btn" aria-label={`Un pezzo in più di ${label}`} disabled={typed >= MAX_STOCK} onClick={() => step(1)}>
        +
      </button>
    </div>
  );
}

export interface PutAwayRowProps {
  row: PutAwayRow;
  today: string;
  draft: CardDraft;
  onOpen(itemId: string): void;
  onDraft(change: Partial<CardDraft>): void;
}

/** What a row says of its draft: the dates read, "Scrivi la data" while there is none. */
function RowSummary({ row, draft, today }: Pick<PutAwayRowProps, "row" | "draft" | "today">) {
  const form = cardForm(row.item.track, draft.counting);
  if (!form.dates) return null;
  const read = draft.lots.flatMap((lot) => {
    const day = parseTypedDay(lot.text, today);
    return day === null ? [] : [{ day, pieces: lot.pieces }];
  });
  if (read.length === 0) {
    return <span class="putaway-todo">{form.optionalDate ? "Data facoltativa" : "Scrivi la data"}</span>;
  }
  return (
    <span class="putaway-dates">
      {read.map(({ day, pieces }) => (
        <span key={day} class="due-tag expiry-tag--later">
          {form.pieces && read.length > 1 ? `${pieces} · ` : ""}
          {dueTag(day, today).text}
        </span>
      ))}
    </span>
  );
}

/** One purchase: the name opens its sheet; a counted one with no dates has its pieces here, in one tap. */
export function PutAwayItemRow({ row, today, draft, onOpen, onDraft }: PutAwayRowProps) {
  const { item, boughtAt } = row;
  const form = cardForm(item.track, draft.counting);
  const ready = entryOf(row, draft, today) !== null;
  const left = piecesLeft(item);
  const first = draft.lots[0]!;
  return (
    <li
      data-motion={`putaway:${item.id}`}
      class={["item-card pantry-card putaway-row", item.track === "count" ? "pantry-card--count" : "", ready ? "is-ready" : "is-todo"].filter(Boolean).join(" ")}
    >
      <button type="button" class="putaway-open" aria-label={`Apri ${item.name}`} onClick={() => onOpen(item.id)}>
        <span class="item-body">
          <span class="name">{item.name}</span>
          <span class="item-meta">
            Comprato {formatAgo(localDay(new Date(boughtAt)), today)}
            {left !== null ? ` · ${stockLabel(left)}` : ""}
          </span>
        </span>
        <RowSummary row={row} draft={draft} today={today} />
        {form.dates ? <ChevronRightIcon size={16} /> : null}
      </button>
      {form.pieces && !form.dates ? (
        <PiecesStepper value={first.pieces} label={item.name} onChange={(pieces) => onDraft({ lots: [{ ...first, pieces }, ...draft.lots.slice(1)], error: null })} />
      ) : null}
    </li>
  );
}

export interface PutAwaySheetProps {
  row: PutAwayRow;
  today: string;
  actions: Pick<PutAwayActions, "skip" | "stop">;
  draft: CardDraft;
  onDraft(change: Partial<CardDraft>): void;
  /** The name of the next purchase still to do, for "Avanti"; null when this is the last. */
  next: string | null;
  /** Added from the pantry screen: what is at home already, so nothing to skip, and the button says so. */
  adding?: boolean;
  onNext(): void;
  onClose(): void;
}

/** The dates of one purchase, written as on the pack; the pieces are divided between them. */
export function PutAwaySheet({ row, today, actions, draft, onDraft, next, adding, onNext, onClose }: PutAwaySheetProps) {
  const { item } = row;
  const form = cardForm(item.track, draft.counting);
  const act = (action: () => void) => {
    try {
      action();
      onClose();
    } catch (err) {
      onDraft({ error: err instanceof DomainError ? err.message : "Operazione non riuscita." });
    }
  };
  const setLots = (lots: readonly LotDraft[]) => onDraft({ lots, error: null });
  const onLot = (index: number, change: Partial<LotDraft>) => setLots(draft.lots.map((lot, i) => (i === index ? { ...lot, ...change } : lot)));

  return (
    <div class="sheet-backdrop" onClick={onClose}>
      <section class="sheet bottom-sheet putaway-sheet" role="dialog" aria-modal="true" aria-label={adding ? `Aggiungi ${item.name}` : `Metti via ${item.name}`} onClick={(e) => e.stopPropagation()}>
        <div class="sheet-handle-bar">
          <div class="sheet-handle" />
        </div>
        <div class="sheet-header">
          <h3 class="sheet-title">{item.name}</h3>
          {adding && !form.choosing ? null : (
          <details class="putaway-more">
            <summary class="sheet-close" aria-label={`Altro su ${item.name}`}>
              <MoreIcon size={16} />
            </summary>
            <div class="putaway-menu" role="menu">
              {form.choosing ? (
                <button
                  type="button"
                  role="menuitem"
                  onClick={(e) => {
                    e.currentTarget.closest("details")?.removeAttribute("open"); // the menu closes once an item is chosen
                    onDraft({ counting: !draft.counting, error: null });
                  }}
                >
                  {draft.counting ? "Non contare i pezzi" : "Conta i pezzi"}
                </button>
              ) : null}
              {adding ? null : (
                <button type="button" role="menuitem" aria-label={`Salta ${item.name}`} onClick={() => act(() => actions.skip(item.id))}>
                  Salta
                </button>
              )}
              {form.choosing && !adding ? (
                <button type="button" role="menuitem" aria-label={`Non seguire ${item.name}`} onClick={() => act(() => actions.stop(item.id))}>
                  Non seguire
                </button>
              ) : null}
            </div>
          </details>
          )}
          <button type="button" class="sheet-close" aria-label="Chiudi" onClick={onClose}>
            <CloseIcon size={16} />
          </button>
        </div>

        <form
          class="putaway-sheet-body"
          onSubmit={(e) => {
            e.preventDefault();
            onNext();
          }}
        >
          {form.dates ? (
            <LotsEditor lots={draft.lots} today={today} name={item.name} withPieces={form.pieces} optionalDate={form.optionalDate} onChange={setLots} />
          ) : (
            <div class="lots-count">
              <span class="putaway-label">Quanti</span>
              <PiecesStepper value={draft.lots[0]!.pieces} label={item.name} onChange={(pieces) => onLot(0, { pieces })} />
            </div>
          )}

          {draft.error ? (
            <p role="alert" class="error putaway-error">
              {draft.error}
            </p>
          ) : null}

          <button type="submit" class="consume-confirm putaway-next">
            {next === null ? (adding ? "Aggiungi" : "Fatto") : `Avanti · ${next}`}
          </button>
        </form>
      </section>
    </div>
  );
}

/** The bar at the bottom: how many purchases are ready, and the one button that puts them away. */
export function PutAwayBar({ ready, waiting, onConfirm }: { ready: number; waiting: number; onConfirm(): void }) {
  return (
    <div class="putaway-bar">
      {ready > 0 && waiting > 0 ? <p class="putaway-bar-note">{waiting === 1 ? "1 articolo resta qui finché non scrivi la data" : `${waiting} articoli restano qui finché non scrivi la data`}</p> : null}
      <button type="button" class="consume-confirm" disabled={ready === 0} onClick={onConfirm}>
        {ready === 0 ? "Scrivi le date" : `Metti ${ready} in dispensa`}
      </button>
    </div>
  );
}
