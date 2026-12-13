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

1. **Checking a needed item** moves it to catalog and clears its quantity.
2. **Checking a watchlist item** leaves it in watchlist, keeps its quantity and records the purchase as an event. To stop watching it, move it to catalog by hand (which clears its quantity). Why: a bought watchlist item is usually bought again when cheap, so it should keep being watched.
3. **Checking a done reminder** moves it to catalog and clears its quantity.
4. **Moving any item to catalog clears its quantity.** The reset is recorded as an event carrying the previous value, so the quantity does not carry over to future trips while remaining recoverable.
5. **Undo** is a new event that restores the previous value of each changed field, timestamped now—so undoing a check or catalog move restores the quantity along with the state, and undoing adding a new item returns it to catalog and clears its quantity. It syncs like any edit and never rewrites history.
6. **Each person undoes their own last action** with a short-lived "Undo" toast. Older actions are recovered from "recently checked".

Still four states: these rules only decide where a check leads.

"Place" is broader than a supermarket: any place tied to a purchase or a reminder (a tailor, a pharmacy). An item is tied to places in three ways: a preferred place, a price recorded there, or an explicit "available here" mark, which links it to a place without needing a price. A needed item shows at every linked place; an item with no linked place is needed everywhere. A place where it is only linked, not preferred, shows it as an alternative, and the suggested place falls back to an available place when there is no preferred one or price. A reminder still shows only at its preferred place. A place can be marked as favorite: favorites keep their chips in the Home header before the others, in alphabetical order within favorites and within the others, with "Casa" still first; no other list changes order. There are no product categories: the route and the place already organise the list, and categories would be one more thing to maintain.

## Prices

1. **One price per item × store pair**, only the latest, with the date it was observed. No history: the goal is the current price, not a chart.
2. **Normalised unit price**: €/kg or €/l when possible, €/piece otherwise. It exposes shrinkflation, where the pack shrinks and the shelf price stays.
3. **Suggested store is derived**: the store with the lowest latest unit price, falling back to a store marked available when no price exists. It can be edited by hand, because price is not the only reason to choose a store. A store can be linked to an item without a price (the item is then shown with its price missing), so availability does not depend on knowing the price.
4. **Missing prices are highlighted** in Store mode, so they get filled in while the price tag is in front of you.

## Data model

**The event log is the only stored state.** SQLite holds two tables, `user` and `event`. Each event sets one field of one entity. The domain module derives the five entities from the log, the same way on the server and on the phones:

| Entity | Fields | Key |
|---|---|---|
| `item` | Name, brand, unit, state, threshold, preferred place, note, quantity (optional free text), last bought (watchlist), reminder order (manual position among reminders) | Item id |
| `place` | Name, kind (store or other), position (optional), radius and favorite flag | Place id |
| `price` | The latest unit price of an item at a place, with observation day and offer flag | Item × place |
| `availability` | Whether an item is available at a place, independent of any price (a boolean, true or false) | Item × place |
| `route` | Learned position of an item in a place's route | Item × place |

Why no tables per entity: per-field last-write-wins needs the clock of every field, so tables would duplicate the log and could disagree with it. With two people the log stays small (tens of thousands of events after years) and replaying it takes milliseconds. Ids are generated on the phone (UUID), so an item created offline needs no round trip.

The code (`domain/src/model.ts`) is the source of truth for fields and values. The choices that matter:

1. **Last-write-wins per field, not per item.** A check and a threshold change made at the same time do not overwrite each other. Changes are ordered by the time they were made on the phone, with ties broken by `client_id`. Why: an offline check at 10:00 synced at 10:30 must lose to an edit made at 10:15. Phone clocks are network-synced, so skew is negligible for two people.
2. **The event log drives everything else.** Every event carries the previous value of its field as the author saw it, so undo is a new event restoring it. "Recently checked" is a query on state and purchase events, newest first. Sync exchanges events.
3. **One price per item × place**: a new price replaces the old one, the model has no room for history by design.
4. **Amounts are integer euro cents per unit** (per kg, per l or per piece), thresholds included, so comparisons never suffer from rounding.
5. **Quantity is optional free text (`null` when unset).** When set, it is a non-empty string (1 to 500 characters; blank edits clear it to `null`), scoped to the current trip and independent of unit prices and thresholds. Concurrent quantity edits resolve by the same per-field last-write-wins rule.

## User flow

1. **GPS picks the mode on open**: Home or Store. Both modes write to the same catalog, synced between the two phones.
2. **In Store mode the detected store can always be changed by hand.** GPS is a hint, not an authority.
3. **Reminders appear only in their place's view**, so a tailor reminder never clutters a grocery trip. On Home the reminders are ordered by hand, by dragging a row by its handle: a `moveReminder` intent sets the item's reminder order, and a new reminder goes to the bottom.
4. **Quick add**: a single field with autocomplete from the catalog. Picking an existing item reactivates it with its prices and stores. Quick add also recognises an optional trailing positive integer (`N` or `xN`, case-insensitive `x`, placed before any `max X` suffix, e.g. `Item A 3` or `Item A x2 max 9 €/l`) and stores it as the item's quantity (`"3"`, `"2"`); zero, leading zeroes, decimals or standalone numbers stay part of the name. Providing a quantity sets it for both new and existing items, while omitting it leaves an existing item's quantity unchanged (`null` for new items).
5. **Editing quantity**: an item's quantity can be edited directly as free text (for example `"3"`, `"x2"` or `"2 packs"`; trimmed, with blank text clearing it to `null`), and is cleared automatically whenever the item moves to catalog. If a single edit both changes quantity and moves the item to catalog, the catalog move clears it.

