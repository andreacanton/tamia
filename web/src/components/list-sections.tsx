/** @jsxImportSource preact */
import type { ElsewhereRow, Item, Place, PriceValue } from "@tamia/domain";
import type { ButtonHTMLAttributes, ComponentChildren, LiHTMLAttributes } from "preact";
import { formatMax, formatThreshold, formatUnitPrice, quantityLabel, stepQuantity } from "../format.ts";
import type { UndoToast } from "../use-undo-toast.ts";
import { BookmarkIcon, CheckIcon, EyeIcon, GripIcon } from "./icons.tsx";

type Accent = "needed" | "watchlist" | "reminder";

type DragRowPropsFn = (index: number) => LiHTMLAttributes<HTMLLIElement>;
type DragHandlePropsFn = (index: number) => ButtonHTMLAttributes<HTMLButtonElement>;

function SectionHeader({
  titleId,
  title,
  count,
  accent,
  hint,
}: {
  titleId: string;
  title: string;
  count: number;
  accent: Accent;
  hint?: string;
}) {
  return (
    <div class="section-header">
      <div class="section-header-left">
        <span class={`section-dot section-dot--${accent}`} aria-hidden="true" />
        <h2 id={titleId} class={`section-title section-title--${accent}`}>
          {title}
        </h2>
        <span class={`section-count section-count--${accent}`}>{count}</span>
      </div>
      {hint ? <span class={`section-hint section-hint--${accent}`}>{hint}</span> : null}
    </div>
  );
}

export interface NeededListRow {
  item: Item;
  price: PriceValue | null;
  place?: Place | null;
}

export interface NeededSectionProps<T extends NeededListRow> {
  rows: T[];
  emptyMessage: string;
  storeMode?: boolean;
  onCheck(row: T): void;
  onOpen(itemId: string): void;
  onPriceClick?(item: Item): void;
  onQuantityChange?(item: Item, quantity: string | null): void;
  dragRowProps?: DragRowPropsFn;
  dragHandleProps?: DragHandlePropsFn;
  /** Shown at the end of the section, under the list (the cart in Store mode). */
  children?: ComponentChildren;
}

