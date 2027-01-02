# Tamia

A self-hosted, offline-first shared grocery list that never loses an item.

In Greek, *tamíē* is the keeper of the storeroom — Eurycleia's role in the Odyssey.

> [!NOTE]
> The web UI is currently in Italian.

## Why

In a plain checklist app (such as Google Keep), checking an item buries it among hundreds of crossed-out entries. One note ends up doing three jobs at once:

1. **Active list** of what to buy.
2. **Price catalog**: crossed-out items with price and store.
3. **Holder of non-food reminders**, such as "take the skirt to the tailor".

A two-state list causes mistakes: if one person leaves "buy only if cheap" items active (e.g. olive oil below a threshold), someone else shopping alone buys them by mistake. Recovering an item checked by mistake is slow, and items do not follow the store's aisle order.

## Goals

1. **Never lose an item**: checking changes a state, it never deletes. Only "Elimina" in the item sheet does (see "Item sheet").
2. **No ambiguity in the store**: the person shopping knows what to buy, based on where they are.
3. **Prices at hand**: the latest unit price per item and store, entered in front of the price tag.
4. **Real time, offline-first**: one person can add items while another is already in the store, and a weak signal does not block anyone.
5. **Data ownership**: no third-party accounts or cloud services. Everything lives in a SQLite file on your own server.

Tamia is designed around two scenarios:

1. **At home**: write what is needed and how many, add items, reactivate them from the catalog.
2. **In the store**: check off what is taken and, while there, enter missing prices in front of the price tag.

## Self-hosting (Docker + Tailscale)

