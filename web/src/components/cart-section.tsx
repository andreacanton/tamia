/** @jsxImportSource preact */
import type { CartRow, Lot } from "@tamia/domain";
import { dueTag, formatUnitPrice } from "../format.ts";
import { CalendarIcon, CartIcon, CheckIcon, ChevronDownIcon } from "./icons.tsx";

/** What the button of a row says of the dates written: the nearest, and how many when there are more. */
export function expiryTagOf(lots: readonly Lot[], today: string): string {
  const first = dueTag(lots[0]!.expiresOn!, today).text;
  return lots.length === 1 ? first : `${first} · ${lots.length} date`;
}

/**
 * "Nel carrello" in Store mode: what has been checked at this place during the current visit, by anyone.
 * Tapping a row puts the item back in the section it came from. Hidden while the cart is empty.
 */
export function CartSection({
  rows,
  today,
  onPutBack,
  onExpiry,
}: {
  rows: CartRow[];
  today: string;
  onPutBack(row: CartRow): void;
  /** Opens the date written on the pack, there for what the pantry follows or has not been asked about, never for a memo. */
  onExpiry(row: CartRow): void;
}) {
  if (rows.length === 0) return null;
  return (
    <details class="cart-box" open data-motion="cart">
      <summary class="cart-summary">
        <span class="cart-summary-title">
          <CartIcon size={18} />
          Nel carrello <span class="cart-count">{rows.length}</span>
        </span>
        <ChevronDownIcon size={18} class="cart-chevron" />
      </summary>
      <ul class="cart-list">
        {rows.map((row) => (
          <li key={row.item.id} class="cart-item">
            <button
              type="button"
              class="cart-row"
              data-motion={`cart:${row.item.id}`}
              aria-label={`Rimetti in lista ${row.item.name}`}
              onClick={() => onPutBack(row)}
            >
              <span class="cart-tick" aria-hidden="true">
                <CheckIcon size={14} />
              </span>
              <span class="cart-name">{row.item.name}</span>
              {row.price ? <span class="cart-price">{formatUnitPrice(row.price.cents, row.item.unit)}</span> : null}
            </button>
            {row.item.state === "reminder" || row.item.track === "none" ? null : (
              <button
                type="button"
                class={row.item.boughtExpiry === null ? "cart-expiry" : "cart-expiry has-date"}
                aria-label={row.item.boughtExpiry === null ? `Scadenza di ${row.item.name}` : `Scadenza di ${row.item.name}: ${expiryTagOf(row.item.boughtExpiry, today)}`}
                onClick={() => onExpiry(row)}
              >
                <CalendarIcon size={14} />
                {row.item.boughtExpiry === null ? "Scadenza" : expiryTagOf(row.item.boughtExpiry, today)}
              </button>
            )}
          </li>
        ))}
      </ul>
      <p class="cart-hint">Tocca per rimetterlo in lista</p>
    </details>
  );
}
