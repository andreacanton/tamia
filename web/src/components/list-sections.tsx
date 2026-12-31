/** @jsxImportSource preact */
import { piecesLeft, quantityCount, type ElsewhereRow, type Item, type Place, type PriceValue } from "@tamia/domain";
import type { ButtonHTMLAttributes, ComponentChildren, LiHTMLAttributes } from "preact";
import { brandsLabel, dueTag, formatMax, formatUnitPrice, memoAge, quantityLabel, repeatLabel, stockLabel } from "../format.ts";
import type { UndoToast } from "../use-undo-toast.ts";
import { ArchiveIcon, CheckIcon, ChevronDownIcon, ChevronRightIcon, GripIcon, MinusIcon, PlusIcon, RepeatIcon } from "./icons.tsx";
import { Toast } from "./toast.tsx";

type Accent = "needed" | "watchlist" | "reminder" | "pantry";

type DragRowPropsFn = (index: number) => LiHTMLAttributes<HTMLLIElement>;
type DragHandlePropsFn = (index: number) => ButtonHTMLAttributes<HTMLButtonElement>;

export function SectionHeader({
  titleId,
  title,
  count,
  accent,
  hint,
  action,
}: {
  titleId: string;
  title: string;
  /** `null` shows no badge. */
  count: number | null;
  accent: Accent;
  hint?: string;
  action?: ComponentChildren;
}) {
  return (
    <div class="section-header" data-motion={titleId}>
      <div class="section-header-left">
        <h2 id={titleId} class="section-title">
          {title}
        </h2>
        {count === null ? null : <span class={`section-count section-count--${accent}`}>{count}</span>}
      </div>
      {hint ? <span class="section-hint">{hint}</span> : null}
      {action}
    </div>
  );
}

/**
 * What a swipe does, shown in the space the row leaves (see `useRowSwipe`): check on its left, archive on its
 * right, or archive on both for a row with no check.
 */
function SwipeActions({ archiveOnly = false }: { archiveOnly?: boolean }) {
  return (
    <>
      <span class={`swipe-action swipe-action--start ${archiveOnly ? "swipe-action--archive" : "swipe-action--check"}`} aria-hidden="true">
        {archiveOnly ? <ArchiveIcon size={24} /> : <CheckIcon size={24} />}
      </span>
      <span class="swipe-action swipe-action--end swipe-action--archive" aria-hidden="true">
        <ArchiveIcon size={24} />
      </span>
    </>
  );
}

export type DropLineProps = { ref?: (el: HTMLElement | null) => void; class: string; style?: LiHTMLAttributes<HTMLLIElement>["style"] };

/** The dashed line between "Da comprare" and "Da tenere d'occhio": no text, rows are dragged across it. */
export function DropLine({ props }: { props?: DropLineProps }) {
  return <li ref={props?.ref} class={props?.class ?? "drop-line"} style={props?.style} aria-hidden="true" />;
}

function DragHandle({ name, props }: { name: string; props: ButtonHTMLAttributes<HTMLButtonElement> }) {
  return (
    <button type="button" aria-label={`Trascina ${name}`} {...props}>
      <GripIcon size={16} />
    </button>
  );
}

/** What is left at home of a counted item, on the rows to buy of Home. */
const leftAtHome = (item: Item): string | null => {
  const left = piecesLeft(item);
  return left === null ? null : stockLabel(left);
};

/** "+" alone at 1, "− N +" from 2 up. Free text ("500 g") is a button that opens the item. */
function RowQuantity({ item, onStep, onOpen }: { item: Item; onStep(itemId: string, delta: 1 | -1): void; onOpen(itemId: string): void }) {
  const count = quantityCount(item.quantity);
  if (count === null) {
    return (
      <button type="button" class="row-qty-text" aria-label={`Quantità di ${item.name}: ${item.quantity}`} onClick={() => onOpen(item.id)}>
        {item.quantity}
      </button>
    );
  }
  return (
    <div class="row-stepper" role="group" aria-label={`Quantità di ${item.name}`}>
      {count > 1 ? (
        <>
          <button type="button" class="row-step" aria-label={`Uno in meno di ${item.name}`} onClick={() => onStep(item.id, -1)}>
            <MinusIcon size={18} />
          </button>
          <span class="row-count" aria-live="polite">{count}</span>
        </>
      ) : null}
      <button type="button" class="row-step row-step--more" aria-label={`Uno in più di ${item.name}`} onClick={() => onStep(item.id, 1)}>
        <PlusIcon size={18} />
      </button>
    </div>
  );
}

