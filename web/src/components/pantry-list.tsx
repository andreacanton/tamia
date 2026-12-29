/** @jsxImportSource preact */
import { piecesLeft, type PantryRow, type PantryView } from "@tamia/domain";
import type { ComponentChildren } from "preact";
import { dueTag, formatShortDay, stockLabel } from "../format.ts";
import { capacityOf, capacityOfItem, canConsume, lotsOfItem, selectedOfItem, selectionParts, type PantrySelection } from "../pantry-selection.ts";
import { CloseIcon } from "./icons.tsx";
import { SectionHeader } from "./list-sections.tsx";

export interface PantryRowControls {
  /** The local day, for the expiry tags. */
  today: string;
  selection: PantrySelection;
  /** Selects `total` pieces of an item, from its earliest date on; 0 takes it out. `lots` are all its rows. */
  onSelect(lots: PantryRow[], total: number): void;
  /** Opens the choice of which dates to consume from. */
  onChoose(itemId: string): void;
  /** One piece more or less of a counted item with no dates. */
  onStock(itemId: string, delta: 1 | -1): void;
  onOpen(itemId: string): void;
  onRebuy(itemId: string): void;
}

/** A date for the lines of a row: "oggi", "domani", "gio 31", "18 gen"; "senza data" for none. */
export function whenLabel(day: string | null, today: string): string {
  if (day === null) return "senza data";
  const tag = dueTag(day, today);
  return tag.tone === "late" ? formatShortDay(day, today) : tag.text.toLowerCase();
}

/** The item of a row, with every one of its dates: what to consume is chosen over all of them. */
interface PantryGroup {
  row: PantryRow;
  lots: PantryRow[];
}

/** One group for each item of `rows`, in their order, from the rows of the whole screen; an item already `shown` is left out. */
export function groupRows(rows: readonly PantryRow[], all: readonly PantryRow[], shown: Set<string>): PantryGroup[] {
  const groups: PantryGroup[] = [];
  for (const row of rows) {
    if (shown.has(row.item.id)) continue;
    shown.add(row.item.id);
    groups.push({ row, lots: lotsOfItem(all, row.item.id) });
  }
  return groups;
}

/** "6 in casa · 3 date", "Ne restano 4", or nothing for a pack with its date. */
function metaOf({ row, lots }: PantryGroup): string | null {
  const dated = lots.filter((l) => l.expiresOn !== null).length;
  const pieces = piecesLeft(row.item);
  const dates = dated > 1 ? `${dated} date` : null;
  if (pieces === null) return dates;
  return dates === null ? stockLabel(pieces) : `${pieces} in casa · ${dates}`;
}

/**
 * A pantry row, one for each item: the checkbox only selects, one piece from the date that expires first, the wide part opens the item.
 * A selected one has its pieces, said date by date, and "Scegli quali" where there is more than one date. A counted item with no dates has
 * its pieces in the row instead. No swipe and no drag: nothing is consumed by a gesture.
 */
function PantryItem({ group, today, selection, onSelect, onChoose, onStock, onOpen, onRebuy }: PantryRowControls & { group: PantryGroup }) {
  const { row, lots } = group;
  const { item } = row;
  const counted = item.track === "count";
  const total = selectedOfItem(selection, lots);
  const selected = total > 0;
  const capacity = capacityOfItem(lots);
  const next = lots.find((l) => l.expiresOn !== null)?.expiresOn ?? null;
  const tag = next === null ? null : dueTag(next, today);
  const meta = metaOf(group);
  const inList = item.state === "needed";
  const stepper = selected && capacity > 1;
  const parts = selectionParts(selection, lots);
  const left = piecesLeft(item) ?? 0;
  const noStock = counted && row.stock === 0;
  return (
    // Its own motion key: on Home the same item can also have a row to buy.
    <li
      data-item-id={item.id}
      data-motion={`pantry:${item.id}`}
      class={["item-card pantry-card", counted ? "pantry-card--count" : "", selected ? "is-selected" : ""].filter(Boolean).join(" ")}
    >
      {counted ? null : (
        <input
          type="checkbox"
          class="item-check item-check--pantry"
          checked={selected}
          disabled={lots.length === 0 || !canConsume(row)}
          aria-label={`Seleziona ${item.name}`}
          onChange={() => onSelect(lots, selected ? 0 : 1)}
        />
      )}
      <div class="item-body">
        <button type="button" class="item-main name" onClick={() => onOpen(item.id)}>
          {item.name}
        </button>
        {meta !== null ? <span class="item-meta">{meta}</span> : null}
      </div>
      {tag ? <span class={`due-tag expiry-tag--${tag.tone}`}>{tag.text}</span> : null}
      {inList ? (
        <span class="pantry-in-list">In lista</span>
      ) : row.offersRebuy ? (
        <button type="button" class="pantry-rebuy" aria-label={`Ricompra ${item.name}`} onClick={() => onRebuy(item.id)}>
          Ricompra
        </button>
      ) : null}
      {counted ? (
        <div class="pantry-actions">
          <div class="pantry-stepper" role="group" aria-label={`Pezzi in casa di ${item.name}`}>
            <button type="button" class="qty-field-btn" aria-label={`Un pezzo in meno di ${item.name}`} disabled={noStock || left === 0} onClick={() => onStock(item.id, -1)}>
              −
            </button>
            <output class="pantry-pieces">{left}</output>
            <button type="button" class="qty-field-btn" aria-label={`Un pezzo in più di ${item.name}`} onClick={() => onStock(item.id, 1)}>
              +
            </button>
          </div>
        </div>
      ) : null}
      {stepper ? (
        <div class="pantry-actions">
          <div class="pantry-stepper" role="group" aria-label={`Pezzi da consumare di ${item.name}`}>
            <button type="button" class="qty-field-btn" aria-label={`Un pezzo in meno di ${item.name}`} disabled={total <= 1} onClick={() => onSelect(lots, total - 1)}>
              −
            </button>
            <output class="pantry-pieces">{total}</output>
            <button type="button" class="qty-field-btn" aria-label={`Un pezzo in più di ${item.name}`} disabled={total >= capacity} onClick={() => onSelect(lots, total + 1)}>
              +
            </button>
          </div>
        </div>
      ) : null}
      {selected && lots.length > 1 ? (
        <div class="pantry-choice">
          <span class="pantry-choice-parts">{parts.map(({ row: lot, pieces }) => `${pieces} × ${whenLabel(lot.expiresOn, today)}`).join(", ")}</span>
          <button type="button" class="pantry-choose" aria-label={`Scegli quali di ${item.name}`} onClick={() => onChoose(item.id)}>
            Scegli quali
          </button>
        </div>
      ) : null}
    </li>
  );
}

