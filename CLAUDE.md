# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Status

Pre-MVP: the server and PWA skeleton exists, the features do not yet. The plan is in the MVP brief linked from the README; work is tracked as Forgejo issues grouped in milestones. The code is the source of truth for structure, schema and API. The README holds design decisions and their reasons, and operational procedures; update it when a decision changes, but do not mirror code details there.

Workflow rules (branches, issues, pull requests, pipeline) are in `CONTRIBUTING.md`: one branch per Forgejo issue (small, self-contained changes may skip the issue but still get their own branch and PR), never commit to `main` directly.

Tamia is a self-hosted shared grocery list for two people (Marta and Andrea). Checking an item never deletes it: it only changes its state. It is a sibling of Ciclope (`andrea/ciclope`), with the same stack and infrastructure; when in doubt about a convention, look at how Ciclope does it.

## Commands

```
bun install            # install workspace dependencies
bun test               # unit tests (server, domain, web)
bun run typecheck      # tsc for domain, server, web and e2e
bun run dev            # server (watch) and Vite dev server; needs DATABASE_PATH in .env
bun run build          # build the PWA into web/dist
bun run start          # run the server (serves web/dist if built)
bun run db:migrate     # apply pending migrations to DATABASE_PATH
bun run import <export.json>   # Keep import, first pass: writes data/keep-review.json, prints counts only
bun run import --apply data/keep-review.json --author <login> [--replace]   # second pass, needs DATABASE_PATH
bun run test:e2e       # Playwright end-to-end test (builds web, temp DB, free port)
scripts/update.sh      # on the Pi: fast-forward to origin/main, rebuild and restart if changed
docker compose up -d --build   # build the image from the clone and run it (host network)
```

The server needs `DATABASE_PATH` (required); `PORT` defaults to 3200 and `DEV_USER` simulates the Tailscale identity in development only.

## Architecture

- **Monorepo**: `server/` (Bun + Hono + `bun:sqlite`, numbered `.sql` migrations with a `PRAGMA user_version` runner), `web/` (Vite PWA, Preact, TypeScript) and `domain/`. One language, minimal dependencies.
- **`domain/`**: a pure module (no I/O) shared by server and web. The server is the authority and reapplies the same events. The service worker stays self-contained and does not import it. The Keep parser stays in the server.
- **Dependency policy**: the only direct dependencies are `hono`, `preact`, `vite`, `typescript` and `@types/bun`, plus `@playwright/test` as the only dev dependency, for e2e tests. Do not add others without asking. No ORM, no Workbox or `vite-plugin-pwa` (hand-written service worker and manifest), no UI or chart libraries.
- **Catalog, not list**: every item lives in a permanent catalog with a state (`needed`, `watchlist`, `reminder`, `catalog`) and an optional place. Nothing the user checks is ever deleted.
- **Event log is the only stored state**: every field change is an `event` row; items, places, prices and routes are derived by `domain` (`project`), never stored in their own tables. Event shapes and validation are in `domain/src/model.ts`. Undo, "recently checked" and sync are built on the log. Conflicts are per-field last-write-wins by the client timestamp, ties broken by `client_id`. Amounts are integer euro cents per unit.
- **Client store**: screens read views and dispatch intents to one store module (`web/src/store/`); persistence and transport are swappable behind it (memory/HTTP, IndexedDB/SSE).
- **Prices**: one row per item × place, latest unit price only (€/kg, €/l or €/piece), no history.
- **Identity is delegated to Tailscale**, exactly as in Ciclope: no passwords or login screens, users auto-created from the identity headers, server bound to `127.0.0.1` only, `DEV_USER` in development only, cross-site writes refused.
- **Privacy constraints**: no telemetry or external calls. The DB is a SQLite file under `data/`.
- **Real data stays out of git**: the Keep note export lives in `data/` (gitignored). Issues, commits and tests use invented items and store names, never the real note's content. Scripts reading the export print counts only.
- **Deployment target**: the same Raspberry Pi as Ciclope, behind `tailscale serve --https=8444` (the server listens on `127.0.0.1:3200`), so the PWA origin stays separate from Ciclope's 8443.

New open design choices are `type/decision` issues: do not decide them in code before the issue is closed and the README updated.
