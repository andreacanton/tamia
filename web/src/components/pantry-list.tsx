/** @jsxImportSource preact */
import { lotsOf, piecesLeft, type PantryRow, type PantryView } from "@tamia/domain";
import type { ComponentChildren } from "preact";
import { dueTag, stockLabel } from "../format.ts";
import { expiryLabel } from "../put-away.ts";
import { canConsume, type PantrySelection } from "../pantry-selection.ts";
import { CloseIcon } from "./icons.tsx";
import { SectionHeader } from "./list-sections.tsx";

export interface PantryRowControls {
  /** The local day, for the expiry tags. */
  today: string;
  selection: PantrySelection;
  onToggle(key: string): void;
  onPieces(key: string, pieces: number, stock: number): void;
  onOpen(itemId: string): void;
  onRebuy(itemId: string): void;
}

/** The pieces of a row: what is left of the item, or how many of them when they are on several rows. */
const piecesLabel = (stock: number, total: number): string => (stock === total ? stockLabel(stock) : `${stock} di ${total}`);

/**
 * A pantry row, one for each date of an item: the checkbox only selects, the wide part opens the item. Under them, the pieces to consume of a
 * selected row with more than one, and "Ricompra" or "In lista". No swipe and no drag: nothing is consumed by a gesture.
 */
function PantryItem({ row, today, selection, onToggle, onPieces, onOpen, onRebuy }: PantryRowControls & { row: PantryRow }) {
  const { key, item, expiresOn, stock } = row;
  const pieces = selection.get(key);
  const selected = pieces !== undefined;
  const tag = expiresOn === null ? null : dueTag(expiresOn, today);
  /** What the controls act on: with several rows of the item, the date says which. */
  const label = lotsOf(item).length < 2 ? item.name : `${item.name}, ${expiresOn === null ? "senza data" : expiryLabel(expiresOn, today)}`;
  const stepper = selected && stock !== null && stock > 1;
  const inList = item.state === "needed";
  return (
    // Its own motion key: on Home the same item can also have a row to buy.
    <li
      data-item-id={item.id}
      data-motion={`pantry:${key}`}
      class={["item-card pantry-card", item.track === "count" ? "pantry-card--count" : "", selected ? "is-selected" : ""].filter(Boolean).join(" ")}
    >
      <input
        type="checkbox"
        class="item-check item-check--pantry"
        checked={selected}
        disabled={!canConsume(row)}
        aria-label={`Seleziona ${label}`}
        onChange={() => onToggle(key)}
      />
      <div class="item-body">
        <button type="button" class="item-main name" onClick={() => onOpen(item.id)}>
          {item.name}
        </button>
        {stock !== null ? <span class="item-meta">{piecesLabel(stock, piecesLeft(item)!)}</span> : null}
      </div>
      {tag ? <span class={`due-tag expiry-tag--${tag.tone}`}>{tag.text}</span> : null}
      {inList ? (
        <span class="pantry-in-list">In lista</span>
      ) : row.offersRebuy ? (
        <button type="button" class="pantry-rebuy" aria-label={`Ricompra ${item.name}`} onClick={() => onRebuy(item.id)}>
          Ricompra
        </button>
      ) : null}
      {stepper ? (
        <div class="pantry-actions">
          <div class="pantry-stepper" role="group" aria-label={`Pezzi da consumare di ${label}`}>
            <button
              type="button"
              class="qty-field-btn"
              aria-label={`Un pezzo in meno di ${label}`}
              disabled={pieces <= 1}
              onClick={() => onPieces(key, pieces - 1, stock)}
            >
              −
            </button>
            <output class="pantry-pieces">{pieces}</output>
            <button
              type="button"
              class="qty-field-btn"
              aria-label={`Un pezzo in più di ${label}`}
              disabled={pieces >= stock}
              onClick={() => onPieces(key, pieces + 1, stock)}
            >
              +
            </button>
          </div>
        </div>
      ) : null}
    </li>
  );
}

/** One titled group of pantry rows; nothing when it has none, unless it has a link on its title row. */
export function PantrySection({
  title,
  titleId,
  rows,
  action,
  ...controls
}: PantryRowControls & { title: string; titleId: string; rows: PantryRow[]; action?: ComponentChildren }) {
  if (rows.length === 0 && !action) return null;
  return (
    <section aria-labelledby={titleId} class="list-section">
      <SectionHeader titleId={titleId} title={title} count={rows.length || null} accent="pantry" action={action} />
      {rows.length === 0 ? null : (
        <ul class="cards-list">
          {rows.map((row) => (
            <PantryItem key={row.key} row={row} {...controls} />
          ))}
        </ul>
      )}
    </section>
  );
}

/** What Home shows of the pantry: what is to consume; failing that, what is at home; failing that, nothing. */
export function homePantryRows(view: PantryView): PantryRow[] {
  return view.toConsume.length > 0 ? view.toConsume : [...view.stock, ...view.later];
}

/**
 * The pantry on Home: "Da consumare" while something expires, otherwise the whole of what is at home, and with nothing
 * followed yet a button to the pantry.
 */
export function HomePantrySection({ view, ...controls }: PantryRowControls & { view: PantryView }) {
  const link = (
    <a href="#/dispensa" class="section-link" aria-label="Apri la dispensa">
      Dispensa
    </a>
  );
  if (view.tracked === 0) {
    return (
      <section aria-labelledby="section-pantry" class="list-section">
        <SectionHeader titleId="section-pantry" title="Dispensa" count={null} accent="pantry" />
        <a href="#/dispensa" class="pantry-add">
          Aggiungi a dispensa
        </a>
      </section>
    );
  }
  const consuming = view.toConsume.length > 0;
  return (
    <PantrySection
      title={consuming ? "Da consumare" : "In dispensa"}
      titleId={consuming ? "section-consume" : "section-pantry"}
      rows={homePantryRows(view)}
      action={link}
      {...controls}
    />
  );
}

/** The groups of the "Dispensa" screen. */
export function PantryList({ view, ...controls }: PantryRowControls & { view: PantryView }) {
  if (view.tracked === 0) {
    return <p class="empty-card">La dispensa è vuota. Apri un articolo e, nella scheda «Dispensa», scegli cosa seguire.</p>;
  }
  if (view.toConsume.length + view.stock.length + view.later.length === 0) {
    return <p class="empty-card">Niente in casa con una scadenza o da contare.</p>;
  }
  return (
    <>
      <PantrySection title="Da consumare" titleId="section-consume" rows={view.toConsume} {...controls} />
      <PantrySection title="Scorte" titleId="section-stock" rows={view.stock} {...controls} />
      <PantrySection title="Più avanti" titleId="section-later" rows={view.later} {...controls} />
    </>
  );
}

/** The bottom bar of a selection; nothing without one. */
export function ConsumeBar({ pieces, onConsume, onClear }: { pieces: number; onConsume(): void; onClear(): void }) {
  if (pieces === 0) return null;
  return (
    <div class="consume-bar">
      <button type="button" class="consume-clear" aria-label="Deseleziona tutto" onClick={onClear}>
        <CloseIcon size={20} />
      </button>
      <button type="button" class="consume-confirm" onClick={onConsume}>
        Consuma {pieces}
      </button>
    </div>
  );
}
