/** @jsxImportSource preact */
import type { CartRow } from "@tamia/domain";
import { formatUnitPrice } from "../format.ts";
import { CartIcon, CheckIcon, ChevronDownIcon } from "./icons.tsx";

/**
 * "Nel carrello" in Store mode: what has been checked at this place during the current visit, by anyone.
 * Tapping a row puts the item back in the section it came from. Hidden while the cart is empty.
 */
export function CartSection({ rows, onPutBack }: { rows: CartRow[]; onPutBack(row: CartRow): void }) {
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
          <li key={row.item.id}>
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
          </li>
        ))}
      </ul>
      <p class="cart-hint">Tocca per rimetterlo in lista</p>
    </details>
  );
}