/** The dates of one item, each with the pieces to consume: for when they are not the ones that expire first. */
export function ChooseLotsSheet({
  name,
  lots,
  today,
  selection,
  onSet,
  onClose,
}: {
  name: string;
  lots: PantryRow[];
  today: string;
  selection: PantrySelection;
  onSet(row: PantryRow, pieces: number): void;
  onClose(): void;
}) {
  const total = selectedOfItem(selection, lots);
  return (
    <div class="sheet-backdrop" onClick={onClose}>
      <section class="sheet bottom-sheet" role="dialog" aria-modal="true" aria-label={`Quali di ${name}`} onClick={(e) => e.stopPropagation()}>
        <div class="sheet-handle-bar">
          <div class="sheet-handle" />
        </div>
        <div class="sheet-header">
          <h3 class="sheet-title">{name} · quali?</h3>
          <button type="button" class="sheet-close" aria-label="Chiudi" onClick={onClose}>
            <CloseIcon size={16} />
          </button>
        </div>
        <div class="pantry-choose-body">
          <p class="pantry-choose-help">Quanti consumi di ciascuna data. Senza scegliere, si consuma prima ciò che scade prima.</p>
          {lots.map((lot) => {
            const pieces = selection.get(lot.key) ?? 0;
            const label = `${name}, ${whenLabel(lot.expiresOn, today)}`;
            const tag = lot.expiresOn === null ? null : dueTag(lot.expiresOn, today);
            return (
              <div key={lot.key} class="pantry-choose-lot">
                <span class="pantry-choose-when">
                  {tag ? <span class={`due-tag expiry-tag--${tag.tone}`}>{tag.text}</span> : <span class="due-tag expiry-tag--later">Senza data</span>}
                  <span class="item-meta">{lot.stock === null ? "1 confezione" : `${lot.stock} in casa`}</span>
                </span>
                <div class="pantry-stepper" role="group" aria-label={`Pezzi da consumare di ${label}`}>
                  <button type="button" class="qty-field-btn" aria-label={`Un pezzo in meno di ${label}`} disabled={pieces <= 0} onClick={() => onSet(lot, pieces - 1)}>
                    −
                  </button>
                  <output class="pantry-pieces">{pieces}</output>
                  <button type="button" class="qty-field-btn" aria-label={`Un pezzo in più di ${label}`} disabled={pieces >= capacityOf(lot)} onClick={() => onSet(lot, pieces + 1)}>
                    +
                  </button>
                </div>
              </div>
            );
          })}
          <button type="button" class="consume-confirm" onClick={onClose}>
            Fatto · {total} {total === 1 ? "pezzo" : "pezzi"}
          </button>
        </div>
      </section>
    </div>
  );
}

/** One titled group of pantry rows; nothing when it has none, unless it has a link on its title row. */
export function PantrySection({
  title,
  titleId,
  groups,
  action,
  ...controls
}: PantryRowControls & { title: string; titleId: string; groups: PantryGroup[]; action?: ComponentChildren }) {
  if (groups.length === 0 && !action) return null;
  return (
    <section aria-labelledby={titleId} class="list-section">
      <SectionHeader titleId={titleId} title={title} count={groups.length || null} accent="pantry" action={action} />
      {groups.length === 0 ? null : (
        <ul class="cards-list">
          {groups.map((group) => (
            <PantryItem key={group.row.item.id} group={group} {...controls} />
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

/** Every row of the pantry, for the dates of an item that are not in the section where it is shown. */
export const allPantryRows = (view: PantryView): PantryRow[] => [...view.toConsume, ...view.stock, ...view.later];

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
      groups={groupRows(homePantryRows(view), allPantryRows(view), new Set())}
      action={link}
      {...controls}
    />
  );
}

/** The groups of the "Dispensa" screen: each item once, in the first where it has something. */
export function PantryList({ view, ...controls }: PantryRowControls & { view: PantryView }) {
  if (view.tracked === 0) {
    return <p class="empty-card">La dispensa è vuota. Apri un articolo e, nella scheda «Dispensa», scegli cosa seguire.</p>;
  }
  if (view.toConsume.length + view.stock.length + view.later.length === 0) {
    return <p class="empty-card">Niente in casa con una scadenza o da contare.</p>;
  }
  const all = allPantryRows(view);
  const shown = new Set<string>();
  return (
    <>
      <PantrySection title="Da consumare" titleId="section-consume" groups={groupRows(view.toConsume, all, shown)} {...controls} />
      <PantrySection title="Scorte" titleId="section-stock" groups={groupRows(view.stock, all, shown)} {...controls} />
      <PantrySection title="Più avanti" titleId="section-later" groups={groupRows(view.later, all, shown)} {...controls} />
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
