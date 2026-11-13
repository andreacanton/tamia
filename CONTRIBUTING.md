# Workflow

Rules for every change to Tamia, made by people or agents.

The Forgejo instance hosting the repository (`belafonte-nas`) is reachable only from the home network.

## Personal data

Issues, pull requests, commits and tests never contain the real Keep note: no real items, prices or notes. To describe a case, use invented items and generic store names (`Store A`, `Store B`). The Keep export stays in `data/`, outside git.

## Branches

- `main` is the main branch.
- Every feature or fix is developed on its own branch, created from `main`.
- Branch names are short, descriptive, in English and in kebab-case.
- Never use folders or type prefixes (`feature/`, `fix/`, `chore/`…).

| Yes | No |
|---|---|
| `keep-import` | `feature/keep-import` |
| `fix-recently-checked-order` | `fix/recently-checked-order` |

## Issues

- Work to do is a Forgejo issue, in English. An issue becomes a branch and a pull request, which closes it with `Closes #n`.
- Small, self-contained changes (documentation, rules, tweaks with no design choice) can go in a pull request without an issue, still on their own branch.
- Issues without a milestone are the backlog; a milestone groups the issues of one step of work.
- Every issue has one `area/…` label and one `type/…` label; `blocked` marks an external wait.
- An open design choice is a `type/decision` issue, closed by updating the README (the source of truth for design) before the code that depends on it.
- Dependencies between issues are marked with "blocked by" on Forgejo.
- Templates are in `.forgejo/issue_template/`.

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
| `type/decision` | Design choice to record in the README |
| `type/docs` | Documentation |
| `type/refactor` | Restructuring with no behavior change |
| `blocked` | Waiting on something external (a check on a device, an answer from a user) |

## Pull requests

- Every branch enters `main` through a pull request.
- A draft pull request has a title starting with `WIP:`: work not ready yet, which does not start the pipeline.
- Before opening it: `bun run typecheck` and `bun test` pass. If the Keep import parser changes, rerun it on the real export and write in the description only whether the parsed and unparsed counts got better, worse or stayed the same, without numbers.
- A change to the design updates the README in the same pull request.
- New dependencies follow the policy in `CLAUDE.md`: none without asking.

## Pipeline

To be set up with the skeleton, on the model of Ciclope's `.forgejo/workflows/ci.yml`: it runs on non-draft pull requests and on every commit to `main`, and publishes the Docker image only from `main`.

## Agents

The same rules apply with Claude Code: one branch per issue (or per small change), pull request with `Closes #n` when there is an issue, no real data. Code instructions are in `CLAUDE.md`. The `/refine-issue` and `/implement-issue` skills in `.claude/skills/` write and implement issues following these rules.