/** Missing price in Store mode: the dashed ochre "+ prezzo" button. */
function MissingPriceButton({ item, onClick }: { item: Item; onClick(item: Item): void }) {
  return (
    <button
      type="button"
      class="store-price-btn is-missing"
      aria-label={`Prezzo mancante ${item.name}`}
      onClick={() => onClick(item)}
    >
      + prezzo
    </button>
  );
}

function StorePriceButton({ item, price, onClick }: { item: Item; price: PriceValue; onClick(item: Item): void }) {
  return (
    <button type="button" class="store-price-btn" onClick={() => onClick(item)}>
      {formatUnitPrice(price.cents, item.unit)}
    </button>
  );
}

/** On Home the brand of the price shown, in Store mode every brand at the place. */
const rowBrands = ({ price, prices }: { price: PriceValue | null; prices?: readonly PriceValue[] }) =>
  brandsLabel(prices ?? (price ? [price] : []));

export interface NeededListRow {
  item: Item;
  price: PriceValue | null;
  /** Store mode: the price of every brand at the place. */
  prices?: readonly PriceValue[];
  place?: Place | null;
}

export interface NeededSectionProps<T extends NeededListRow, W extends WatchlistListRow = WatchlistListRow> {
  rows: T[];
  emptyMessage: string;
  storeMode?: boolean;
  /** Store mode only: without it the rows have no checkbox and a swipe either way archives. */
  onCheck?(row: T): void;
  onOpen(itemId: string): void;
  onPriceClick?(item: Item): void;
  /** Home only: changes the quantity from the row. */
  onStep?(itemId: string, delta: 1 | -1): void;
  dragRowProps?: DragRowPropsFn;
  dragHandleProps?: DragHandlePropsFn;
  /** Home only: watchlist rows at the end of the same list, not counted, reordered among themselves. */
  watchlist?: Omit<WatchlistSectionProps<W>, "storeMode" | "onOpen" | "onPriceClick"> & { lineProps?: DropLineProps };
  /** Shown at the end of the section, under the list (the cart in Store mode). */
  children?: ComponentChildren;
}

/**
 * "Da comprare": name, one meta line, drag handle. On Home the list is written: the quantity is a stepper on
 * the right, the price is on the meta line and nothing checks a row. In Store mode there is a checkbox, the
 * quantity is plain text at the start of the meta line and the price a button (or the dashed "+ prezzo" one
 * while missing).
 */
