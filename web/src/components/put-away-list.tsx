/** @jsxImportSource preact */
import { DomainError, MAX_STOCK, piecesLeft, type PutAwayRow } from "@tamia/domain";
import { dueTag, formatAgo, localDay, stockLabel } from "../format.ts";
import { cardForm, dayInWords, entryOf, newLot, parseTypedDay, typeDate, typedPieces, type CardDraft, type LotDraft, type PutAwayActions } from "../put-away.ts";
import { ChevronRightIcon, CloseIcon } from "./icons.tsx";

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
function PiecesStepper({ value, label, onChange }: { value: string; label: string; onChange(pieces: string): void }) {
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
  onNext(): void;
  onClose(): void;
}

/** The dates of one purchase, written as on the pack; the pieces are divided between them. */
export function PutAwaySheet({ row, today, actions, draft, onDraft, next, onNext, onClose }: PutAwaySheetProps) {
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
  const total = draft.lots.reduce((sum, lot) => sum + (typedPieces(lot.pieces) || 0), 0);
  const label = (i: number) => (i === 0 ? item.name : `${item.name}, data ${i + 1}`);

  return (
    <div class="sheet-backdrop" onClick={onClose}>
      <section class="sheet bottom-sheet putaway-sheet" role="dialog" aria-modal="true" aria-label={`Metti via ${item.name}`} onClick={(e) => e.stopPropagation()}>
        <div class="sheet-handle-bar">
          <div class="sheet-handle" />
        </div>
        <div class="sheet-header">
          <h3 class="sheet-title">{item.name}</h3>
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
          {draft.lots.map((lot, i) => {
            const day = parseTypedDay(lot.text, today);
            const typedWrong = lot.text.trim() !== "" && day === null;
            return (
              <div key={i} class="putaway-lot">
                {form.dates ? (
                  <div class="putaway-field">
                    <span class="putaway-label">{form.optionalDate && i === 0 ? "Scade il (facoltativo)" : "Scade il"}</span>
                    <input
                      class="putaway-date-input"
                      inputMode="numeric"
                      autoComplete="off"
                      autoFocus={i === draft.lots.length - 1 && lot.text === ""}
                      placeholder="gg/mm"
                      aria-label={`Data di scadenza di ${label(i)}`}
                      aria-invalid={typedWrong}
                      value={lot.text}
                      onInput={(e) => onLot(i, { text: typeDate(lot.text, e.currentTarget.value) })}
                    />
                    <span class={typedWrong ? "putaway-hint is-wrong" : "putaway-hint"} aria-live="polite">
                      {day !== null ? dayInWords(day) : typedWrong ? "Non è una data: scrivi giorno e mese, come 3/1" : "Come sulla confezione: giorno e mese"}
                    </span>
                  </div>
                ) : null}
                {form.pieces && form.dates ? (
                  <div class="putaway-pieces">
                    <span class="putaway-label">Quanti</span>
                    <PiecesStepper value={lot.pieces} label={label(i)} onChange={(pieces) => onLot(i, { pieces })} />
                  </div>
                ) : null}
                {form.pieces && !form.dates ? (
                  <div class="putaway-pieces">
                    <span class="putaway-label">Quanti</span>
                    <PiecesStepper value={lot.pieces} label={label(i)} onChange={(pieces) => onLot(i, { pieces })} />
                  </div>
                ) : null}
                {i > 0 ? (
                  <button type="button" class="putaway-quiet" aria-label={`Togli la data ${i + 1} di ${item.name}`} onClick={() => setLots(draft.lots.filter((_, at) => at !== i))}>
                    Togli
                  </button>
                ) : null}
              </div>
            );
          })}

          {form.pieces && form.dates && draft.lots.length > 1 ? <p class="putaway-total">Totale: {total} pezzi</p> : null}

          {draft.error ? (
            <p role="alert" class="error putaway-error">
              {draft.error}
            </p>
          ) : null}

          <div class="putaway-other">
            {form.dates ? (
              <button type="button" class="putaway-quiet" aria-label={`Altra data di ${item.name}`} onClick={() => setLots([...draft.lots, newLot()])}>
                + Altra data
              </button>
            ) : null}
            {form.choosing ? (
              <button type="button" class="putaway-quiet" onClick={() => onDraft({ counting: !draft.counting, error: null })}>
                {draft.counting ? "Non contare i pezzi" : "Conta i pezzi"}
              </button>
            ) : null}
            <button type="button" class="putaway-quiet" aria-label={`Salta ${item.name}`} onClick={() => act(() => actions.skip(item.id))}>
              Salta
            </button>
            {form.choosing ? (
              <button type="button" class="putaway-quiet" aria-label={`Non seguire ${item.name}`} onClick={() => act(() => actions.stop(item.id))}>
                Non seguire
              </button>
            ) : null}
          </div>

          <button type="submit" class="consume-confirm putaway-next">
            {next === null ? "Fatto" : `Avanti · ${next}`}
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
