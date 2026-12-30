# Workflow

Rules for every change to Tamia, made by people or agents.

The repository is public on GitHub (`https://github.com/andreacanton/tamia`).

## Personal data

Issues, pull requests, commits and tests never contain the real Keep note: no real items, prices or notes. To describe a case, use invented items and generic store names (`Store A`, `Store B`). The Keep export stays in `data/`, outside git.

## Branches

- `main` is the main branch.
- Every feature or fix is developed on its own branch, created from `main` (parts of an epic: from the epic branch, see [Epics](#epics)).
- Branch names are short, descriptive, in English and in kebab-case.
- Never use folders or type prefixes (`feature/`, `fix/`, `chore/`…).

| Yes | No |
|---|---|
| `keep-import` | `feature/keep-import` |
| `fix-recently-checked-order` | `fix/recently-checked-order` |

## Issues

- Work to do is a GitHub issue, in English. An issue becomes a branch and a pull request, which closes it with `Closes #n`.
- Work too large for one pull request can be one epic issue with several pull requests, listed as a checklist in the issue (see [Epics](#epics)).
- Small, self-contained changes (documentation, rules, tweaks with no design choice) can go in a pull request without an issue, still on their own branch.
- Issues without a milestone are the backlog; a milestone groups the issues of one step of work.
- Every issue has one `area/…` label and one `type/…` label; `blocked` marks an external wait.
- Design choices are made by doing the work: the pull request that implements one records it in the README (the source of truth for design), with the reason. There are no separate decision issues.
- Dependencies between issues are noted as `Blocked by #n` in the issue body.
- Templates are in `.github/ISSUE_TEMPLATE/`.

### Labels

| Label | Meaning |
|---|---|
| `area/domain` | Item states, prices, route ordering, event log rules |
| `area/server` | API, DB, migrations, identity |
| `area/web` | PWA, service worker, Home and Store modes |
| `area/sync` | Real-time sync, offline queue, conflicts |
| `area/import` | Keep note import |
| `area/infra` | CI, Docker, deploy, backup |
| `type/feature` | New behavior |
| `type/bug` | Wrong behavior |
| `type/docs` | Documentation |
| `type/refactor` | Restructuring with no behavior change |
| `blocked` | Waiting on something external (a check on a device, an answer from a user) |

## Epics

An epic has one branch and one main pull request; its parts are merged into that branch, not into `main`.

- The epic branch is created from `main`, with a short name for the whole work (e.g. `redesign`).
- The main pull request goes from the epic branch to `main`. It is opened as a draft at the start (an empty commit is enough to open it), says `Closes #n`, and stays a draft until every item of the checklist is in.
- Each part has its own branch from the epic branch and a pull request whose base is the epic branch. It says `Part of #n`, and ticks its checklist item when merged.
- To bring in changes from `main`, merge `main` into the epic branch through a pull request: the branch is shared, so do not rebase it.
- `main` receives the whole epic as one squashed commit, so nothing half-done is published.

## Pull requests

- Every branch enters `main` through a pull request, directly or through its epic branch.
- A draft pull request (`gh pr create --draft`) marks work not ready yet; mark it ready (`gh pr ready`) when it is ready for review. Drafts do not go to staging.
- Before opening it: `bun run typecheck` and `bun test` pass. If the Keep import parser changes, rerun it on the real export and write in the description only whether the parsed and unparsed counts got better, worse or stayed the same, without numbers.
- A change to the design updates the README in the same pull request.
- New dependencies follow the policy in `AGENTS.md`: none without asking.

## Pipeline

`.github/workflows/ci.yml` runs on GitHub Actions on every push to `main` and on pull requests:

- `build` (`ubuntu-latest`, Bun 1.5.0): `bun install --frozen-lockfile`, `typecheck`, `test`, `build`.
- `e2e` (`ubuntu-latest`, Bun 1.5.0 + `bunx playwright install --with-deps chromium`): `bun run test:e2e`; on failure it uploads the Playwright report artifact.
- `publish` (`ubuntu-24.04-arm`, only on push to `main` after `build` and `e2e`): builds and pushes `ghcr.io/andreacanton/tamia:latest` and `ghcr.io/andreacanton/tamia:sha-<short>`.
- `deploy` (`ubuntu-latest`, only on push to `main` after `publish`): joins the tailnet and starts the update on the host over SSH, then waits for its outcome. Setup and access limits are in the README ("Deploy from the pipeline").

`.github/workflows/staging.yml` starts with every `ci` run of a pull request and puts its commit on staging, without waiting for the tests, only if the pull request is ready (not a draft, no `WIP` in front of the title) and linked to an issue (`Closes #n`, or `Part of #n` for the parts of an epic). Staging holds one commit: the last deployed replaces the others. Rules, limits and setup are in the README ("Staging").

The `deploy` job is the only thing that updates production; if it fails, run it again (`gh run rerun <run id> --failed`). It starts a systemd user service that runs `scripts/update.sh`, which fast-forwards the clone to `origin/main`, runs `docker compose pull` and recreates the container only when the image or `docker-compose.yml` changed (recording the healthy image ID and commit in `$DATA_DIR/.update-applied`). So a change to the script or to `docker-compose.yml` normally reaches the host together with the image built from the same commit. It must also work with the previous image: for a rollback, or when another merge lands during a deploy. The GHCR image is public, so no credentials are needed. Setup and rollback are in the README ("Self-hosting (Docker + Tailscale)", "Updating & rollback").

## Dependency updates

`.github/dependabot.yml` opens weekly version update pull requests that include `bun.lock`. Dependabot security updates do not support Bun: their pull requests change only `package.json` and fail on `--frozen-lockfile`. Run `bun install` on the branch and commit `bun.lock`.

## Agents

The same rules apply to coding agents: one branch per issue (per part of an epic, or per small change), pull request with `Closes #n` when there is an issue (`Part of #n` for the parts of an epic, merged into the epic branch), no real data. Code instructions are in `AGENTS.md`.