export function NeededSection<T extends NeededListRow, W extends WatchlistListRow = WatchlistListRow>({
  rows,
  emptyMessage,
  storeMode = false,
  onCheck,
  onOpen,
  onPriceClick,
  onStep,
  dragRowProps,
  dragHandleProps,
  watchlist,
  children,
}: NeededSectionProps<T, W>) {
  return (
    <section aria-labelledby="section-needed" class="list-section">
      <SectionHeader
        titleId="section-needed"
        title="Da comprare"
        count={rows.length}
        accent="needed"
        hint={storeMode ? "Ordine percorso" : undefined}
      />
      {rows.length === 0 && !watchlist?.rows.length ? (
        <div class="empty-card" data-motion="empty-needed">{emptyMessage}</div>
      ) : (
        <ul class="cards-list">
          {rows.map((row, i) => {
            const rp = dragRowProps?.(i);
            const qty = quantityLabel(row.item.quantity);
            const storePrice = storeMode && onPriceClick !== undefined;
            const price = !storePrice && row.price ? formatUnitPrice(row.price.cents, row.item.unit) : null;
            const meta = [storeMode ? null : leftAtHome(row.item), storePrice ? qty : null, price, rowBrands(row), row.item.note].filter(Boolean).join(" · ");
            const showPlace = !storePrice && row.place;
            return (
              <li
                key={row.item.id}
                {...rp}
                data-item-id={row.item.id}
                data-swipe={onCheck ? undefined : "archive"}
                data-motion={`item:${row.item.id}`}
                class={["item-card", rp?.class].filter(Boolean).join(" ")}
              >
                <SwipeActions archiveOnly={!onCheck} />
                {onCheck ? (
                  <input
                    type="checkbox"
                    class="item-check"
                    checked={false}
                    aria-label={`Spunta ${row.item.name}`}
                    onChange={() => onCheck(row)}
                  />
                ) : null}
                <div class="item-body">
                  <button type="button" class="item-main name" onClick={() => onOpen(row.item.id)}>
                    {row.item.name}
                  </button>
                  {showPlace || meta ? (
                    <div class="item-meta-line">
                      {showPlace ? <span class="place-tag">{row.place!.name}</span> : null}
                      {meta ? <span class="item-meta">{meta}</span> : null}
                    </div>
                  ) : null}
                </div>
                {storePrice ? (
                  row.price ? (
                    <StorePriceButton item={row.item} price={row.price} onClick={onPriceClick} />
                  ) : (
                    <MissingPriceButton item={row.item} onClick={onPriceClick} />
                  )
                ) : onStep ? (
                  <RowQuantity item={row.item} onStep={onStep} onOpen={onOpen} />
                ) : null}
                {dragHandleProps ? <DragHandle name={row.item.name} props={dragHandleProps(i)} /> : null}
              </li>
            );
          })}
          {watchlist ? (
            <>
              {watchlist.lineProps ? <DropLine props={watchlist.lineProps} /> : null}
              {watchlistItems(watchlist.rows, { ...watchlist, onOpen })}
            </>
          ) : null}
        </ul>
      )}
      {children}
    </section>
  );
}

export interface WatchlistListRow {
  item: Item;
  price: PriceValue | null;
  /** Store mode: the price of every brand at the place. */
  prices?: readonly PriceValue[];
  place?: Place | null;
}

export interface WatchlistSectionProps<T extends WatchlistListRow> {
  rows: T[];
  storeMode?: boolean;
  /** Store mode only, as in `NeededSectionProps`. */
  onCheck?(row: T): void;
  onOpen(itemId: string): void;
  onPriceClick?(item: Item): void;
  dragRowProps?: DragRowPropsFn;
  dragHandleProps?: DragHandlePropsFn;
}

/**
 * A watchlist row is dashed and quieter. On Home it shows its price and its threshold as "max X €" in plain
 * text: a reference only, never compared with the price. In Store mode the price is a button and the threshold
 * sits on the meta line.
 */
