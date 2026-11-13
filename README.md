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

### Thresholds

1. **A dedicated threshold field per item is the single source of truth**, in the same unit as the item (€/kg, €/l, €/piece). It is editable by hand.
2. **"max X" is recognised on quick add and in the Keep import**, and stored into the field.
3. **If "max X" uses a different unit from the item's** (e.g. €/kg on a per-piece item), it does not become a threshold and goes into the item's note.
4. **In Store mode a watchlist item is highlighted** when the latest unit price at *that* store is at or below the threshold. If that store has no price yet, the item shows as "missing price" like any other.

Why a field and not text: a stored number can be compared and edited, while text parsed at read time is ambiguous and cannot be corrected.

### Checking and undo

1. **Checking a needed item** moves it to catalog.
2. **Checking a watchlist item** leaves it in watchlist and records the purchase as an event. To stop watching it, move it to catalog by hand. Why: a bought watchlist item is usually bought again when cheap, so it should keep being watched.
3. **Checking a done reminder** moves it to catalog.
4. **Undo** is a new event that restores the previous value of the field, timestamped now. It syncs like any edit and never rewrites history.
5. **Each person undoes their own last action** with a short-lived "Undo" toast. Older actions are recovered from "recently checked".

Still four states: these rules only decide where a check leads.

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

1. **Last-write-wins per field, not per item.** A check and a threshold change made at the same time do not overwrite each other. Changes are ordered by the time they were made on the phone, with ties broken by `client_id`. Why: an offline check at 10:00 synced at 10:30 must lose to an edit made at 10:15. Phone clocks are network-synced, so skew is negligible for two people.
2. **The event log drives everything else.** Undo is a new event restoring the previous value of the field. "Recently checked" is a query on state events, newest first. Sync exchanges events.
3. **One price row per item × place**, updated in place: the model has no room for history by design.

## User flow

1. **GPS picks the mode on open**: Home or Store. Both modes write to the same catalog, synced between the two phones.
2. **In Store mode the detected store can always be changed by hand.** GPS is a hint, not an authority.
3. **Reminders appear only in their place's view**, so a tailor reminder never clutters a grocery trip.
4. **Quick add**: a single field with autocomplete from the catalog. Picking an existing item reactivates it with its prices and stores.

## Architecture

Tamia is a separate app from Ciclope, with the same stack and infrastructure: Bun, SQLite, a PWA, access over Tailscale, the same identity model and the same deploy. Ciclope is the reference for any convention not described here.

1. **Client**: a PWA that must work without network, so it applies checks, prices and reorders locally.
2. **Server**: serves the PWA, stores the data and is the authority when devices disagree. It reapplies the same events.
3. **Identity** is delegated to Tailscale, as in Ciclope: no passwords, users created on first request.
4. **Privacy**: no telemetry and no external calls.

### Domain module

Offline-first means the client applies checks and reorders without network, unlike Ciclope where the client holds no domain logic. So the repository has a pure `domain/` module (no I/O) at the root, next to `server/` and `web/`, imported by both. Why: one implementation means client and server cannot disagree about what an event does.

1. **It contains**: state transitions, applying events to an item, unit price normalisation and suggested store, route ordering (EMA), threshold evaluation.
2. **The server is the authority** and reapplies the same events.
3. **The Keep parser stays in the server**, because it is only used by the import.
4. **The service worker stays self-contained** and does not import it.

### Deployment

1. **`tailscale serve --https=8444`**, with the server listening on `127.0.0.1:3200`.
2. **A separate origin** from Home Assistant (443) and Ciclope (8443, proxying to `127.0.0.1:3100`), so Tamia's PWA, storage and service worker stay isolated. 8444 and 3200 are free on the Pi.

### Sync

Signal is poor in supermarkets, so sync is real time and offline-first.

1. **Online**: changes reach the other device in real time (SSE or WebSocket, see [Open decisions](#open-decisions)).
2. **Offline**: checks and prices are saved in IndexedDB and queued until the network returns.
3. **Conflicts**: last-write-wins per field, ordered by the client timestamp, ties broken by `client_id` (see [Data model](#data-model)). A CRDT is overkill for two users.

### GPS

GPS is read only on open: find the nearest place within its radius and open Store mode. There is no background geofencing and no notifications. It is simpler, costs no battery and needs no permission beyond the foreground one.

### Route learning

1. Each check in Store mode records the check's index in the session.
2. The item's weight at that place is updated with an exponential moving average, so recent trips count more than old ones.
3. Manual drag-and-drop reorder overrides the learned weight.

Why learn it: nobody wants to maintain the route by hand, and stores get rearranged.

### Keep import

A one-off step to bring the existing note in. It parses the recurring pattern `Name [brand] price unit (store)` with a regex parser, with no LLM: the no-external-calls rule holds, and unparsed lines can be fixed in review. It is a two-step CLI script, like Ciclope's `bun run import`:

1. **First pass** reads the export, prints counts only and writes a review file into `data/` (gitignored), to correct by hand.
2. **Second pass** with `--apply` imports the reviewed file. It refuses a DB that already has items unless `--replace` is given.

What the parser does:

1. Crossed-out items become catalog items with per-store prices.
2. Active items become needed, watchlist or reminder.
3. "max X" becomes a threshold, following the [threshold rules](#thresholds).
4. Text that cannot be parsed goes into the item's note.

The script never prints note contents. The real export never enters git (see `CONTRIBUTING.md`). A one-off step outside the app is considered only if too many lines stay unparsed on the real export.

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

1. **GPS radius of stores**, given that some stores are close to each other.
2. **Reminders at non-commercial places**: coordinates needed, or name only.
3. **Real-time transport**: SSE or WebSocket (SSE leaning, simpler for two users).

## Stack

Bun, SQLite, PWA, accessed over Tailscale.

## Status

Pre-MVP. The design is settled except for the [open decisions](#open-decisions). No code exists yet.

Operational procedures (running, deploying, backup) will be added with the server and PWA skeleton.