## Architecture

Tamia is a separate app from Ciclope, with the same stack and infrastructure: Bun, SQLite, a PWA, access over Tailscale, the same identity model and the same deploy. Ciclope is the reference for any convention not described here.

1. **Client**: a PWA that must work without network, so it applies checks, prices and reorders locally.
2. **Server**: serves the PWA, stores the data and is the authority when devices disagree. It reapplies the same events.
3. **Identity** is delegated to Tailscale, as in Ciclope: no passwords, users created on first request.
4. **Privacy**: no telemetry and no external calls, with one exception: while the place map picker is open, the browser loads OpenStreetMap tiles from `tile.openstreetmap.org`, only for the visible area. The tile requests reveal the approximate area being looked at and the browser's IP address; nothing else leaves the device, and no coordinates are sent anywhere else.

### Domain module

Offline-first means the client applies checks and reorders without network, unlike Ciclope where the client holds no domain logic. So the repository has a pure `domain/` module (no I/O) at the root, next to `server/` and `web/`, imported by both. Why: one implementation means client and server cannot disagree about what an event does.

1. **It contains**: event validation, projecting the log into entities, turning user intents into events (add, edit, check, undo, set a price, move in route, move a reminder), unit price normalisation and suggested store, route ordering (EMA), threshold evaluation, nearest place, and parsing of trailing quantity and "max X" on quick add.
2. **Its interface is small**: `project(events)` builds the state from any set of events, in any order, with the same result; `plan(state, intent, context)` returns the events for a user action; views (`homeView`, `storeView`, `recentlyChecked`, `search`) answer what a screen shows. The rules stay behind these functions, so server, client and import cannot each reinvent them.
3. **The server is the authority**: it validates every event, assigns its author from the Tailscale identity and its position in the log, and reapplies the same events.
4. **The Keep parser stays in the server**, because it is only used by the import. It reuses the domain's "max X" parsing and emits events through `plan`, like a phone.
5. **The service worker stays self-contained** and does not import it.

### Client store

The PWA talks to one module, the store: it holds the local log, applies the user's intents through the domain at once, and syncs in the background. Screens only read views and dispatch intents. Persistence and transport sit behind the store's interface with two implementations each: in memory and plain HTTP for tests and the first milestone, IndexedDB and Server-Sent Events for offline and real time. Why: offline-first then changes the store, not the screens.

### Deployment

1. **`tailscale serve --https=8444`**, with the server listening on `127.0.0.1:3200`.
2. **A separate origin** from Home Assistant (443) and Ciclope (8443, proxying to `127.0.0.1:3100`), so Tamia's PWA, storage and service worker stay isolated. 8444 and 3200 are free on the Pi.

### Sync

Signal is poor in supermarkets, so sync is real time and offline-first.

