# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Status

Pre-MVP: no code yet. The plan is in the MVP brief linked from the README; work is tracked as Forgejo issues grouped in milestones. Once code exists it is the source of truth for structure, schema and API. The README holds design decisions and their reasons, and operational procedures; update it when a decision changes, but do not mirror code details there.

Workflow rules (branches, issues, pull requests, pipeline) are in `CONTRIBUTING.md`: one branch per Forgejo issue (small, self-contained changes may skip the issue but still get their own branch and PR), never commit to `main` directly.

Tamia is a self-hosted shared grocery list for two people (Marta and Andrea). Checking an item never deletes it: it only changes its state. It is a sibling of Ciclope (`andrea/ciclope`), with the same stack and infrastructure; when in doubt about a convention, look at how Ciclope does it.

## Commands

None yet: they arrive with the server and PWA skeleton and follow Ciclope's (`bun install`, `bun test`, `bun run typecheck`, `bun run dev`, `bun run build`).

## Architecture (planned)

- **Monorepo**: `server/` (Bun + Hono + `bun:sqlite`, numbered `.sql` migrations with a `PRAGMA user_version` runner), `web/` (Vite PWA, Preact, TypeScript) and `domain/`. One language, minimal dependencies.
- **`domain/`**: a pure module (no I/O) shared by server and web. The server is the authority and reapplies the same events. The service worker stays self-contained and does not import it. The Keep parser stays in the server.
- **Dependency policy**: the only direct dependencies are `hono`, `preact`, `vite`, `typescript` and `@types/bun`. Do not add others without asking. No ORM, no Workbox or `vite-plugin-pwa` (hand-written service worker and manifest), no UI or chart libraries.
- **Catalog, not list**: every item lives in a permanent catalog with a state (`needed`, `watchlist`, `reminder`, `catalog`) and an optional place. Nothing the user checks is ever deleted.
- **Event log**: every field change is an `event` row. Undo, "recently checked" and per-field last-write-wins sync are all built on it. Conflicts are per-field last-write-wins by the client timestamp, ties broken by `client_id`.
- **Prices**: one row per item × place, latest unit price only (€/kg, €/l or €/piece), no history.
- **Identity is delegated to Tailscale**, exactly as in Ciclope: no passwords or login screens, users auto-created from the identity headers, server bound to `127.0.0.1` only, `DEV_USER` in development only, cross-site writes refused.
- **Privacy constraints**: no telemetry or external calls. The DB is a SQLite file under `data/`.
- **Real data stays out of git**: the Keep note export lives in `data/` (gitignored). Issues, commits and tests use invented items and store names, never the real note's content. Scripts reading the export print counts only.
- **Deployment target**: the same Raspberry Pi as Ciclope, behind `tailscale serve --https=8444` (the server listens on `127.0.0.1:3200`), so the PWA origin stays separate from Ciclope's 8443.

Open design choices (GPS radius, coordinates of reminder places, real-time transport) are `type/decision` issues: do not decide them in code before the issue is closed and the README updated.
