# Tamia

A shared grocery list for two that never loses an item.

In Greek, *tamíē* is the keeper of the storeroom — Eurycleia's role in the Odyssey.

This README is the source of truth for design decisions and their reasons. The original plan is the [MVP brief](https://claude.ai/artifact/PSYhvUgpDwWipPkKk4yxJs).

## Why

In Google Keep, checking an item buries it among hundreds of crossed-out entries. One note does three jobs at once:

1. **Active list** of what to buy.
2. **Price catalog**: crossed-out items with price and store.
3. **Holder of non-food reminders**, such as "take the skirt to the tailor".

Keep has only two states, and that causes mistakes. Marta leaves items to monitor (olive oil, only if cheap) active. Andrea, shopping alone, buys them by mistake. Recovering an item checked by mistake is slow. Items also do not follow the store route.

## Goals

1. **Never lose an item**: checking changes a state, it never deletes.
2. **No ambiguity in the store**: the person shopping knows what to buy, based on where they are.
3. **Prices at hand**: the latest unit price per item and store, entered in front of the price tag.
4. **Real time, offline-first**: one person can add items while the other is already in the store, and a weak signal does not block anyone.
5. **Data ownership**: no third-party services. Everything lives in a SQLite file on the home server.

## Users

| Who | Role | Success means |
|---|---|---|
| Marta | Manages the list: writes items, prices and thresholds | Prices and stores well organised, no lost items |
| Andrea | Also shops alone, reads what others wrote | Understanding unambiguously what to buy, based on where he is |

Two scenarios:

1. **At home**: check what is needed, add items, reactivate them from the catalog.
2. **In the store**: check off what is taken and, while there, enter missing prices in front of the price tag.

## Conceptual model

Every item lives in a permanent catalog and has two axes: a **state** (why it is there) and a **place** (where it makes sense to see it). Checking never deletes an item: it only changes its state.

| State | Meaning | What the person in the store sees |
|---|---|---|
| Needed | To buy | At the top, in route order |
| Watchlist | Buy only below a threshold (e.g. oil, max 9 €/l) | Separate section, highlighted if the price is below the threshold |
| Reminder | Not a purchase: something to do or remember | Only at its associated place |
| Catalog | Not needed now, can be reactivated | Hidden; recoverable via search or "recently checked" |

Why four states: Keep's two states cannot tell "buy it" from "buy it only if cheap". The watchlist is the missing state, and it is what stops wrong purchases.

"Place" is broader than a supermarket: any place tied to a purchase or a reminder (a tailor, a pharmacy). There are no product categories: the route and the place already organise the list, and categories would be one more thing to maintain.

## Prices

1. **One price per item × store pair**, only the latest, with the date it was observed. No history: the goal is the current price, not a chart.
2. **Normalised unit price**: €/kg or €/l when possible, €/piece otherwise. It exposes shrinkflation, where the pack shrinks and the shelf price stays.
3. **Suggested store is derived**: the store with the lowest latest unit price. It can be edited by hand, because price is not the only reason to choose a store.
4. **Missing prices are highlighted** in Store mode, so they get filled in while the price tag is in front of you.

## Data model

SQLite, five tables:

| Table | Holds |
|---|---|
| `place` | Name, kind (store or other), position and radius |
| `item` | The catalog entry: name, brand, unit, state, threshold, preferred place, free-text note |
| `price` | The latest price of an item at a place, with an offer flag |
| `route_weight` | Learned position of an item in a place's route |
| `event` | Log of every field change |

The code will be the source of truth for the schema. The choices that matter:

1. **Last-write-wins per field, not per item.** A check and a threshold change made at the same time do not overwrite each other.
2. **The event log drives everything else.** Undo reapplies the previous value of a field. "Recently checked" is a query on state events, newest first. Sync exchanges events.
3. **One price row per item × place**, updated in place: the model has no room for history by design.

## User flow

1. **GPS picks the mode on open**: Home or Store. Both modes write to the same catalog, synced between the two phones.
2. **In Store mode the detected store can always be changed by hand.** GPS is a hint, not an authority.
3. **Reminders appear only in their place's view**, so a tailor reminder never clutters a grocery trip.
4. **Quick add**: a single field with autocomplete from the catalog. Picking an existing item reactivates it with its prices and stores.

## Architecture

Tamia is a separate app from Ciclope, with the same stack and infrastructure: Bun, SQLite, a PWA, access over Tailscale, the same identity model and the same deploy. Ciclope is the reference for any convention not described here.

1. **Client**: a PWA that must work without network, so it applies checks, prices and reorders locally.
2. **Server**: serves the PWA, stores the data and is the authority when devices disagree.
3. **Identity** is delegated to Tailscale, as in Ciclope: no passwords, users created on first request.
4. **Privacy**: no telemetry and no external calls.

### Sync

Signal is poor in supermarkets, so sync is real time and offline-first.

1. **Online**: changes reach the other device in real time (SSE or WebSocket, see [Open decisions](#open-decisions)).
2. **Offline**: checks and prices are saved in IndexedDB and queued until the network returns.
3. **Conflicts**: last-write-wins per field. A CRDT is overkill for two users.

### GPS

GPS is read only on open: find the nearest place within its radius and open Store mode. There is no background geofencing and no notifications. It is simpler, costs no battery and needs no permission beyond the foreground one.

### Route learning

1. Each check in Store mode records the check's index in the session.
2. The item's weight at that place is updated with an exponential moving average, so recent trips count more than old ones.
3. Manual drag-and-drop reorder overrides the learned weight.

Why learn it: nobody wants to maintain the route by hand, and stores get rearranged.

### Keep import

A one-off step to bring the existing note in. It parses the recurring pattern `Name [brand] price unit (store)`:

1. Crossed-out items become catalog items with per-store prices.
2. Active items become needed, watchlist or reminder.
3. "max X" becomes a threshold.
4. Text that cannot be parsed goes into the item's note.
5. A manual review comes before anything is confirmed.

The real export never enters git (see `CONTRIBUTING.md`).

## MVP scope

| In | Out |
|---|---|
| Keep import with manual review | Price history and charts |
| Four states, undo, recently checked | Notifications and geofencing (maybe later via Home Assistant zones) |
| Unit price per item × store, one tap in Store mode, missing prices highlighted | Integration into Ciclope |
| Home and Store modes, GPS store detection on open | Receipt, flyer or barcode scanning |
| Route order learned from checks, plus manual reorder | Product categories |
| Real-time, offline-first sync between two devices | |

Success after two weeks:

1. Marta no longer opens the Keep note.
2. No wrong purchase caused by the needed/watchlist ambiguity.
3. Any item checked by mistake is recovered in under 5 seconds.
4. Andrea does a shop alone without asking Marta for clarifications.

## Open decisions

Each one is tracked as a `type/decision` issue and must be settled here before the code that depends on it.

1. **Thresholds**: a dedicated field, or "max X" parsed from text.
2. **GPS radius of stores**, given that some stores are close to each other.
3. **Reminders at non-commercial places**: coordinates needed, or name only.
4. **Keep import and LLMs**: whether an LLM may handle ambiguous lines, given the no-external-calls rule (local model, one-off step outside the app, or regex plus manual review only).
5. **Where domain logic lives**: offline-first needs the client to apply checks and reorders without network, unlike Ciclope where the client holds no domain logic. Proposal: a pure shared `domain/` module used by server and client, with the server as authority.
6. **Real-time transport**: SSE or WebSocket (SSE leaning, simpler for two users).
7. **Tailscale serve HTTPS port** (Ciclope uses 8443).

## Stack

Bun, SQLite, PWA, accessed over Tailscale.

## Status

Pre-MVP. The design is settled except for the [open decisions](#open-decisions). No code exists yet.

Operational procedures (running, deploying, backup) will be added with the server and PWA skeleton.