1. **Writes** are plain HTTP: the phone posts batches of events; the server ignores ids it already has, so retries are safe.
2. **Reads**: the phone asks for the events after the last log position it holds, and keeps a **Server-Sent Events** stream open to receive new ones in real time. Why SSE and not WebSocket: traffic toward the phone is enough, writes already use HTTP, and SSE needs no upgrade handling through `tailscale serve` and reconnects by itself from the last event id.
3. **Offline**: the log and the queue of unsent events are saved in IndexedDB and sent when the network returns. Storage is append-only (events by id, pending ids, last position) and never deletes what a tab does not know, so several tabs can share it; one tab's events reach the others through the server.
4. **Conflicts**: last-write-wins per field, ordered by the client timestamp, ties broken by `client_id` (see [Data model](#data-model)). A CRDT is overkill for two users.

### GPS

GPS is read only on open: find the nearest place within its radius and open Store mode. There is no background geofencing and no notifications. It is simpler, costs no battery and needs no permission beyond the foreground one.

1. **Each place has a radius, 100 m by default**, editable per place. 100 m covers a supermarket and its car park, given indoor GPS errors of a few tens of metres.
2. **When several places match, the nearest centre wins.** Stores close to each other get a smaller radius; the detected store can always be changed by hand.
3. **Coordinates are optional for every place.** A place without them (a tailor, a pharmacy that is only visited occasionally) is never detected, only chosen by hand; it still shows its reminders when chosen. Coordinates can be taken from the phone's position while standing there, typed by hand, or picked on a map (OpenStreetMap tiles, loaded only while the picker is open); no geocoding or address search service is used.
4. **If GPS is denied or unavailable**, the PWA opens in Home mode.

### Route learning

1. Each check in Store mode records the check's index in the session.
2. The item's weight at that place is updated with an exponential moving average, so recent trips count more than old ones.
3. Manual reorder in Store mode is a drag of the row by its handle (or the arrow keys on the handle) and is one `move` intent that takes the target position in the list: it overrides the learned weight by setting it strictly between its new neighbours, and gives weights to a few neighbours too only when they are tied or unweighted.
4. Only checks of "Da comprare" items teach the route; watchlist and reminder checks do not.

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

Steps, from the repo root, with the export placed in `data/`:

1. `bun run import data/<export>.json` writes `data/keep-review.json` and prints counts (lines, parsed, partial, unparsed, stores, prices).
2. Edit the review file by hand. Every entry keeps the original `text`; `status` is informational. Fix or remove entries with an empty `name` (unparsed lines, whose text is in `note`), set `state` to `reminder` for non-grocery lines, assign a `store` to prices that have none (prices without store are skipped), and adjust `observedOn` if needed (default: the note's last edit day).
3. With `DATABASE_PATH` set: `bun run import --apply data/keep-review.json --author <tailscale-login>`. Open clients pick the new events up on their next sync. Items and prices are created through the same domain rules as the app, as `keep-import` events, in one transaction. On a DB that already has items it refuses, unless `--replace` is given: existing items move to catalog and nothing is deleted.

Catalog items are created directly with their final state, so they do not show in "recently checked". With `--replace`, existing items that move to catalog are real state changes and do show there.

#### On the Pi (Docker only)

The Pi runs Tamia only in Docker, and the image already contains the import code (the Dockerfile copies `server/`). Both passes run inside the container, with the files in the `DATA_DIR` volume (`~/tamia/data` on the host, `/data` in the container; the container user is uid 1000, the same one that must already own the folder for the DB):

1. Copy the export to `~/tamia/data/keep.json`.
2. `docker compose exec tamia bun server/src/import/index.ts /data/keep.json --out /data/keep-review.json`
3. Edit `~/tamia/data/keep-review.json` on the host, as in step 2 above.
4. `docker compose exec tamia bun server/src/import/index.ts --apply /data/keep-review.json --author <tailscale-login>`

The running server notices the new events within about 5 seconds and wakes the open clients. Delete the export and review files from `data/` when done.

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

Each one is tracked as a `type/decision` issue and must be settled here before the code that depends on it. None is open: the GPS radius, coordinates of reminder places and the real-time transport are settled in [GPS](#gps) and [Sync](#sync).

## Stack

Bun, SQLite, PWA, accessed over Tailscale.

## Status

Pre-MVP. The design is settled. The server and PWA skeleton exists (Bun + Hono + SQLite, Vite + Preact, the pure `domain/` module), with the CI pipeline and the automatic deploy on the Pi; the features themselves are not built yet. Work is tracked as GitHub issues.

## Running on the Pi

Tamia runs in Docker on the same Raspberry Pi as Ciclope. `docker-compose.yml` uses `image: ${TAMIA_IMAGE:-ghcr.io/andreacanton/tamia:latest}`: the image is built in GitHub Actions and published to GHCR as a public image, so no credentials and no on-device Docker build are needed on the Pi. First-time steps:

1. Clone the repository (`https://github.com/andreacanton/tamia`) to `~/tamia`.
2. Create `.env` from `.env.example`: set `PORT=3200`, and do **not** set `DEV_USER` (the container refuses to start with it). Optionally set `DATA_DIR` for the host folder of the database (default `./data`); it must be writable by uid 1000, the container's `bun` user.
3. Pull and start: `docker compose pull && docker compose up -d`. The container uses host networking and publishes no port; the server listens on `127.0.0.1:3200` only.
4. Expose it on its own origin: `tailscale serve --bg --https=8444 http://127.0.0.1:3200`, then check with `tailscale serve status`.

## Updating

The CI pipeline (`.github/workflows/ci.yml`) tests every commit and, on push to `main`, builds and pushes `ghcr.io/andreacanton/tamia:latest` and `ghcr.io/andreacanton/tamia:sha-<short>`. On the Pi, a systemd user timer runs `scripts/update.sh` every 10 minutes: it runs `docker compose pull` and, only when the image ID differs from the one recorded in `$DATA_DIR/.update-applied`, recreates the container, waits for it to be healthy and records the healthy image ID. A failed run leaves the record unchanged, so the next run retries.

Install the timer once:

```
cp ~/tamia/.env.update.example ~/tamia/.env.update   # optional: DATA_DIR, HEALTH_TRIES
mkdir -p ~/.config/systemd/user
cp ~/tamia/scripts/systemd/tamia-update.{service,timer} ~/.config/systemd/user/
systemctl --user daemon-reload
systemctl --user enable --now tamia-update.timer
loginctl enable-linger "$USER"   # keeps user timers running without a login session
```

Logs: `journalctl --user -u tamia-update`. Next run: `systemctl --user list-timers tamia-update.timer`.

Rollback: pin `TAMIA_IMAGE=ghcr.io/andreacanton/tamia:sha-<short>` in `.env` and run `docker compose pull && docker compose up -d`. When ready to track `latest` again, remove the `TAMIA_IMAGE` override from `.env` and run `docker compose pull && docker compose up -d` (or wait for the next timer run).