/** Renders the "Da comprare" section with mint accent and optional route drag handles. */
export function NeededSection<T extends NeededListRow>({
  rows,
  emptyMessage,
  storeMode = false,
  onCheck,
  onOpen,
  onPriceClick,
  onQuantityChange,
  dragRowProps,
  dragHandleProps,
  children,
}: NeededSectionProps<T>) {
  return (
    <section aria-labelledby="section-needed" class="list-section">
      <SectionHeader
        titleId="section-needed"
        title="Da comprare"
        count={rows.length}
        accent="needed"
        hint={storeMode ? "Ordine percorso" : undefined}
      />
      {rows.length === 0 ? (
        <div class="empty-card">{emptyMessage}</div>
      ) : (
        <ul class="cards-list">
          {rows.map((row, i) => {
            const rp = dragRowProps?.(i);
            const meta = row.item.note;
            const qtyLabel = quantityLabel(row.item.quantity);
            const qtyDown = stepQuantity(row.item.quantity, -1);
            const qtyUp = stepQuantity(row.item.quantity, 1);
            return (
              <li key={row.item.id} {...rp} class={["item-card item-card--needed", rp?.class].filter(Boolean).join(" ")}>
                <input
                  type="checkbox"
                  class="item-check"
                  checked={false}
                  aria-label={`Spunta ${row.item.name}`}
                  onChange={() => onCheck(row)}
                />
                <button type="button" class="item-main name" onClick={() => onOpen(row.item.id)}>
                  <span class="item-name">{row.item.name}</span>
                  {meta ? <span class="item-meta">{meta}</span> : null}
                </button>
                {onQuantityChange ? (
                  <div class="qty-stepper" role="group" aria-label={`Quantità ${row.item.name}`}>
                    <button
                      type="button"
                      class="qty-btn"
                      aria-label="Diminuisci quantità"
                      disabled={qtyDown === undefined}
                      onClick={() => qtyDown !== undefined && onQuantityChange(row.item, qtyDown)}
                    >
                      −
                    </button>
                    {qtyUp === undefined ? (
                      <button
                        type="button"
                        class="qty-value qty-text"
                        aria-label={`Modifica quantità: ${qtyLabel}`}
                        onClick={() => onOpen(row.item.id)}
                      >
                        {qtyLabel}
                      </button>
                    ) : qtyLabel !== null ? (
                      <span class="qty-value">{qtyLabel}</span>
                    ) : null}
                    <button
                      type="button"
                      class="qty-btn"
                      aria-label="Aumenta quantità"
                      disabled={qtyUp === undefined}
                      onClick={() => qtyUp !== undefined && onQuantityChange(row.item, qtyUp)}
                    >
                      +
                    </button>
                  </div>
                ) : qtyLabel !== null ? (
                  <span class="qty-badge">{qtyLabel}</span>
                ) : null}
                {storeMode && onPriceClick ? (
                  row.price ? (
                    <button type="button" class="store-price-btn" onClick={() => onPriceClick(row.item)}>
                      <span>{formatUnitPrice(row.price.cents, row.item.unit)}</span>
                      {row.price.offer ? <span class="offer-dot" aria-label="In offerta" /> : null}
                    </button>
                  ) : (
                    <button
                      type="button"
                      class="store-price-btn is-missing"
                      aria-label={`Prezzo mancante ${row.item.name}`}
                      onClick={() => onPriceClick(row.item)}
                    >
                      + Prezzo
                    </button>
                  )
                ) : row.place ? (
                  <span class={`price-pill${row.price ? "" : " is-place-only"}`}>
                    {row.place.name}
                    {row.price ? (
                      <>
                        {" "}
                        · <strong>{formatUnitPrice(row.price.cents, row.item.unit)}</strong>
                      </>
                    ) : null}
                  </span>
                ) : null}
                {dragHandleProps ? (
                  <button type="button" aria-label={`Trascina ${row.item.name}`} {...dragHandleProps(i)}>
                    <GripIcon size={16} />
                  </button>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
      {children}
    </section>
  );
}

export interface WatchlistListRow {
  item: Item;
  price: PriceValue | null;
  place?: Place | null;
  belowThreshold?: boolean;
}

export interface WatchlistSectionProps<T extends WatchlistListRow> {
  rows: T[];
  storeMode?: boolean;
  onCheck(row: T): void;
  onOpen(itemId: string): void;
  onPriceClick?(item: Item): void;
  dragRowProps?: DragRowPropsFn;
  dragHandleProps?: DragHandlePropsFn;
}

/**
 * Renders the "Da tenere d'occhio" (Watchlist) section with amber accent. On Home a row shows its price
 * and "max X €", with no badge; Store mode keeps the below-threshold highlight. Optional drag handles.
 */
export function WatchlistSection<T extends WatchlistListRow>({
  rows,
  storeMode = false,
  onCheck,
  onOpen,
  onPriceClick,
  dragRowProps,
  dragHandleProps,
}: WatchlistSectionProps<T>) {
  return (
    <section aria-labelledby="section-watchlist" class="list-section">
      <SectionHeader
        titleId="section-watchlist"
        title="Da tenere d'occhio"
        count={rows.length}
        accent="watchlist"
        hint="Solo se conviene"
      />
      {rows.length > 0 ? (
        <ul class="cards-list">
          {rows.map((row, i) => {
            const rp = dragRowProps?.(i);
            const below = storeMode && row.belowThreshold === true;
            const hasPills = below || row.item.threshold !== null || row.price !== null || row.place != null;
            return (
              <li
                key={row.item.id}
                {...rp}
                class={["item-card item-card--watchlist", below ? "is-below" : null, rp?.class].filter(Boolean).join(" ")}
              >
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={false}
                  aria-label={`Spunta ${row.item.name}`}
                  class="check-icon-btn check-icon-btn--watchlist"
                  onClick={() => onCheck(row)}
                >
                  <EyeIcon size={18} />
                </button>
                <div class="item-card-body">
                  <div class="item-card-top">
                    <button type="button" class="item-main name" onClick={() => onOpen(row.item.id)}>
                      <span class="item-name">{row.item.name}</span>
                    </button>
                    {storeMode && onPriceClick ? (
                      row.price ? (
                        <button type="button" class="store-price-btn" onClick={() => onPriceClick(row.item)}>
                          Aggiorna
                        </button>
                      ) : (
                        <button
                          type="button"
                          class="store-price-btn is-missing-watch"
                          aria-label={`Prezzo mancante ${row.item.name}`}
                          onClick={() => onPriceClick(row.item)}
                        >
                          + Prezzo
                        </button>
                      )
                    ) : null}
                  </div>
                  {hasPills ? (
                    <div class="watch-pills">
                      {below ? <span class="watch-pill watch-pill--below">Sotto soglia!</span> : null}
                      {row.item.threshold === null ? null : storeMode ? (
                        <span class="watch-pill watch-pill--threshold">{formatThreshold(row.item.threshold, row.item.unit)}</span>
                      ) : (
                        <span class="watch-max">{formatMax(row.item.threshold)}</span>
                      )}
                      {row.price ? (
                        <span class="watch-pill watch-pill--price">
                          {row.place ? `${row.place.name} · ` : ""}
                          <strong>{formatUnitPrice(row.price.cents, row.item.unit)}</strong>
                        </span>
                      ) : row.place ? (
                        <span class="watch-pill watch-pill--price">{row.place.name}</span>
                      ) : null}
                    </div>
                  ) : null}
                </div>
                {dragHandleProps ? (
                  <button type="button" aria-label={`Trascina ${row.item.name}`} {...dragHandleProps(i)}>
                    <GripIcon size={16} />
                  </button>
                ) : null}
              </li>
            );
          })}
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
  rows: T[];
  storeMode?: boolean;
  emptyMessage?: string;
  onCheck(row: T): void;
  onOpen(itemId: string): void;
  dragRowProps?: DragRowPropsFn;
  dragHandleProps?: DragHandlePropsFn;
}

/** Renders the "Promemoria" section with indigo accent and optional drag handles in Home mode. */
export function RemindersSection<T extends ReminderListRow>({
  rows,
  storeMode = false,
  emptyMessage,
  onCheck,
  onOpen,
  dragRowProps,
  dragHandleProps,
}: RemindersSectionProps<T>) {
  return (
    <section aria-labelledby="section-reminders" class="list-section">
      <SectionHeader
        titleId="section-reminders"
        title="Promemoria"
        count={rows.length}
        accent="reminder"
        hint={storeMode ? "Filtrati per luogo" : undefined}
      />
      {rows.length === 0 ? (
        emptyMessage ? <div class="empty-card">{emptyMessage}</div> : null
      ) : (
        <ul class="cards-list">
          {rows.map((row, i) => {
            const rp = dragRowProps?.(i);
            return (
              <li key={row.item.id} {...rp} class={["item-card item-card--reminder", rp?.class].filter(Boolean).join(" ")}>
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={false}
                  aria-label={`Spunta ${row.item.name}`}
                  class="check-icon-btn check-icon-btn--reminder"
                  onClick={() => onCheck(row)}
                >
                  <BookmarkIcon size={16} />
                </button>
                <button type="button" class="item-main name" onClick={() => onOpen(row.item.id)}>
                  <span class="item-name">{row.item.name}</span>
                  {row.place || row.item.note ? (
                    <span class="reminder-meta">
                      {row.place ? <span class="reminder-place-pill">{row.place.name}</span> : null}
                      {row.item.note ? <span class="item-meta">{row.item.note}</span> : null}
                    </span>
                  ) : null}
                </button>
                {dragHandleProps ? (
                  <button type="button" aria-label={`Trascina ${row.item.name}`} {...dragHandleProps(i)}>
                    <GripIcon size={16} />
                  </button>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/** Collapsible "Per altri luoghi" list in Store mode. */
export function ElsewhereSection({ rows }: { rows: ElsewhereRow[] }) {
  if (rows.length === 0) return null;
  return (
    <details class="elsewhere elsewhere-box">
      <summary class="elsewhere-summary">
        <span class="elsewhere-summary-title">
          Per altri luoghi <span class="elsewhere-count">{rows.length}</span>
        </span>
        <span class="elsewhere-chevron" aria-hidden="true">
          ▾
        </span>
      </summary>
      <ul class="elsewhere-list">
        {rows.map(({ item, place }) => (
          <li key={item.id} class="elsewhere-row">
            <span class="elsewhere-name">{item.name}</span>
            {place ? <span class="price-pill is-place-only">{place.name}</span> : null}
          </li>
        ))}
      </ul>
    </details>
  );
}

/** Floating undo toast positioned above the sticky bottom quick-add bar. */
export function FloatingUndoToast({ toast, onUndo }: { toast: UndoToast | null; onUndo: () => void }) {
  if (!toast) return null;
  return (
    <div class="toast-wrap">
      <div class="toast" role="status">
        <div class="toast-content">
          <span class="toast-icon" aria-hidden="true">
            <CheckIcon size={14} />
          </span>
          <span class="toast-label">{toast.label}</span>
        </div>
        <button type="button" class="toast-undo" onClick={onUndo}>
          Annulla
        </button>
      </div>
    </div>
  );
}
