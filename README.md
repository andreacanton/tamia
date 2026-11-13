# Tamia

A shared grocery list for two that never loses an item.

In Greek, *tamíē* is the keeper of the storeroom — Eurycleia's role in the Odyssey.

## Why

In a plain checklist app like Google Keep, checking an item buries it among hundreds
of crossed-out entries. Tamia keeps every item in a permanent catalog and only changes its state:

- **Needed** — to buy now, sorted by the learned route through the store
- **Watchlist** — buy only below a price threshold
- **Reminder** — not a purchase, shown only at its place
- **Catalog** — not needed now, one tap to bring back

It tracks the latest unit price per item × store, picks Home or Store mode via GPS on open,
and syncs in real time between two phones, offline-first.

## Stack

Bun, SQLite, PWA, accessed over Tailscale.

## Status

Pre-MVP. See the [MVP brief](https://claude.ai/artifact/PSYhvUgpDwWipPkKk4yxJs).
