/** @jsxImportSource preact */
import { MAX_BOUGHT_LOTS } from "@tamia/domain";
import { newLot, parseTypedDay, typedPieces, type LotDraft } from "../put-away.ts";
import { DateField } from "./date-field.tsx";
import { CloseIcon } from "./icons.tsx";
import { PiecesStepper } from "./put-away-list.tsx";

export interface LotsEditorProps {
  lots: readonly LotDraft[];
  today: string;
  /** The item's name, for the labels of the fields. */
  name: string;
  /** Whether the pieces are asked: a counted item, or one that is about to be. */
  withPieces: boolean;
  /** The first date may stay empty (only the pieces are followed). */
  optionalDate?: boolean;
  onChange(lots: readonly LotDraft[]): void;
}

/** The pieces of a line as a number; a line that is not a number counts for none. */
const piecesOf = (lot: LotDraft) => (typedPieces(lot.pieces) >= 1 ? typedPieces(lot.pieces) : 0);

/**
 * "Quanti e quando scadono", the same at the shop, in "Metti via" and in "Aggiungi": the usual case is one number and one date.
 * "Hanno date diverse?" splits one piece off to a line of its own; with several dates each line is its pieces and its date, and the
 * total is the sum. Taking a line away gives its pieces back to the first one.
 */
export function LotsEditor({ lots, today, name, withPieces, optionalDate, onChange }: LotsEditorProps) {
  const label = (i: number) => (i === 0 ? name : `${name}, data ${i + 1}`);
  const set = (index: number, patch: Partial<LotDraft>) => onChange(lots.map((lot, i) => (i === index ? { ...lot, ...patch } : lot)));
  const total = lots.reduce((sum, lot) => sum + piecesOf(lot), 0);
  const several = lots.length > 1;

  /** One more date: it takes a piece from the line that has most, or, with one piece each, starts with one. */
  const another = () => {
    if (!withPieces) return onChange([...lots, newLot()]);
    let at = 0;
    lots.forEach((lot, i) => {
      if (piecesOf(lot) > piecesOf(lots[at]!)) at = i;
    });
    if (piecesOf(lots[at]!) > 1) onChange([...lots.map((lot, i) => (i === at ? { ...lot, pieces: String(piecesOf(lot) - 1) } : lot)), newLot()]);
    else onChange([...lots, newLot()]);
  };
  const remove = (index: number) => {
    const rest = lots.filter((_, i) => i !== index);
    const back = piecesOf(lots[index]!);
    onChange(withPieces && back > 0 && rest.length > 0 ? rest.map((lot, i) => (i === 0 ? { ...lot, pieces: String(piecesOf(lot) + back) } : lot)) : rest);
  };

  return (
    <div class="lots">
      {withPieces && !several ? (
        <div class="lots-count">
          <span class="putaway-label">Quanti</span>
          <PiecesStepper value={lots[0]!.pieces} label={name} onChange={(pieces) => set(0, { pieces })} />
        </div>
      ) : null}
      {several ? (
        <p class="lots-total" aria-live="polite">
          {withPieces ? `${total} pezzi in tutto` : "Più date"}
        </p>
      ) : null}
      {lots.map((lot, i) => {
        const day = parseTypedDay(lot.text, today);
        // Said only once day and month are both written: "03/0" is not wrong yet, only unfinished.
        const wrong = lot.text.length >= 5 && day === null;
        return (
          <div key={i} class={several ? "lots-line" : "lots-line is-alone"}>
            {withPieces && several ? <PiecesStepper value={lot.pieces} label={label(i)} onChange={(pieces) => set(i, { pieces })} /> : null}
            <div class="lots-date">
              {!several ? <span class="putaway-label">{optionalDate ? "Scade il (facoltativo)" : "Scade il"}</span> : null}
              <DateField
                value={lot.text}
                today={today}
                label={`Data di scadenza di ${label(i)}`}
                invalid={wrong}
                autoFocus={i === lots.length - 1 && lot.text === ""}
                onChange={(text) => set(i, { text })}
              />
              {wrong ? (
                <span class="putaway-hint is-wrong" aria-live="polite">
                  Non è una data: giorno e mese, come 0301
                </span>
              ) : !several ? (
                <span class="putaway-hint">Giorno e mese, come sulla confezione</span>
              ) : null}
            </div>
            {several ? (
              <button type="button" class="lots-remove" aria-label={`Togli la data ${i + 1} di ${name}`} onClick={() => remove(i)}>
                <CloseIcon size={14} />
              </button>
            ) : null}
          </div>
        );
      })}
      {lots.length < MAX_BOUGHT_LOTS ? (
        <button type="button" class="lots-more" aria-label={`Altra data di ${name}`} onClick={another}>
          {several ? "+ Altra data" : "Hanno date diverse?"}
        </button>
      ) : null}
    </div>
  );
}