function watchlistItems<T extends WatchlistListRow>(
  rows: T[],
  { storeMode = false, onCheck, onOpen, onPriceClick, dragRowProps, dragHandleProps }: Omit<WatchlistSectionProps<T>, "rows">,
) {
  return rows.map((row, i) => {
    const rp = dragRowProps?.(i);
    const max = row.item.threshold === null ? null : formatMax(row.item.threshold);
    const storePrice = storeMode && onPriceClick !== undefined;
    const showPlace = !storePrice && row.place;
    const meta = [storeMode ? null : leftAtHome(row.item), storePrice ? max : null, rowBrands(row)].filter(Boolean).join(" · ");
    return (
      <li
        key={row.item.id}
        {...rp}
        data-item-id={row.item.id}
        data-swipe={onCheck ? undefined : "archive"}
        data-motion={`item:${row.item.id}`}
        class={["item-card item-card--watchlist", rp?.class].filter(Boolean).join(" ")}
      >
        <SwipeActions archiveOnly={!onCheck} />
        {onCheck ? (
          <button
            type="button"
            role="checkbox"
            aria-checked={false}
            aria-label={`Spunta ${row.item.name}`}
            class="item-check item-check--watchlist"
            onClick={() => onCheck(row)}
          />
        ) : null}
        <div class="item-body">
          <button type="button" class="item-main name" onClick={() => onOpen(row.item.id)}>
            {row.item.name}
          </button>
          {showPlace || meta ? (
            <div class="item-meta-line">
              {showPlace ? <span class="place-tag">{row.place!.name}</span> : null}
              {meta ? <span class="item-meta">{meta}</span> : null}
            </div>
          ) : null}
        </div>
        {storePrice ? (
          row.price ? (
            <StorePriceButton item={row.item} price={row.price} onClick={onPriceClick} />
          ) : (
            <MissingPriceButton item={row.item} onClick={onPriceClick} />
          )
        ) : row.price || max ? (
          <div class="item-side">
            {row.price ? <span class="item-price">{formatUnitPrice(row.price.cents, row.item.unit)}</span> : null}
            {max ? <span class="item-max">{max}</span> : null}
          </div>
        ) : null}
        {dragHandleProps ? <DragHandle name={row.item.name} props={dragHandleProps(i)} /> : null}
      </li>
    );
  });
}

/** "Da tenere d'occhio", its own section in Store mode, opened by the dashed line. */
export function WatchlistSection<T extends WatchlistListRow>({
  rows,
  storeMode = false,
  onCheck,
  onOpen,
  onPriceClick,
  dragRowProps,
  dragHandleProps,
  lineProps,
}: WatchlistSectionProps<T> & { lineProps?: DropLineProps }) {
  return (
    <section aria-labelledby="section-watchlist" class="list-section">
      {/* The dashed line is the only thing shown; the name stays for screen readers. */}
      <h2 id="section-watchlist" class="sr-only">
        Da tenere d'occhio
      </h2>
      {lineProps || rows.length > 0 ? (
        <ul class="cards-list">
          {lineProps ? <DropLine props={lineProps} /> : null}
          {watchlistItems(rows, { storeMode, onCheck, onOpen, onPriceClick, dragRowProps, dragHandleProps })}
        </ul>
      ) : null}
    </section>
  );
}

export interface ReminderListRow {
  item: Item;
  place?: Place | null;
}

export interface RemindersSectionProps<T extends ReminderListRow> {
  /** "Da ricordare" on Home, "Memo" in Store mode, "Da fare" and "In arrivo" on the Memo screen. */
  title: string;
  /** Id of the heading, when a screen has more than one section of memos. */
  titleId?: string;
  rows: T[];
  /** The local day, for the due tags and the age. */
  today: string;
  emptyMessage?: string;
  onCheck(row: T): void;
  onOpen(itemId: string): void;
  dragRowProps?: DragRowPropsFn;
  dragHandleProps?: DragHandlePropsFn;
  /** Home only: the link on the title row. With it, an empty section shows no count. */
  action?: ComponentChildren;
  /** Shown at the end of the section, under the list (the upcoming memos on Home). */
  children?: ComponentChildren;
}

/**
 * Memos (state `reminder`): ochre rows with a "repetition · place · age · note" meta line and, when dated, the
 * due tag on the right. No drag handle in Store mode and in "In arrivo".
 */