Tamia runs in Docker and delegates authentication to [Tailscale](https://tailscale.com/) (`tailscale serve`), so there are no passwords or login screens: every user on your tailnet is created automatically from the Tailscale identity headers on first request.

### Prerequisites

- Docker with Compose
- Tailscale installed on the host, with HTTPS enabled on your tailnet
- For [notifications](#notifications), outgoing HTTPS from the host to the browser vendors' push services

`docker-compose.yml` uses `image: ${TAMIA_IMAGE:-ghcr.io/andreacanton/tamia:latest}`. The pre-built image published to GHCR is public and built for `linux/arm64` (e.g. Raspberry Pi or ARM servers). On `amd64` hosts, build the image locally from the included `Dockerfile` (`docker build -t tamia .` and set `TAMIA_IMAGE=tamia` in `.env`).

### Setup

1. Clone the repository to `~/tamia`:
   ```bash
   git clone https://github.com/andreacanton/tamia ~/tamia
   cd ~/tamia
   ```
2. Create `.env` from `.env.example`:
   - Set `PORT=3200` (or another free localhost port).
   - Remove or comment out `DEV_USER` (the container runs with `NODE_ENV=production` and refuses to start if `DEV_USER` is set).
   - Optionally set `TZ`, the time zone of the 9:00 notification (default `Europe/Rome`).
   - Optionally set `DATA_DIR` for the host folder of the SQLite database (default `./data`). It must be writable by uid `1000` (the container's `bun` user).
3. Pull and start:
   ```bash
   docker compose pull && docker compose up -d
   ```
   The container uses host networking and publishes no port; the server listens on `127.0.0.1:3200` only.
4. Expose it over Tailscale on its own HTTPS origin:
   ```bash
   tailscale serve --bg --https=443 http://127.0.0.1:3200
   tailscale serve status
   ```
   If port `443` is already used by another service on the same host, pick another port (for example `--https=8444`) so Tamia's PWA, IndexedDB storage and service worker stay on an isolated origin.

## Local development

Requires [Bun](https://bun.sh/) (1.5.0+).

```bash
cp .env.example .env   # sets DATABASE_PATH, PORT and DEV_USER for local dev
bun install
bun run dev            # starts the API server (watch) and Vite dev server
```

`DEV_USER` simulates the Tailscale identity header when running locally without `tailscale serve`. It is rejected in production (`NODE_ENV=production`).

Useful commands:

```bash
bun test               # unit tests (domain, server, web)
bun run typecheck      # bun check across all workspaces and e2e
bun run build          # build the PWA into web/dist
bun run start          # run the server (serves web/dist if built)
bun run test:e2e       # Playwright end-to-end tests (builds web, temp DB, free port)
```

Type checking uses `bun check`, built into Bun, so `typescript` is not a dependency. *Why:* it reports the same errors as `tsc` with one dependency less. It has no language server: editors keep using their own TypeScript.

## Conceptual model

Every item lives in a permanent catalog and has two axes: a **state** (why it is there) and a **place** (where it makes sense to see it). Checking never deletes an item: it only changes its state.

| State | Meaning | What the person in the store sees |
|---|---|---|
| Needed | To buy | At the top, in route order |
| Watchlist | Buy only below a threshold (e.g. oil, max 9 €/l) | Separate section, with the threshold shown as "max X €" |
| Promemoria (stored as `reminder`) | Not a purchase: something to do or remember | Only at its associated place |
| Catalog | Not needed now, can be reactivated | Hidden; recoverable via search (quick add reactivates it) |

*Why four states:* a two-state list cannot distinguish "buy it" from "buy it only if cheap". The watchlist is the missing state, and it is what prevents wrong purchases.

A memo is the `reminder` state under its name in the app: tasks and reminders are one thing, and only the words changed. *Why:* the value in the log stays, so old events and phones on an older version keep working.

### Memos

1. **Three kinds**: with no date, once (a day, `dueOn`), or repeating (every N days, weeks, months or years, `repeat`). *Why:* this covers both a single thing to remember and a recurring chore, without putting either in a calendar.
2. **A repetition restarts from the day the memo is checked** (the default) **or from the day it was due**, chosen per memo. *Why:* filters are cleaned every three months from the last cleaning, a bill falls due on its own day however late it was paid. From the due day, the next date is the first of the series after both the check and the current date. The series is counted from an anchor day, set by the domain when the date or the repetition changes. *Why the anchor:* every month from 31 January falls on 28 February and then on 31 March, not on the 28th for ever.
3. **Notice**: a memo is to do from `dueOn` minus its notice days, and a memo with no date is always to do. The notice is shorter than the repetition, otherwise the memo would never leave the list.
4. **Leaving memo clears the schedule** (date, repetition, notice), by a check (one that does not repeat) or by archiving; the day it was last done stays. Nothing in the item sheet or in quick add turns an article into a memo or a memo into an article (see "Item sheet"). A schedule found on an item that becomes a memo (left by an older app, or by a change made elsewhere) is dropped. *Why:* an item that comes back as a memo must not bring an old date with it.
5. **Quick add makes a memo in one line** (see "Quick add" in User flow). On a memo of that name, a typed repetition replaces its repetition and date, keeping what it restarts from, and the notice if it is still shorter; with none, nothing changes. A name taken by an article is refused ("C'è già un articolo con questo nome."), and the other way round ("C'è già un memo con questo nome."). A memo added in Store mode gets no place. *Why:* an article and a memo are different things that happen to share a name: the add bar finds each kind only among its own, and never turns one into the other. A place is never guessed.
6. **A memo reminds only in the app and by push** (see [Notifications](#notifications)): there is no calendar integration. *Why:* the aim is to take recurring chores out of people's calendars, and a calendar would need another account and service.

### Pantry

The pantry is what is at home: what expires, to eat in time, and how many are left of the things worth counting. It is **not a state**: an item can be in the pantry and among the needed ones at the same time. All of it is events, so it syncs, merges and is undone like the rest.

1. **Each item says what to follow** (`track`): its expiry dates, the pieces left, both, or nothing. *Why "nothing":* bin bags and bread are bought again and again, and the app must stop asking about them.
2. **The pieces at home are not the quantity.** `quantity` stays the free text of what to buy ("500 g"); the pieces at home are a whole number, up to 9999.
3. **What is at home is a set of lots**: the pieces of an item that expire on one day, or that have no date. Three yogurts with three dates are three lots, three with the same date are one lot of 3. The total and the nearest date are worked out from them. Not counted, each date is one pack; with no dates followed, there is one lot with no date. *Why the day is in the key* (item × day, like item × place × brand for a price): two phones that put different days away offline keep both, while a list of dates in one field would lose one of the two; and a lot has one field, so it cannot be left half written. *Why not one date per item, as first built:* once the first yogurt was eaten, its date stayed on the others.
4. **To consume** is what has expired or expires within the item's notice, 3 days unless changed. It is said of each lot, so one item can be in more than one group. What has a date still to come is later, counted or not; the counted pieces with no date are the stock, with the counted items that have none left. Memos are never in the pantry.
5. **Consuming** takes the chosen pieces away from the chosen lots, several in one batch, so one undo brings all of them back. A lot with none left is gone, and so is its date. Without choosing, what expires first goes first: an item is one row, a tap selects one piece from its earliest date, and "+" goes on to the next dates; "Scegli quali" sets the pieces date by date. *Why:* eating the oldest first is what a person does, and one row per item keeps the list short when there are several dates. Counted items with no dates are the exception: − takes one away at once, + adds one, no selection (see the Home and pantry rules below).
6. **Buying again is offered, never done**: for a counted item whose total is at or under its threshold (`stockMin`, else none left) that is in catalog or watchlist. *Why:* the list stays what a person decided to buy.
7. **What was bought is put away or skipped**: every check of a needed or watchlist item, for 7 days, unless the item is needed again or has nothing to follow. Putting away takes one or more lots, each with an expiry date, a number of pieces or both, adds what it takes to what is followed. *Why 7 days:* after a week nobody remembers what was in the bags; what is still without a date after that is completed from the item sheet, which takes dates at any time. *Why no duration is proposed from last time (as first built, with `shelfDays`):* the date is printed on the pack and is never the same, so a proposal looked right and was wrong. `shelfDays` is still written and no longer read.
8. **Following less forgets**: what is no longer followed is lost, so following it again starts clean: without dates all the pieces become one lot, without the count each date becomes one pack. The threshold, the notice and the days it lasted stay.
9. **Known limitation**: the pieces of a lot are last-write-wins like every field. If two people each take one piece of the same lot while one phone is offline, one of the two is lost. Accepted for a small household: the number can be corrected by hand.

### Thresholds

1. **A dedicated threshold field per item is the single source of truth**, in the same unit as the item (€/kg, €/l, €/piece). It is editable by hand.
2. **"max X" is recognised on quick add and in the Keep import**, and stored into the field.
3. **If "max X" uses a different unit from the item's** (e.g. €/kg on a per-piece item), it does not become a threshold and goes into the item's note.
4. **The threshold is a reference, not an alarm**: a watchlist row shows it as "max X €" next to the price, on Home and in Store mode, and the person decides. Nothing compares it with prices: no highlight, no badge, no reordering, no notification.

*Why a field and not text:* a stored number can be shown and edited reliably, while text parsed at read time is ambiguous and cannot be corrected.

### Checking and undo

1. **Checking a needed item** moves it to catalog, clears its quantity and records the purchase (`boughtAt`). It is done in Store mode: Home has no check for what is to buy (see the Home rules below). Archiving is not a purchase and records none. A memo records none either. *Why:* the [pantry](#pantry) asks about what was bought, and without this a check could not be told from archiving. An item checked this way and then moved by hand to the watchlist is not in the cart any more, and undoing that move does not put it back (as for the known limitation of the [shared cart](#shared-cart)).
2. **Checking a watchlist item** leaves it in watchlist, keeps its quantity and records the purchase as an event. To stop watching it, move it to catalog by hand (which clears its quantity). *Why:* a bought watchlist item is usually bought again when cheap, so it should keep being watched.
3. **Checking a done memo** moves it to catalog and clears its quantity, date and notice. **A repeating memo** instead stays a memo: the check records the day (`doneOn`), moves the date to the next one and keeps the quantity.
4. **A repeating memo comes back on top** of the memos, until someone reorders it. *Why:* it was away, and its old position says nothing about how urgent it is now.
5. **Moving any item to catalog clears its quantity.** The reset is recorded as an event carrying the previous value, so the quantity does not carry over to future trips while remaining recoverable.
6. **Undo** is a new event that restores the previous value of each changed field, timestamped now — so undoing a check or catalog move restores the quantity along with the state (and a memo's date, repetition and age), and undoing adding a new item returns it to catalog and clears its quantity. It syncs like any edit and never rewrites history.
7. **Each person undoes their own last action** with a short-lived "Undo" toast. A check in Store mode shows no toast: the item goes into the cart, and a tap there puts it back (see "Shared cart"). There is no "recently checked" list: an older action is put right from the item sheet or by quick add, which reactivates a catalog item.

### Item sheet

1. **One Save for everything.** State, quantity, name, note, unit, threshold, the schedule of a memo, the [pantry](#pantry) fields, prices, linked places and the preferred place are a draft until "Salva", which writes them as one batch with one toast, "Modificato: <name>", whose "Annulla" undoes all of it. The close button, the backdrop and a drag down discard the draft. A save with no changes writes nothing. The drag closes every sheet of the app and starts only from its handle or header, past 30% of its height (160 px at most) or with a flick. *Why only there:* the content scrolls, and one scroll too many back to the top must not throw away what was typed.
2. **Only what the user changed is written** (`saveItem` in `domain`), compared with the state when the sheet opened, so a change made meanwhile on another phone to another field is kept. The save is validated first and is all or nothing.
3. **Changing the unit clears the prices in the old unit**, after a confirmation; prices entered in the new unit in the same draft are kept.
4. **"Elimina" removes an item for good**, from every section, the cart and the catalog search. It takes two taps: the first turns the button into "Confermi?" for four seconds. *Why:* mistyped or one-off items otherwise stay in the search forever, and archiving does not help there. It writes one `item.deleted` event: the log keeps the history, so "Annulla" in the toast brings the item back with its prices. Changes made to it meanwhile on another phone do not revive it, and adding the same name again starts a new item. A phone still on an older version keeps showing the item until the app updates.
5. **A memo's title and schedule are one card, the first of the memo sheet ("Modifica Promemoria")**: the title input, an optional date, with an × to remove it (and its notice), and a "Si ripete" switch that adds every N, what it restarts from and turns the date into the next one; the day it was last done is read only. There is no kind to pick: a date alone is "once", no date is none, the switch makes it repeat. *Why:* it is what a memo is about, and a three-way choice asked more taps than a date and a switch.
6. **The sheet proposes a date**: today for "Una volta", one repetition from today for "Si ripete", following "Ogni" until a date is written. An existing date is kept when the switch goes on or off, and what was typed in "Ogni" is kept while the sheet is open. *Why:* most memos need no date typed, and a wrong tap costs nothing.
7. **Only notices shorter than the repetition are offered**; one that no longer fits shows and saves the longest that does, and returns if the repetition grows again. *Why:* "Ogni" passes through short values while it is being typed.
8. **The pantry has its own card, "In casa"**, in the article sheet: the pieces at home, always there to count (from 0), and optionally the expiry dates, each with its pieces, then the threshold at which to buy again and the notice (3 days unless changed). There is no choice of what to follow: writing a piece makes the item followed by its count ("count"), "+ Scadenza" adds the dates ("both"), "Senza scadenze" drops them, and "Non seguire più" goes back to following nothing. An item followed by its dates alone (what putting a purchase away leaves when only a date was written) keeps them, with "+ Quantità" to count pieces too. A memo has no such card. An item never set is written nothing until a piece or a date is. *Why no choice:* nearly every item is counted, so the choice was a step in front of the only thing to do; the stored `track` and the pantry screens, putting away and "Da consumare" are unchanged. *Why a card of its own:* it is about what is at home, not what to buy, and the words "in casa" keep it apart from the quantity at the top. An untouched card is not written at all, like an untouched schedule.
9. **The card proposes 1 piece** when a date is added to an item with none counted, keeps what was typed when dates are added or dropped, and saves only what is shown. From the dates to the count the pieces are added up; back again the dates return, unless the number was changed. A date may stay empty, when there is nothing at home now; with 0 pieces counted a date is disabled, with the reason. Only the dates that were changed are written, so one added meanwhile on another phone stays. A half typed date or a number that is not whole refuses the save and scrolls to the card. *Why disabled:* a date dropped without a word would look saved.
10. **Two sheets, one for an article and one for a memo, chosen by the item's state, which the sheet never changes.** The article sheet has two segments, "Da comprare" and "Catalogo" ("Da tenere d'occhio" is the switch under the quantity, which is not shown for the catalog), then cards for the quantity, the prices (unit, "max X €" and a row per place), "In casa" and the note; a catalog item has "Metti in lista" at the end, the same as the other segment. The memo sheet has the schedule, the places where it shows in Store mode, and the note. The name is the title, a field. There are no tabs: errors scroll to the card that holds them. *Why:* an article and a memo are different things (a memo has a date and no price or stock), so each sheet shows only what its kind has; one page of cards, instead of tabs, shows everything at once and leaves nothing hidden behind a tab. Turning an article into a memo, or back, is not offered anywhere (see "Memo" and "Quick add"). The data are not split: a memo is still an item in the log.

### Notifications

1. **One a day, at 9:00 unless changed (see 5), only when there is something dated**: a dated memo to do (from its notice day, late ones too) or something in the pantry to consume (expired or within its notice: what "Da consumare" shows, see [Pantry](#pantry)). Like a late memo, it comes back every day until consumed. Undated memos, pieces left, thresholds and purchases to put away never appear in it nor cause it. *Why:* a nudge worth reading; what has no date would notify every day for ever.
2. **Memos and expiry dates share it**, never a second one. With memos only it is titled "Da ricordare", with expiry dates only "Da consumare", with both "Da ricordare e da consumare" with a line for each. Each names up to three, memos late ones first, then by date, the others earliest date first, an item with several dates once: "Pulire i filtri, Annaffiare le piante, Cambiare gomme e altri 2". *Why one:* two at the same hour would be two things to dismiss, and the morning question is one.
3. **A tap opens what it is about**: the Promemoria screen for memos only, the [pantry](#pantry) screen for expiry dates only, Home for both, also when the app was left in Store mode. The message carries only a word for the screen, never an address, and an unknown or missing one means the memos. *Why:* the server and the app on a phone can be of different versions, and a message must not be able to send the app elsewhere.
4. **Switched on separately on each phone**, with "Notifica giornaliera" at the bottom of the Promemoria screen; it is never synced. Permission is asked only by that tap. **iPhone and iPad** need iOS 16.4 or later and Tamia added to the Home Screen (from Safari: Share, "Add to Home Screen"). If the permission was refused, it is given back in the phone's settings.
5. **The time is chosen on each phone, 9:00 until changed**: once the notification is on, "A che ora" under the switch sets it (to the minute), and it is stored with the device, so two phones of one person can differ. It is a time in the zone of the server, `Europe/Rome` unless `TZ` is set in `.env`, whatever the zone of the phone. A server that was off at that time catches up when it starts, until 21:00 or an hour after a later time. A phone switched on, or given a time already past today, starts the next day, and what is added after the time does not notify that day; a later time still notifies today, unless today's notification already went. An undelivered notification expires after 12 hours. *Why per phone, and only the time:* the switch is already per phone, so the time goes with it; one notification a day stays the rule, and yesterday's list is noise. *Why the server's zone:* the server decides when to send, and a household lives in one zone.
6. **At most one a day**: the day is written down before sending, so a crash or restart cannot send twice; a failed send is retried a few times, then given up for the day. An expired subscription is deleted. *Why:* a missed notification costs less than a repeated one, and the list is in the app anyway.
7. **What leaves the server**: the message goes through the push service of the browser's vendor (Apple, Google, Mozilla or Microsoft). Its content is encrypted for the phone ([RFC 8291](https://datatracker.ietf.org/doc/html/rfc8291)), so the service cannot read it, but it learns that a notification was sent to that phone and when, the server's IP address and its public key ([VAPID](https://datatracker.ietf.org/doc/html/rfc8292), with this repository as contact). The server calls only the hosts of these services, so a subscription cannot make it reach another address. *Why no library:* WebCrypto, built into Bun, does the encryption.

### Places

"Place" is broader than a supermarket: any place tied to a purchase or a memo (a tailor, a pharmacy). An item is tied to places in three ways: a preferred place, a price recorded there, or an explicit "available here" mark, which links it to a place without needing a price.

- A needed item shows at every linked place; an item with no linked place is needed everywhere. The watchlist in Store mode follows the same rule.
- **Places have no kind.** Every place works the same way in Store mode: Needed, then watchlist, then the memos of that place. *Why:* the store/other split only changed the order of the sections, and the watchlist listed every watched item at every store; the link rule above already keeps a pharmacy's list short. Old `place.kind` events stay in the log and still pass validation, like `item.brand`, but the projection ignores them and nothing writes them any more (place editor, `addPlace`, Keep import).
- An item tied to at least one place always has exactly one preferred place, so there is no "no preferred place" case to understand: the first place an item is tied to (a price or "available here") becomes its preferred one, and the preferred place can be moved but not cleared while the item is tied to places.
- Unlinking the preferred place hands it over to the cheapest remaining place, else to the first available one by name, else to none. Once set, the preferred place does not follow later price changes: only a person moves it.
- A place where an item is only linked (not preferred) shows it as an alternative.
- A memo shows only at its preferred place; a repeating one only when it is to do. *Why:* a one-off thing can be done early while there, but a chore done every few months must not be in the way the rest of the time.
- A place can be marked as favorite: favorites keep their chips in the Home header before the others, in alphabetical order within favorites and within the others, with Home ("Casa") still first; no other list changes order.
- **"Elimina" in the place editor removes a place**, with the same two taps and the same "Annulla" toast as an item (see "Item sheet"). It disappears from the chips, the GPS detection and every item, together with its prices, links and route. An item that preferred it moves to the place that unlinking would give it; an item with no other place can then be bought anywhere, and none is deleted. If its Store mode is open, also on another phone, the app goes back to Home. Adding the same name again starts a new place without the old prices. *Why no list of what is lost:* the undo brings everything back.
- There are no product categories: the route and the place already organise the list, and categories would be one more thing to maintain.

## Prices

1. **One price per item × store × brand**, only the latest, with the date it was observed. No history: the goal is the current price, not a chart. The brand is optional: a price without one stands next to those of the brands, and prices from before brands existed are of that kind. *Why:* the thing to buy is "Item A", whatever the brand, so two brands are two prices of one item and not two items on the list.
2. **Normalised unit price**: €/kg or €/l when possible, €/piece otherwise. It exposes shrinkflation, where the pack shrinks and the shelf price stays.
3. **The lowest price of the brands stands for the store**: it is the one on the rows, with its brand on the meta line, and the one stores are compared by. In Store mode the meta line lists every brand with its price ("Marca A 2,40 € · Marca B 3,10 €"), and the quick price starts from the brand shown, so a new price updates it unless another brand is written. In the item sheet each brand is a row under its store, and can be removed alone; the store stays linked. "Aggiungi un prezzo" opens an empty editor, where the brand is needed only if the store already has a price without one, and the quick price has "+ Nuova marca". *Why:* writing over the brand of an open price does not read as adding one.
4. **Suggested store is derived**: the store with the lowest latest unit price, falling back to a store marked available when no price exists. It can be edited by hand, because price is not the only reason to choose a store. A store can be linked to an item without a price (the item is then shown with its price missing), so availability does not depend on knowing the price.
5. **Missing prices are highlighted** in Store mode, so they get filled in while the price tag is in front of you.

## User flow

1. **GPS picks the mode on open**: Home or Store. Both modes write to the same catalog, synced across devices. When the GPS switches by itself, a toast says "Sei al <luogo>: Modalità Negozio attivata dal GPS" with "Annulla", which goes back to Home and does not switch again in that session; the "Casa" chip does the same. A slow answer, or one that arrives after the user already touched something, never moves the screen: the toast then offers it ("Sei al <luogo>?", "Apri"). The detected place keeps an ochre dot on its chip. In Store mode the header is blue and the active chip gold; there is no banner.
2. **In Store mode the detected store can always be changed by hand.** GPS is a hint, not an authority.
3. **In Store mode, memos appear only in their place's view**, so a tailor memo never clutters a grocery trip.
4. **Quick add**: a single field with autocomplete from the catalog. Picking an existing article reactivates it with its prices and stores (a memo of the same name is found only from the Promemoria screen). Quick add also recognises an optional trailing positive integer (`N` or `xN`, case-insensitive `x`, placed before any `max X` suffix, e.g. `Item A 3` or `Item A x2 max 9 €/l`) and stores it as the item's quantity (`"3"`, `"2"`); zero, leading zeroes, decimals or standalone numbers stay part of the name. Providing a quantity sets it for both new and existing items, while omitting it adds one to a count already in "Da comprare", with no toast, and otherwise leaves an existing item's quantity unchanged (`null` for new items). *Why one more:* who writes again what is on the list wants more of it. While typing, two choices create what is written: "Da comprare" and "Promemoria". A trailing "ogni 3 mesi" (or "ogni mese", "ogni due settimane", at most 365) is a memo repetition, counted from the day it is done, with the first date one repetition from today. Enter and "+" take "Da comprare", except when the text ends with a repetition and on the Promemoria screen, which has the same bar. A memo has no quantity and no "max X": "Chiamare interno 3" is a name. Making one offers "Annulla". *Why:* a memo is typed in one line like an item, while "Da comprare" keeps the text as it always did; a repeating memo lands in "In arrivo", so without the toast it would seem to vanish.
5. **Editing quantity**: an item's quantity can be edited directly as free text (for example `"3"` or `"2 packs"`; trimmed, with blank text clearing it to `null`, and a typed `"x2"` saved as `"2"`: `normalizeQuantity` in `domain`), and is cleared automatically whenever the item moves to catalog. If a single edit both changes quantity and moves the item to catalog, the catalog move clears it.
6. **Quantity stays free text, with a stepper for counts in the item sheet and on the rows of Home**: − and + step the quantity by 1 when the text is a count (`"2"`, `"x2"`, or empty for 1; 1 is stored as `null`); on any other text (`"500 g"`) they are disabled in the sheet and a tap edits the text, while the row shows the text as a button that opens the sheet. A row to buy on Home shows only "+" at 1; "−" and the number are there from 2 up, so "−" never takes the item away; the empty space they leave does nothing, so that a tap too many does not open the item. No toast, since the other button undoes it. Its price is on the meta line. Watchlist rows have no stepper, since price and threshold matter there. In Store mode rows show `× 2` from 2 up and free text as is, at the start of the meta line. The rule is `quantityCount` in `domain`. *Why:* a quantity can be a weight or a pack size, which a number field would lose.
7. **Home order**: the three kinds of Home row (needed, watchlist, memos) are each ordered by hand among themselves, by dragging a row by its handle (or the arrow keys on the handle). A `moveHome` intent writes the item's `homeOrder`: one order for the whole household (last write wins), independent from the route of a place (`route.weight`). "Da fare" on the Promemoria screen is the same list of memos and reorders the same way. Never ordered items come after the ordered ones, by name (memos by date, the undated last); an item entering from another state goes there too, while an undone check returns to its place. `reminderOrder`, the old order of the memos, is a legacy field read for memos until `homeOrder` is set. *Why:* the order at home is the household's own (what matters first), not the walk through a store.
8. **No price, no dash**: a row with no price shows nothing in its place. A watchlist row shows its price and its threshold as "max X €", with no badge.
9. **At home the list is written, in the store it is checked**: on Home the needed and watchlist rows have no checkbox, and a swipe either way archives them (state `catalog`), with "Annulla". It is not a purchase, so nothing reaches "Metti via la spesa". *Why:* at home what is asked for is more of something, and a check by mistake took the item away and recorded a purchase never made. **Known limitation:** what is bought without Store mode is not offered to put away.
   **Elsewhere, swipe a row** right to check it and left to archive it, with the tick or the archive box shown in the space it leaves; memos have "Annulla" for both. For memos that do not repeat the two write the same change; they differ on the watchlist (a check keeps the row), for a repeating memo (a check moves it to its next date, archiving drops its schedule) and in Store mode (only a check goes into the cart and teaches the route). Checkbox and item sheet do the same without a gesture. *Why:* it is the quickest action with one hand, and leaves the vertical move to the scroll and the handle to the reorder. The drag handle never starts a swipe.
10. **List animations follow the change, never delay it**: the change is written at once, then the rows slide, a new row glows ochre and a removed one leaves as a copy, ticked if it was checked. More than six rows at once, or `prefers-reduced-motion`, change without animation.
11. **Home has three sections: "Da ricordare" (memos), "Da consumare" and "Da comprare"**, in this order (for the second see point 23). "Da ricordare" lists the memos to do; under them one quiet row counts the others and names the next ("3 in arrivo · Pulire i filtri, gio 31"), and opens the Promemoria screen, as "Tutti" on the title row does. The section is hidden only while there are no memos at all: with none to do it keeps its title, the link and that row. *Why:* what there is to do at home comes before the shopping, but what is not due yet must not fill the screen.
12. **Watchlist rows are in "Da comprare" on Home**, after the needed rows, and are not counted in its number. *Why:* one list to read, where the number still says how much there is to buy. A dashed line, with no text, divides the two groups; dragging a row by its handle across it (or the arrow keys on the handle) moves the item between the states `needed` and `watchlist`, and it stays where it was dropped (`setState` then `moveHome`, one undo). The same gesture is the "Da tenere d'occhio" checkbox of the item sheet, which replaces the "Watchlist" segment. *Why a checkbox, not a segment:* a watched item is still on the side of what is to buy; the line is the only marker, as the labels crowded the drop area.
13. **In Store mode the watchlist stays a separate section**, "Da tenere d'occhio", after "Da comprare" and the cart, followed by the memos ("Promemoria"). *Why:* in front of the shelf, what to buy must not be mixed with what to buy only if cheap. The same dashed line opens the section (its heading is only for screen readers) and rows cross it the same way; a row dropped inside the watchlist changes nothing, since the watchlist has no order there, and one dropped into "Da comprare" takes that place on the route.
14. **Checkboxes are all square**, never round in one section and square in another; the look of the row tells its kind: plain to buy, dashed and quieter for the watchlist, ochre for a memo. *Why:* one shape reads as one gesture, and ochre marks what to remember.
15. **The Promemoria screen (`#/memo`) has two groups**: "Da fare", with the memos with no date inside, and "In arrivo", the others by date. Rows work as on Home (check, swipe, sheet, "Annulla"); only "Da fare" is reordered by hand. *Why:* every memo can be seen and changed before its day, or done early.
16. **A dated memo has a tag on the right**: "Da 2 giorni" when late, "Oggi", "Domani", "Gio 31" within a week, then "18 gen", with the year when it is not the current one. A repeating one has a small mark followed by its repetition, "ogni 3 mesi". A memo with no date shows "aggiunto 3 settimane fa" once it is more than two weeks old. *Why:* lateness and forgotten things must stand out without opening them.
17. **Checking a repeating memo says when it comes back** ("Fatto: Pulire i filtri · torna il 28 mar"). *Why:* it only moves to "In arrivo", so on Home the check would look like a removal.
18. **The day changes while the app is open**: Home, Store mode, the Promemoria screen, the pantry screen and "Metti via la spesa" look at the date again at midnight and when the app comes back to the foreground. *Why:* a phone keeps the app open for days, and yesterday's list would hide what is due today.
19. **The pantry screen (`#/dispensa`) has three groups**: "Da consumare", "Scorte" (counted pieces with no date) and "Più avanti" (what has a date still to come, counted or not); an empty group is hidden. The header has "Aggiungi": a name field with its matches and "Nuovo", then the same sheet as "Metti via" opens, for how many and when they expire, with "Aggiungi" as its button (a new item goes to the catalog, not to the list; one already there, matched as in quick add, stays where it is, and the name of a memo is refused). "Consuma N" is green, the colour of the pantry. **An item has one row for each date**, so what is ticked is what was eaten, not the nearest by guess; its controls say the date too. A row shows the number left of a counted item ("Ne resta 1", "Finito"), or its share when there are several ("1 di 3"), and, when it has a date, a tag worded like a memo's: red when expired, navy today, green later. The rows are green, white for what is only counted. *Why:* the colour tells a pantry row from a thing to buy, and what expires from what is only a number.
20. **Nothing with a date is consumed with one tap**: the checkbox only selects, one row or several (one row for each item, whatever its dates), the rest of the row opens the item sheet, and these rows have no swipe and no drag. "Consuma N", in a bar at the bottom shown only with a selection, confirms; N counts the pieces. A selected row with more than one piece has − and +, from 1 to what there is over all its dates, taken from the earliest on and said date by date ("2 × gio 31, 1 × mar 5"), with "Scegli quali" for the other cases. A counted item with no dates is the exception, since there is no date to choose: its row has − and + for the pieces at home, − being a consume at once with the usual toast, "Ricompra" included, and "Annulla", and + one piece more. *Why the exception:* with a date a wrong tap eats what was about to expire, without one it only changes a number that one tap puts right. "Annulla" brings everything back, with nothing selected. *Why:* a tap by mistake here would silently falsify what is at home.
21. **The selection follows the data**: after a change, also from another phone, what is gone or finished leaves it and the chosen pieces go down to what is left. *Why:* "Consuma N" must say what it will do.
22. **"Ricompra" is on the row and on the toast**: a row whose item is offered again (see [Pantry](#pantry)) has the button, only the first row when there are several, and after consuming, the toast has it too, for the consumed items now offered, adding them all at once with one "Annulla". A row already among the needed says "In lista" instead. *Why in the toast:* the moment something runs low is when it is taken, and the row may have just moved away from the thumb.
23. **The pantry on Home has three states.** While something has expired or expires within its notice, "Da consumare" shows only that, with the same rows, selection and "Consuma N" as the pantry screen. When nothing does, "In dispensa" shows everything at home, dated or not. With nothing followed at all, it is a single button, "Aggiungi a dispensa", to the pantry screen. The link "Dispensa" is on the title row in the first two. An item can be there and in "Da comprare" at once: each row acts on its own, and only the one to buy can be swiped. *Why:* Home is what to do today, so the urgent comes alone; but a section that vanishes when nothing is urgent hides the pantry and the way into it.
24. **While something is selected on Home, "Consuma N" takes the place of the add bar**, which comes back with what was typed in it. *Why:* two bars would take too much of a phone, and nobody adds and consumes at once.
25. **A counted item to buy shows what is left at home** ("Ne resta 1", "Finito") with the rest of its meta, on Home, also on the watchlist; not in Store mode. It is not the quantity to buy, which is the stepper on the right. *Why:* it helps decide how many to get while the list is read at home, while in front of the shelf only what to take matters.
26. **"Metti via la spesa" (`#/metti-via`) is reached from a banner on Home**, above the sections, with the number of purchases still to put away (see [Pantry](#pantry)); it goes when there are none. Not in Store mode. *Why:* it is done at home, after the shopping, and the shop list stays about buying. Each purchase is a row, and a tap opens its sheet, where the date printed on the pack is written; nothing is written until the button at the bottom, "Metti N in dispensa", puts every ready row away at once, with one toast and one "Annulla". A row with nothing written stays, also after the others go, for the 7 days; "Salta" and "Non seguire" act at once. *Why:* the boards have it so, and with the date written the usual case is one sheet and one tap on the button; the sheet's "Avanti" goes to the next row still to do without going back to the list.
27. **The date is written, not chosen**: the field has a grey "00/00" behind it that the digits fill one by one, so four digits are always enough ("0301" is 3 January); a "/" follows each pair by itself, and a "/" typed after one digit pads it ("3/1" still works). The nearest such day to come is taken, and the grey behind the field turns into it as soon as it can be read ("05/" shows "01/2027" after it), so that the month and the year worked out are seen where they will be written; the year can be written over it, two or four digits, when it is not the right one. Nothing is shown under the field but what is wrong. The "/" is added only while typing forward, so backspace can go back over it. *Why always two digits:* one rule to learn, and the zeros show what is still to write. Something that is not a date says so, once day and month are both written, and leaves the row not ready. An item never chosen is asked for a date; "Conta i pezzi" adds the number, and the date becomes optional: without one only the pieces are followed, with one both are. The same sheet, "quanti e quando scadono", is used at the shop, in "Metti via" and for the dates of an item: the usual case is one number and one date, and "Hanno date diverse?" splits one piece off to a line of its own, each line then being its pieces and its date, with "+ Altra data" taking one more piece from the line that has most and a cross giving the pieces of a line back to the first; the total is the sum, shown above. *Why one sheet, and a line a date:* the pieces and the date they have are one thing, and two stacked fields for each date filled the screen with three dates. Skip, "Non seguire" and "Conta i pezzi" are rare, and wait in the menu of the sheet (⋯) so that the one big button is the only one in view. A counted item with no dates has its pieces on the row, ready at once. For a single row the toast says the nearest date at home and the total. *Why no durations ("1 settimana"):* see the pantry rule 7: the date is on the pack, and a button of days gave a date that looked right and was not. The photo-and-OCR reading of the date was left out for now.
28. **The dates written at the shop are waiting at home**: in Store mode a row in the cart has an optional "Scadenza" button, a sheet with the same field for each date and the pieces that have it ("2 with this one, 1 with that one"), the same one-line-a-date sheet as "Metti via"; the check stays one tap and nothing asks for it. The pieces start from the count the list had ("× 3"), kept at the check in `boughtPieces` since the check clears the quantity; "Metti via" starts from it too. They are kept on the item (`boughtExpiry`, a list of date and pieces, one per day, at most 12) and "Metti via" takes them as the dates of the row, to check and confirm, with the pieces; an item never chosen whose pieces were written is counted too, or they would be lost. Putting away, skipping or checking again clears them. *Why on the item and not in lots:* the item is not at home yet, and undoing the check must not leave a lot behind. The field is last-write-wins as a whole, so two phones writing it together keep the last list. A single date written by the earlier version of this field is read as one piece.
29. **"Salta" leaves a purchase out this time only; "Non seguire" never asks again.** The second is only on items with nothing chosen yet: for the others it is in the item sheet. *Why:* "not now" and "never" must not be confused, and stopping what is already followed also forgets its date and number.

## Non-goals

- Price history and charts
- Product categories
- Receipt, flyer or barcode scanning
- Background geofencing

## Data model

**The event log is the only stored household state.** SQLite holds `user` and `event`, plus two tables of device data for [Notifications](#notifications): `push_device` (one row per subscribed phone, with its user, its notification time and the last day it was dealt with) and `push_key` (the server's VAPID key pair, made on first use). *Why not in the log:* subscriptions belong to one phone and are never shared, undone or merged. *Why the key in the database:* a file or `.env` would be one more thing to set up and to lose, and keys and subscriptions, useless apart, are backed up together. Each event sets one field of one entity. The domain module derives the six entities from the log, the same way on the server and on the phones:

| Entity | Fields | Key |
|---|---|---|
| `item` | Name, unit, state, threshold, preferred place, note, quantity (optional free text), last bought, Home order (manual position on Home, shared by all its kinds of row), reminder order (legacy, read for memos until the Home order is set), check place (where the last Store mode check happened), and for memos: date (`dueOn`), repetition, notice days, last done (`doneOn`), memo since (the time it became a memo; for older events, that of its state), and for the [pantry](#pantry): what to follow (`track`), notice days of the expiry dates, threshold in pieces (`stockMin`), days it lasted (`shelfDays`), last put away or skipped (`putAwayAt`), dates written at the shop while in the cart (`boughtExpiry`), the count the list had when it was checked (`boughtPieces`) | Item id |
| `lot` | Pieces at home that expire on a day, or with no date | Item × day |
| `place` | Name, position (optional), radius and favorite flag | Place id |
| `price` | The latest unit price of an item at a place, with observation day and optional brand | Item × place, × brand when there is one |
| `availability` | Whether an item is available at a place, independent of any price (a boolean, true or false) | Item × place |
| `route` | Learned position of an item in a place's route | Item × place |

*Why no tables per entity:* per-field last-write-wins needs the clock of every field, so separate entity tables would duplicate the log and could disagree with it. For a small household the log stays small (tens of thousands of events after years) and replaying it takes milliseconds. Ids are generated on the phone (UUID), so an item created offline needs no round trip.

The code (`domain/src/model.ts`) is the source of truth for fields and values. The choices that matter:

1. **Last-write-wins per field, not per item.** A check and a threshold change made at the same time do not overwrite each other. Changes are ordered by the time they were made on the phone, with ties broken by `client_id`. *Why:* an offline check at 10:00 synced at 10:30 must lose to an edit made at 10:15. Phone clocks are network-synced, so skew is negligible for a small household.
2. **The event log drives everything else.** Every event carries the previous value of its field as the author saw it, so undo is a new event restoring it. Sync exchanges events.
3. **One price per item × place × brand**: a new price replaces the old one; the model has no room for history by design. The normalised brand (no case, accents or extra spaces) is part of the key and the name as written is in the value. *Why in the key:* two phones that add the same brand offline write one price, and an older app ignores the keys it does not know instead of mixing up brands. **Update the server before the phones**: an older server refuses the longest brand names.
4. **The brand belongs to a price, not to the item.** An item has no brand field, which was rarely filled in; other details (size, packaging) go in the note. Search looks at the brands and the note after the name. Old `item.brand` events stay in the log and still pass validation, so a phone running an older version can sync, but the projection ignores them.
5. **No special offers.** A price is just the latest one seen: a flag for offers was one more thing to fill in and never changed a decision. Old price events with `offer` stay valid and the projection ignores the flag. New price events do not have it, and a server older than this change rejects them, so **update the server before the phones**.
6. **Amounts are integer euro cents per unit** (per kg, per l or per piece), thresholds included, so comparisons never suffer from rounding.
7. **Quantity is optional free text (`null` when unset).** When set, it is a non-empty string (1 to 500 characters; blank edits clear it to `null`), scoped to the current trip and independent of unit prices and thresholds. Concurrent quantity edits resolve by the same per-field last-write-wins rule.

## Architecture

Stack: Bun, Hono, SQLite (`bun:sqlite`), Preact + Vite PWA, accessed over Tailscale.

1. **Client**: a PWA that works without network, applying checks, prices and reorders locally.
2. **Server**: serves the PWA, stores the data and is the authority when devices disagree. It reapplies the same events.
3. **Identity**: delegated to Tailscale — no passwords, users created on first request, server bound to `127.0.0.1` only, cross-site writes refused.
4. **Privacy**: no telemetry and no external calls, with two exceptions. The daily notification, only for phones that switched it on, goes through the browser vendor's push service with an encrypted payload (see [Notifications](#notifications)). And while the map in the place editor is open (it opens closed, with "Mostra mappa"), it loads OpenStreetMap tiles from `tile.openstreetmap.org`, only for the visible area. The tile requests reveal the approximate area being looked at and the browser's IP address; nothing else leaves the device, and no coordinates are sent anywhere else.

### Domain module

Offline-first means the client applies checks and reorders without network. The repository has a pure `domain/` module (no I/O) at the root, next to `server/` and `web/`, imported by both. *Why:* one implementation means client and server cannot disagree about what an event does.

1. **It contains**: event validation, projecting the log into entities, turning user intents into events (add, edit, check, undo, save the item sheet, set a price, move in route, move on Home, consume, put away, skip, stop following), unit price normalisation and suggested store, route ordering (EMA), nearest place, and parsing of trailing quantity and "max X" on quick add.
2. **Its interface is small**: `project(events)` builds the state from any set of events, in any order, with the same result; `plan(state, intent, context)` returns the events for a user action; views (`homeView`, `memoView`, `storeView`, `cartView`, `pantryView`, `putAwayView`, `search`) answer what a screen shows. The domain never reads a clock: the author's local day is given to `plan` and to the views that depend on it. The rules stay behind these functions, so server, client and import cannot each reinvent them.
3. **The server is the authority**: it validates every event, assigns its author from the Tailscale identity and its position in the log, and reapplies the same events.
4. **The Keep parser stays in the server**, because it is only used by the import. It reuses the domain's "max X" parsing and emits events through `plan`, like a phone.
5. **The service worker stays self-contained** and does not import `domain/`.

### Client store

The PWA talks to one module, the store (`web/src/store/`): it holds the local log, applies the user's intents through the domain at once, and syncs in the background. Screens only read views and dispatch intents. Persistence and transport sit behind the store's interface with two implementations each: in memory and plain HTTP for tests, IndexedDB and Server-Sent Events for offline and real time.

### Sync

Signal is poor in supermarkets, so sync is real time and offline-first.

1. **Writes** are plain HTTP: the phone posts batches of events; the server ignores ids it already has, so retries are safe.
2. **Reads**: the phone asks for the events after the last log position it holds, and keeps a **Server-Sent Events** stream open to receive new ones in real time. *Why SSE and not WebSocket:* traffic toward the phone is enough, writes already use HTTP, and SSE needs no upgrade handling through `tailscale serve` and reconnects by itself from the last event id.
3. **Offline**: the log and the queue of unsent events are saved in IndexedDB and sent when the network returns. Storage is append-only (events by id, pending ids, last position) and never deletes what a tab does not know, so several tabs can share it; one tab's events reach the others through the server.
4. **Conflicts**: last-write-wins per field, ordered by the client timestamp, ties broken by `client_id` (see [Data model](#data-model)). A CRDT is overkill for a small household.

### Sync status

The header has no sync button or label: to ask for a sync, pull the list down (Home and Store mode) until "Rilascia per aggiornare" and let go. The pull erases the logo and the sync draws it again, at least once, so a quick refresh is seen too. It syncs the data and looks for a new version of the app, offered with the usual "Aggiorna" banner; it never reloads the page. *Why:* changes already arrive by themselves, and a reload would only add a wait and lose what is being typed. A crossed-out cloud ("Offline") shows while offline or after a sync error; while syncing, the logo itself ("Sincronizzazione in corso") is erased and drawn again; when synced it stays still. The logo starts moving only after about 400 ms, so a quick sync does not flicker, and always finishes the cycle, so it is never cut halfway. Under `prefers-reduced-motion` it only fades. Home shows three placeholder rows, instead of the "all done" message, until the saved items are read or, on a phone with none, the first sync ends. The header carries `data-sync` (`synced`, `syncing` or `offline`), which the end-to-end tests wait on before a reload. The app syncs on reconnect, when it becomes visible again and on a timer.

### GPS

GPS is read only on open: find the nearest place within its radius and open Store mode. The first sync brings the places in several parts: a match is used at once, while "no place here" is decided only when the sync has ended, or a place in a later part would never be detected. There is no background geofencing. It is simpler, costs no battery and needs no location permission beyond the foreground one.

1. **Each place has a radius, 100 m by default**, set per place with a four-step slider: 50, 100, 150 or 200 m. 100 m covers a supermarket and its car park, given indoor GPS errors of a few tens of metres. *Why steps:* nobody can tell 120 m from 130 m on a phone, and four steps cover a kiosk to a large store. Validation still accepts 10–5000 m, so older values stay valid; when the app loads, a place left off the steps is moved to the nearest one (halfway goes to the smaller one) with a normal edit, once the saved log and the first sync are in; nothing is written when every radius is on a step.
2. **When several places match, the nearest centre wins.** Stores close to each other get a smaller radius; the detected store can always be changed by hand.
3. **Coordinates are optional for every place.** A place without them (a tailor, a pharmacy that is only visited occasionally) is never detected, only chosen by hand; it still shows its memos when chosen. The position is part of the editor's draft and is saved only with "Salva". It is set by moving the map (the point under the crosshair) or with "Usa la mia posizione", and cleared with "Rimuovi posizione"; there are no latitude and longitude fields. The map is closed when the editor opens and requests no tiles; "Mostra mappa" opens it (centred on the phone's position when the place has none) and "Nascondi mappa" closes it, and opening or closing it never changes the position. The phone's position is asked only by "Mostra mappa" on a place without a position and by "Usa la mia posizione", never when the editor opens. No geocoding or address search service is used.
4. **If GPS is denied or unavailable**, the PWA opens in Home mode.

### Route learning

1. Each check in Store mode records its index in the visit: the size of the place's cart (see "Shared cart") before the check. Checks by every person at the place count, and putting an item back takes its check out.
2. The item's weight at that place is updated with an exponential moving average, so recent trips count more than old ones.
3. Manual reorder in Store mode is a drag of the row by its handle (or the arrow keys on the handle) and is one `move` intent that takes the target position in the list: it overrides the learned weight by setting it strictly between its new neighbours, and gives weights to a few neighbours too only when they are tied or unweighted.
4. Every Store mode check teaches the route, also of a watchlist item or a memo: if the item is needed later, it is already in its place on the route.

*Why learn it:* nobody wants to maintain the route by hand, and stores get rearranged.

### Shared cart

1. **A Store mode check records its place**: `checkAt` writes the item's `checkPlace` together with the state (the purchase, for a watchlist item) and the route weight, in one batch, for needed items, watchlist items and memos alike (for a repeating memo, with the day it was done). A check made on Home writes no place.
2. **"In cart" at a place** ("Nel carrello", under "Da comprare") lists the items whose winning check is a Store mode check at that place, still checked, made during the current visit. A watchlist item is still watched after a check, and a repeating memo is still a memo, but Store mode at that place shows them only in the cart until the visit ends. A visit is the run of Store mode checks made there, put back ones included, with no gap over two hours; it ends two hours after its last check. Putting back a check in the middle of a visit therefore does not split it.
3. **Everyone at the place sees the same cart**, because it is a view of the shared log (`cartView`), not a counter on one phone.
4. **Tap to put back** undoes that check: state, quantity, last bought, a memo's date, last done and position, route weight and `checkPlace` return to their previous values, so the item is back in its own section (needed, watchlist or memos) and no longer teaches the route.
5. **Clocks**: visits are measured on the checks' device times against this phone's clock, so a device whose clock runs more than two hours ahead can hide the other phones' checks until the clocks agree again.
6. **Known limitation**: undoing ("Annulla") an accidental re-add of an item that was in the cart checks it again, but by the undo, not by a Store mode check, so it does not come back into the cart; it just shows in its section again.

*Why derive it from the log:* two people shopping together each check items on their own phone; a per-phone counter gave each of them a partial cart and a different route index. The check batch already carries everything needed, so no new table and no migration are required, and old events stay valid.

### Google Keep import

A one-off two-step CLI script to migrate an existing Google Keep note export (JSON from Google Takeout). It parses the recurring pattern `Name [brand] price unit (store)` with a regex parser (no LLM or external calls), and unparsed lines can be fixed in a manual review step:

1. **First pass** reads the export, prints counts only and writes a review file into `data/` (gitignored), to correct by hand.
2. **Second pass** with `--apply` imports the reviewed file. It refuses a DB that already has items unless `--replace` is given.

What the parser does:

1. Crossed-out items become catalog items with per-store prices.
2. Active items become needed, watchlist or memo (`reminder`).
3. "max X" becomes a threshold, following the [threshold rules](#thresholds).
4. Text that cannot be parsed goes into the item's note, after the `[brand]` if the line has one.

Steps, from the repo root, with the export placed in `data/`:

1. `bun run import data/<export>.json` writes `data/keep-review.json` and prints counts (lines, parsed, partial, unparsed, stores, prices).
2. Edit the review file by hand. Every entry keeps the original `text`; `status` is informational. Fix or remove entries with an empty `name` (unparsed lines, whose text is in `note`), set `state` to `reminder` for non-grocery lines, assign a `store` to prices that have none (prices without store are skipped), and adjust `observedOn` if needed (default: the note's last edit day).
3. With `DATABASE_PATH` set: `bun run import --apply data/keep-review.json --author <tailscale-login>`. Open clients pick the new events up on their next sync. Items and prices are created through the same domain rules as the app, as `keep-import` events, in one transaction. On a DB that already has items it refuses, unless `--replace` is given: existing items move to catalog and nothing is deleted.

Catalog items are created directly with their final state, with a single state event. With `--replace`, existing items that move to catalog are real state changes.

#### With Docker

The container image already includes the import code. Both passes can run inside the container, using the `DATA_DIR` volume (`~/tamia/data` on the host, `/data` in the container):

1. Copy the export to `~/tamia/data/keep.json`.
2. `docker compose exec tamia bun server/src/import/index.ts /data/keep.json --out /data/keep-review.json`
3. Edit `~/tamia/data/keep-review.json` on the host, as in step 2 above.
4. `docker compose exec tamia bun server/src/import/index.ts --apply /data/keep-review.json --author <tailscale-login>`

The running server notices the new events within about 5 seconds and wakes the open clients. Delete the export and review files from `data/` when done.

## Updating & rollback

The CI pipeline (`.github/workflows/ci.yml`) tests every commit and, on push to `main`, builds and pushes `ghcr.io/andreacanton/tamia:latest` and `ghcr.io/andreacanton/tamia:sha-<short>`.

It then updates the host: the `deploy` job starts a systemd user service that runs `scripts/update.sh`. The script fast-forwards the clone to `origin/main`, runs `docker compose pull` and, only when the image ID or the commit differs from those recorded in `$DATA_DIR/.update-applied`, runs `docker compose up -d`, waits for the container to be healthy and records both. The container restarts only if the image or `docker-compose.yml` changed. It then removes the images it replaced, which stay on the host untagged; other projects' images and tagged ones are not touched, and any version can still be pulled from GHCR. A failed run leaves the record unchanged, so the next run retries.

The clone is updated too because `docker-compose.yml` and the script itself run from it, not from the image. It must stay clean: if a local edit or commit makes `git pull --ff-only` fail, the run stops and the image is not updated either. A run that finds another branch (or a detached HEAD) checked out switches back to `main`, so pin an image to roll back (see below) instead of checking out an old commit. The systemd units are copies: when `scripts/systemd/` changes, repeat the `cp` and `daemon-reload` below.

Install the service once (assumes the repo is at `~/tamia`):

```bash
cp ~/tamia/.env.update.example ~/tamia/.env.update   # optional: DATA_DIR, HEALTH_TRIES
mkdir -p ~/.config/systemd/user
cp ~/tamia/scripts/systemd/tamia-update.service ~/.config/systemd/user/
systemctl --user daemon-reload
loginctl enable-linger "$USER"   # keeps the user's systemd running without a login session
```

Then connect the pipeline to it: see [Deploy from the pipeline](#deploy-from-the-pipeline).

Logs: `journalctl --user -u tamia-update`.

Rollback: pin `TAMIA_IMAGE=ghcr.io/andreacanton/tamia:sha-<short>` in `.env` and run `docker compose pull && docker compose up -d`. When ready to track `latest` again, remove the `TAMIA_IMAGE` override from `.env` and run `docker compose pull && docker compose up -d`.

An image older than a database migration refuses to start on a newer database ("database is at version 3, newer than the 2 known migrations"). To go back to an image from before the notifications (migration `003`), pin it and pull as above, then set the version back before starting it:

```bash
docker compose stop tamia
docker compose run --rm tamia bun -e 'const { Database } = require("bun:sqlite"); new Database("/data/tamia.db").run("PRAGMA user_version = 2")'
docker compose up -d
```

The push tables stay, unused by the old image, so no phone has to switch the notification on again after the next update. Use this only for `003`, which adds tables and changes nothing else; for any other migration, restore a backup of the database instead.

Rolling back to an image older than a new event field (for example `item.checkPlace`, from the shared cart) makes the server reject the queued batches that carry it, and the phones drop them as invalid. Release server and PWA together (they ship in one image) and never release only part of a set of changes to the event fields.

### Deploy from the pipeline

The `deploy` job starts the update as soon as `publish` ends: it joins the tailnet as a temporary `tag:ci` node, connects over SSH and runs `scripts/trigger-update.sh`, which starts `tamia-update.service` and waits, so a failed update shows as a failed job. Nothing else updates the host: if the job fails, or the host was off, run it again with `gh run rerun <run id> --failed`, or let the next push to `main` do it.

*Why no timer:* a timer that checked every 10 minutes was there before. With the pipeline it only added a second way to deploy, whose failures stayed in the host's logs; now each deploy is one job, with its outcome on GitHub.

*Why not something else:* a self-hosted runner on a public repository could run code from a stranger's pull request at home, and a public webhook would expose the host to the Internet. *How access is limited:* Tailscale trusts only this repository's `production` environment, which only `main` can use, through GitHub's OIDC token, so no Tailscale secret is stored; `tag:ci` reaches only the host's SSH port; and the SSH key can run only that script.

Set it up once, with the service above already installed; until then the job fails, and the image is published anyway:

1. **Tailnet policy** (admin console, Access controls). Define the tag and give it the SSH port of the host only:
   ```jsonc
   "tagOwners": { "tag:ci": ["autogroup:admin"] },
   "grants": [
     { "src": ["autogroup:member"], "dst": ["*"], "ip": ["*"] },
     { "src": ["tag:ci"], "dst": ["<host Tailscale IP>"], "ip": ["tcp:22"] }
   ]
   ```
   The default rule has `"src": ["*"]`, which includes `tag:ci`: replace it as above, or the pipeline can reach every device. `autogroup:member` does not include tagged devices: if you have any that start connections, add a rule for them.
2. **Tailscale identity** (admin console, Settings, Trust credentials, Credential, OpenID Connect). Issuer `https://token.actions.githubusercontent.com`, write scope `auth_keys` with tag `tag:ci`, and as subject the output of:
   ```bash
   echo "$(gh api repos/{owner}/{repo}/actions/oidc/customization/sub --jq .sub_claim_prefix):environment:production"
   ```
   Keep the client ID and the audience it shows for step 5.
3. **SSH key**, on your computer:
   ```bash
   ssh-keygen -t ed25519 -N '' -C tamia-ci -f ./tamia-ci
   ```
   On the host, add one line to `~/.ssh/authorized_keys`, with the content of `tamia-ci.pub` at the end:
   ```
   restrict,from="100.64.0.0/10,fd7a:115c:a1e0::/48",command="$HOME/tamia/scripts/trigger-update.sh" ssh-ed25519 AAAA... tamia-ci
   ```
   This needs the regular SSH server: if Tailscale SSH is on for the host (`tailscale up --ssh`), it answers on port 22 instead and ignores this file.
4. **Try it** from your computer, over Tailscale. It must print `update done` and close, without opening a shell:
   ```bash
   ssh -i ./tamia-ci -o IdentitiesOnly=yes <user>@<host Tailscale IP>
   ```
5. **GitHub**, from a clone of the repository:
   ```bash
   gh api -X PUT repos/{owner}/{repo}/environments/production --input - <<< '{"deployment_branch_policy":{"protected_branches":false,"custom_branch_policies":true}}'
   gh api -X POST repos/{owner}/{repo}/environments/production/deployment-branch-policies -f name=main
   gh variable set TS_CLIENT_ID --env production --body '<client ID>'
   gh variable set TS_AUDIENCE --env production --body '<audience>'
   gh secret set DEPLOY_HOST --env production --body '<host Tailscale IP>'
   gh secret set DEPLOY_USER --env production --body '<user on the host>'
   gh secret set DEPLOY_SSH_KEY --env production < ./tamia-ci
   ssh-keyscan -t ed25519 <host Tailscale IP> | gh secret set DEPLOY_KNOWN_HOSTS --env production
   rm ./tamia-ci ./tamia-ci.pub
   ```

To revoke the pipeline's access, delete the line in `authorized_keys` and the Tailscale credential.

### Staging

A second deployment, on the same host as production or another one, to try a branch on a real phone before merging it. It holds one commit at a time, the last one deployed from any branch, and invented data only (`scripts/staging-seed.ts`). It installs as "Tamia Staging", with a large alpha over the icon, so on a phone it is not mistaken for the real one: `scripts/staging-manifest.webmanifest` and `scripts/staging-icon.svg` are mounted over the app's files. A phone that already has it installed can keep the old name and icon until it is installed again.

`.github/workflows/staging.yml` deploys each commit pushed to a pull request, and the current one when a draft becomes ready, if the pull request:

- comes from a branch of this repository, not from a fork;
- is not a work in progress: neither a draft nor titled `WIP…`;
- is linked to an issue: it closes one, or says `Part of #n`.

It does not wait for the tests. The run's summary says why a commit was not deployed. After linking an issue to a pull request, push again or run the workflow again. To deploy any pushed branch by hand, whatever its pull request:

```bash
scripts/staging.sh [branch]           # default: the current branch
scripts/staging.sh --reset [branch]   # same, from an empty database
```

The database is kept between deploys, so a phone stays in step with it. It starts again from the invented data with `--reset`, or by itself when it has more migrations than the commit, since the server refuses a newer database. After that, clear the site's data on each phone too: it still holds the old log and its position in it, and would skip the new events.

*How branches are kept away from production:* their code runs on the host before anyone reviews it, so only the image comes from the branch.

- The workflow starts from the `ci` run (`workflow_run`), so its file and its rules come from `main`, and only `main` can use the `staging` environment that holds the credentials. `pull_request` would let a branch rewrite the rules, and GitHub blocks `pull_request_target` by default in public repositories.
- The host takes `docker-compose.staging.yml`, the scripts and the seed from `main`, and refuses commits that are on no branch of this repository.
- The containers have their own network instead of the host's, where any process can reach production on localhost and send it any identity. The server still binds loopback only, so `scripts/staging-proxy.ts` forwards the published port to it.
- The SSH key can only start a staging deploy, and is not the production one.

A branch can still reach the Internet (push notifications need it) and the local network, like any other container: give write access to the repository only to people and agents you trust with that.

*Why the image is built on the host:* it needs no registry tag. *Why behind Tailscale like production:* the identity check is the same, so `DEV_USER` stays refused. As in production, a tagged device has no user, and its API calls get a 401.

Set it up once. Until steps 4 to 6 are done the `deploy` job fails, and only the manual script works:

1. On the host, clone the repository in its own folder. It needs no `.env`, and stays on `main`:
   ```bash
   git clone https://github.com/andreacanton/tamia ~/tamia-staging
   ```
2. Give it its own HTTPS origin, as a [Tailscale Service](https://tailscale.com/kb/1552/tailscale-services). In the admin console, under Services, define `tamia-staging` with the endpoint `tcp:443`. Then, under Access controls, let your devices reach it and approve the host, which must have a tag (here `tag:server`):
   ```jsonc
   "grants": [
     { "src": ["autogroup:member"], "dst": ["svc:tamia-staging"], "ip": ["tcp:443"] }
   ],
   "autoApprovers": {
     "services": { "svc:tamia-staging": ["tag:server"] }
   }
   ```
   Without the grant the name does not resolve on your devices. Without `autoApprovers` you have to approve the host by hand in the service's page, again each time the service is cleared and announced anew. Then announce it, on the host:
   ```bash
   tailscale serve --service=svc:tamia-staging --https=443 http://127.0.0.1:3201
   ```
3. On your computer, set `STAGING_HOST` in `.env` to the host's SSH destination, and try `scripts/staging.sh main`.
4. For the automatic deploy, set up `tag:ci` as in [Deploy from the pipeline](#deploy-from-the-pipeline), step 1, and create a second Tailscale credential as in step 2, with `:environment:staging` at the end of the subject.
5. Create a second SSH key as in step 3 (`-C tamia-ci-staging -f ./tamia-ci-staging`), with this line on the host:
   ```
   restrict,from="100.64.0.0/10,fd7a:115c:a1e0::/48",command="$HOME/tamia-staging/scripts/staging-deploy.sh" ssh-ed25519 AAAA... tamia-ci-staging
   ```
6. On GitHub, repeat step 5 with `staging` in place of `production` and the new key and credential. The environment still allows `main` only, because the workflow runs from there.

## License

[MIT](LICENSE)
