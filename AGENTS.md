# AGENTS.md

This file provides guidance to coding agents working with code in this repository.

## Status

Released: v0.1.0 is live. New work is tracked as GitHub issues. The code is the source of truth for structure, schema and API. The README holds design decisions and their reasons, and operational procedures; update it when a decision changes, but do not mirror code details there.

Workflow rules (branches, issues, pull requests, pipeline) are in `CONTRIBUTING.md`: one branch per GitHub issue, or per pull request of an epic issue (small, self-contained changes may skip the issue but still get their own branch and PR), never commit to `main` directly.

Tamia is a self-hosted shared grocery list for a small household. Checking an item never deletes it: it only changes its state.

## Commands

```
bun install            # install workspace dependencies
bun test               # unit tests (server, domain, web)
bun run typecheck      # bun check for domain, server, web and e2e
bun run dev            # server (watch) and Vite dev server; needs DATABASE_PATH in .env
bun run build          # build the PWA into web/dist
bun run start          # run the server (serves web/dist if built)
bun run db:migrate     # apply pending migrations to DATABASE_PATH
bun run import <export.json>   # Keep import, first pass: writes data/keep-review.json, prints counts only
bun run import --apply data/keep-review.json --author <login> [--replace]   # second pass, needs DATABASE_PATH
bun run test:e2e       # Playwright end-to-end test (builds web, temp DB, free port)
scripts/update.sh      # unattended update: git pull, pull latest GHCR image and recreate container if something changed
scripts/trigger-update.sh   # on the host: run the update service now and wait (forced command of the CI deploy key)
scripts/staging.sh [--reset] [branch]   # put a pushed branch on staging by hand (needs STAGING_HOST); ready pull requests linked to an issue go there by themselves
docker compose pull && docker compose up -d   # pull the GHCR image and run it (host network)
```

The server needs `DATABASE_PATH` (required); `PORT` defaults to 3200 and `DEV_USER` simulates the Tailscale identity in development only.

## Architecture

- **Monorepo**: `server/` (Bun + Hono + `bun:sqlite`, numbered `.sql` migrations with a `PRAGMA user_version` runner), `web/` (Vite PWA, Preact, TypeScript) and `domain/`. One language, minimal dependencies.
- **`domain/`**: a pure module (no I/O) shared by server and web. The server is the authority and reapplies the same events. The service worker stays self-contained and does not import it. The Keep parser stays in the server.
- **Dependency policy**: the only direct dependencies are `hono`, `@hono/bun`, `preact`, `vite` and `@types/bun`, plus `@playwright/test` as the only dev dependency, for e2e tests. Do not add others without asking. No ORM, no Workbox or `vite-plugin-pwa` (hand-written service worker and manifest), no UI or chart libraries.
- **Catalog, not list**: every item lives in a permanent catalog with a state (`needed`, `watchlist`, `reminder`, `catalog`) and an optional place. Nothing the user checks is ever deleted; only the explicit "Elimina" in the item sheet removes an item from the views (an `item.deleted` event). Places are deleted the same way (`place.deleted`).
- **Event log is the only stored household state** (the push tables hold device data, outside it): every field change is an `event` row; items, places, prices and routes are derived by `domain` (`project`), never stored in their own tables. Event shapes and validation are in `domain/src/model.ts`. Undo, "recently checked" and sync are built on the log. Conflicts are per-field last-write-wins by the client timestamp, ties broken by `client_id`. Amounts are integer euro cents per unit.
- **Client store**: screens read views and dispatch intents to one store module (`web/src/store/`); persistence and transport are swappable behind it (memory/HTTP, IndexedDB/SSE).
- **Prices**: one row per item × place × brand (brand optional), latest unit price only (€/kg, €/l or €/piece), no history.
- **Identity is delegated to Tailscale**: no passwords or login screens, users auto-created from the identity headers, server bound to `127.0.0.1` only, `DEV_USER` in development only, cross-site writes refused.
- **Privacy constraints**: no telemetry or external calls, except map tiles in the place editor and the encrypted Web Push notification (server to the browser vendor's push service; README, "Notifications"). Tests never contact either. The DB is a SQLite file under `data/`.
- **Real data stays out of git**: the Keep note export lives in `data/` (gitignored). Issues, commits and tests use invented items and store names, never the real note's content. Scripts reading the export print counts only.
- **Deployment**: Docker with host networking, server listening on `127.0.0.1:3200`, exposed on its own HTTPS origin via `tailscale serve`.

Design choices are made in the pull request that implements them: record the choice and its reason in the README in the same pull request. Ask the person only when the choice changes their goal.