export function RemindersSection<T extends ReminderListRow>({
  title,
  titleId = "section-reminders",
  rows,
  today,
  emptyMessage,
  onCheck,
  onOpen,
  dragRowProps,
  dragHandleProps,
  action,
  children,
}: RemindersSectionProps<T>) {
  return (
    <section aria-labelledby={titleId} class="list-section">
      <SectionHeader titleId={titleId} title={title} count={action && rows.length === 0 ? null : rows.length} accent="reminder" action={action} />
      {rows.length === 0 ? (
        emptyMessage ? <div class="empty-card" data-motion={`empty-${titleId}`}>{emptyMessage}</div> : null
      ) : (
        <ul class="cards-list">
          {rows.map((row, i) => {
            const rp = dragRowProps?.(i);
            const { dueOn, repeat } = row.item;
            const age = dueOn === null ? memoAge(row.item.reminderSince, today) : null;
            const meta = [repeat ? repeatLabel(repeat) : null, row.place?.name, age, row.item.note].filter(Boolean).join(" · ");
            const tag = dueOn === null ? null : dueTag(dueOn, today);
            return (
              <li
                key={row.item.id}
                {...rp}
                data-item-id={row.item.id}
                data-motion={`item:${row.item.id}`}
                class={["item-card item-card--reminder", rp?.class].filter(Boolean).join(" ")}
              >
                <SwipeActions />
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={false}
                  aria-label={`Spunta ${row.item.name}`}
                  class="item-check item-check--reminder"
                  onClick={() => onCheck(row)}
                />
                <div class="item-body">
                  <button type="button" class="item-main name" onClick={() => onOpen(row.item.id)}>
                    {row.item.name}
                  </button>
                  {meta ? (
                    <div class="item-meta-line">
                      {repeat ? (
                        // The repetition is written right after it: the icon is not read out.
                        <span class="repeat-mark" aria-hidden="true">
                          <RepeatIcon size={14} />
                        </span>
                      ) : null}
                      <span class="item-meta">{meta}</span>
                    </div>
                  ) : null}
                </div>
                {tag ? <span class={`due-tag due-tag--${tag.tone}`}>{tag.text}</span> : null}
                {dragHandleProps ? <DragHandle name={row.item.name} props={dragHandleProps(i)} /> : null}
              </li>
            );
          })}
        </ul>
      )}
      {children}
    </section>
  );
}

/** The one row on Home for the memos not yet due: how many, and the next one. Opens the Memo screen. */
export function UpcomingMemos({ rows, today }: { rows: ReminderListRow[]; today: string }) {
  const next = rows[0]?.item;
  if (!next?.dueOn) return null;
  return (
    <a href="#/memo" class="upcoming-row" data-motion="upcoming-memos">
      <span class="upcoming-count">{`${rows.length} in arrivo · `}</span>
      <span class="upcoming-name">{next.name}</span>
      <span class="upcoming-day">{`, ${dueTag(next.dueOn, today).text.toLowerCase()}`}</span>
      <ChevronRightIcon size={16} class="upcoming-chevron" />
    </a>
  );
}

/** Stands in for the Home list until the saved items, or on a new phone the first sync, are there. */
export function ListSkeleton() {
  return (
    <div class="skeleton-list" role="status" aria-label="Caricamento della lista" data-testid="list-skeleton">
      <div class="skeleton-row" />
      <div class="skeleton-row" />
      <div class="skeleton-row" />
    </div>
  );
}

/** Collapsible "Per altri luoghi" list in Store mode. */
export function ElsewhereSection({ rows }: { rows: ElsewhereRow[] }) {
  if (rows.length === 0) return null;
  return (
    <details class="elsewhere elsewhere-box" data-motion="elsewhere">
      <summary class="elsewhere-summary">
        <span class="elsewhere-summary-title">
          Per altri luoghi <span class="elsewhere-count">{rows.length}</span>
        </span>
        <ChevronDownIcon size={18} class="elsewhere-chevron" />
      </summary>
      <ul class="elsewhere-list">
        {rows.map(({ item, place }) => (
          <li key={item.id} class="elsewhere-row">
            <span class="elsewhere-name">{item.name}</span>
            {place ? <span class="place-tag">{place.name}</span> : null}
          </li>
        ))}
      </ul>
    </details>
  );
}

/** The "Annulla" toast of the action just made, above the bottom bar. */
export function FloatingUndoToast({ toast, onUndo }: { toast: UndoToast | null; onUndo: () => void }) {
  if (!toast) return null;
  return (
    <Toast actionLabel="Annulla" onAction={onUndo} extra={toast.action}>
      {toast.label}
    </Toast>
  );
}
