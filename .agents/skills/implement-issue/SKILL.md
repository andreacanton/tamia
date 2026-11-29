---
name: implement-issue
description: Implements a ready Forgejo issue of Tamia end to end. It plans the tasks in a resumable file, opens a draft pull request and assigns the issue before coding, then drives sub-agents (tests and code per task, simplification, two-lens review, fixes) and publishes the pull request. Use when the user asks to implement, build or "take on" an issue (#n), or to resume an interrupted implementation.
---

# Implement an issue

Input: `#n`, with the option `--until impl|simplification|review`, which stops the workflow after that phase.

State lives in `.agents/work/<n>.md`, outside git, in the format of [TASKS.md](TASKS.md). The main session orchestrates the sub-agents and updates the file; each run resumes from the work still open, so you can stop and start again in another session. There is no separate workflow script.

**Identifiers (T1, A2, R1…) stay in the task file.** They never go into commits, comments, test names or the pull request.

Talk to the user in their language; issues, commits and the pull request are in English.

## Sub-agents

- Use the harness sub-agent tool (`subagent` in OpenCode). Use `agent: general` for agents that run commands or write files and `agent: explore` for read-only reconnaissance and review. Let all agents work on the same branch (inherited workspace). Do not set a model unless the user explicitly asks for one.
- Sub-agents run in the background and report when they finish: do not poll. Only one agent writes or commits at a time, and wait for its result before starting the next. Reconnaissance and the two review lenses may run in parallel.
- The main session is the only one that writes `.agents/work/<n>.md`; sub-agents return an outcome, a commit sha and any note worth keeping.
- Every prompt includes context (issue, base, `ctx`, notes), the common rules below, the precise task and the response format.
- If no sub-agent tool is available, run the same prompts in sequence in the main session; the task file keeps the workflow resumable either way.

Common rules for every prompt that touches the repo:

- `AGENTS.md`, `CONTRIBUTING.md` apply, plus the event log rules: checking an item changes state instead of deleting it, every change goes through an event, conflicts resolve per field.
- Commit messages are in English, imperative, with no attribution to models or tools.
- No task-file identifier in commits, comments, tests or strings: describe the behavior.
- No new dependencies and no real data in tests: invented items and generic store names only.

Response format:

- task, simplification, fix: `{"ok": bool, "commit": "<short sha or empty>", "note": "<fact useful later or empty>", "reason": "<why, if ok=false>"}`.
- review: `{"findings": [{"severity": "high|medium|low", "file": "…", "line": 18, "summary": "…", "scenario": "…"}]}`.

Severity: **high** if a criterion is not met, there is a bug with a concrete scenario, data is lost or exposed (an item deleted instead of changing state, a change that bypasses the event log, a conflict resolved per item), a constraint is violated or a task-file identifier ends up in the code; **medium** for unhandled edge cases or criteria without a test; **low** for readability and small inconsistencies. Report only real, verified defects; return an empty list if you find none.

## 1. Start or resume

- If `.agents/work/<n>.md` exists, you are **resuming**:
  1. `git checkout <branch>` (the branch is in the file).
  2. Compare the file with `git log --oneline <base>..HEAD`. If a commit is missing from the file, assign it to the right task by reading `git show --stat` and tick that task with its sha.
  3. If `git status` shows uncommitted changes, ask the user whether to keep them (the task restarts from there) or discard them.
  4. If the file has `pr: <number>`, check that the draft is still open with `fj pr view <number>`: do not create another one.
  5. Go to section 4 (execution with sub-agents).
- Otherwise it is a **start**: go to step 2.

## 2. Plan (main session)

1. `fj issue view <n> --comments` (run from the clone: the repository is inferred from the `origin` remote). The issue must have a goal, out of scope and verifiable acceptance criteria, with no open questions and not blocked (`fj issue dependency list <n>`). If something is missing, stop and suggest `/refine-issue #n`.
2. If useful, launch `explore` sub-agents in parallel to read the relevant README sections (item states, prices, route, sync, identity) and the files the issue touches. Planning needs reasoning: do it in the main session, or delegate it to a `general` agent that returns the plan and the task-file content.
3. Prepare the branch: `git fetch origin`, then `git checkout -b <name> origin/main`. Names are in English, kebab-case, with no prefixes (see `CONTRIBUTING.md`). The `base` is the sha of `origin/main`.
4. Write `.agents/work/<n>.md` following [TASKS.md](TASKS.md):
   - **Criteria:** those of the issue, one per line, rephrased briefly.
   - **`ctx`:** at most 5 lines with what every agent needs: out of scope, constraints and conventions to follow.
   - **Tasks:** 1 to 8. Each is one commit, verifiable on its own, and leaves the tests green. Order them so each depends only on earlier ones. If more than 8 are needed, the issue is too big: propose splitting it.
   - **Assignments:** `general` for ordinary tasks; `explore` only for read-only work. Any hard reasoning stays with the main session or a `general` agent.
5. **Show the plan and wait for the ok.** Keep it short and in plain words: the branch name, 3 to 6 points on what changes for people who use or maintain Tamia, any risks or prerequisites, and a compact `Phase | Agent` table for each phase and task (for example `T3 | general`, `Review (2 lenses) | explore`). Technical details stay in the task file.

## 3. Draft pull request and issue assignment (before coding)

1. `git push -u origin <branch>`. Forgejo accepts a branch with no commit yet: no empty commit is needed.
2. Write an initial body in a file in the conversation scratch directory: the approved plan in brief and `Closes #<n>`.
3. `fj pr create -t "<title>" --head <branch> --base main --draft --body-file <file>`. Forgejo adds `WIP: ` to the title. Save the number in the task file as `pr: <number>`. **No user ok is needed**: the draft was already announced in the plan.
4. Assign the issue to the person following it: `fj issue edit <n> --add-assignee <username>` (read the username with `fj auth status`; in this repo it is `andrea`). Do nothing if already assigned.
5. Show the draft link and move on to implementation. If you stop before closing, the pull request stays in draft and the issue stays assigned: that is the signal that work is in progress.

## 4. Execution with sub-agents

Read the task file and launch only the work still open.

### Implementation

For each open `- [ ] T<n>` line, in sequence, send a prompt like:

```text
Issue #<n>, base <sha>, current branch. Context: <ctx>. Notes: <notes>.
Implement ONE task only, then stop; do not anticipate the next ones.
Task <id>: <title>. Files: <files>. Criteria: <criteria>.
1. If the task is testable code: write the test first (next to the existing tests), check that it fails, then the code. If it is not (documentation, configuration, scripts): verify it as the criterion asks.
2. `bun test` on the test files touched and `bun run typecheck` must pass.
3. One commit.
4. Reply with the {ok, commit, note, reason} format; do not touch the task file. If you cannot, do not commit: leave the changes in the working tree and explain why.
<common rules>
```

If `ok=false` or the agent does not answer: inspect the working tree (continue from it or discard it), then retry once with a sharper prompt. If it fails again, mark `- [!] T<n> | <short reason>`, ask the user whether to retry and stop. On a resume, `[!]` lines are retried only after the user's ok. When a task succeeds, tick `- [x] T<n> | <short sha>` and add the note under `## notes`, if there is one.

If `--until impl`, stop: the pull request stays in draft.

### Simplification

If the open `- [ ] done` line under `## simplification` is there, send a `general` agent the diff `git diff <base>..HEAD`: behavior stays identical; look for duplicated code or code that reimplements helpers already present, needless abstractions, dead branches, redundant tests and obvious inefficiencies; do not add features or touch code outside the diff except to reuse it. `bun run typecheck` and `bun test` (all) must pass; one commit only if something changed; reply with `{ok, commit, note, reason}`. On failure retry once with a sharper prompt. Tick the line with the sha, or with `no changes`.

If `--until simplification`, stop.

### Review

If the open `- [ ] done` line under `## review` is there, launch in parallel two read-only `explore` agents, explicitly told not to modify anything. Both receive context, `git diff <base>..HEAD`, `git log <base>..HEAD`, the acceptance criteria and the severity rules, and reply with `{findings: [...]}`.

- Lens 1: correctness and fit to the issue. Is every criterion met and verified by a test or a check? Are there bugs, broken edge cases or regressions? Does anything go beyond the scope in `ctx`?
- Lens 2: project constraints and security. Check `AGENTS.md` and `CONTRIBUTING.md` (dependencies, privacy and external calls, no item deleted by a check, every change through the event log, per-field conflicts, pure domain rules, integer cents, no real data in tests, server on `127.0.0.1`), untrusted input, and that commits, comments and tests contain no identifiers such as T1, A2, R3.

Collect the findings: deduplicate by `file:line`, sort by severity, assign R1…Rn. In the file, tick `- [x] done` and add `- [ ] R<n> high …` for high findings, `- R<n> medium …` and `- R<n> low …` for the others. If a lens does not answer, retry once; if it still does not, stop and report it.

If `--until review`, stop after reporting which high findings remain to be fixed and which medium and low ones came up.

### Fix

For each high finding, in sequence, send a `general` agent: fix only that problem; if it is in code, first a regression test that fails, then the fix; `bun run typecheck` and `bun test` (all) must pass; one commit; reply with `{ok, commit, note, reason}`. If the problem is an identifier in a commit message, rewrite the commits on `<base>..HEAD` with `git filter-branch -f --msg-filter` and update the branch with `git push --force-with-lease`: the pull request is still a draft and nobody has reviewed it, but report it in the final summary. Tick `- [x] R<n> | <sha>`; if the problem is not real or cannot be fixed, mark `- [!] R<n> | <short reason>` and continue with the others.

## 5. Wrap-up (main session)

1. Run `bun run typecheck`, `bun test` and `bun run build`. If `<base>..HEAD` touches `web/` or `e2e/`, also run `bun run test:e2e`. If something fails, fix it and commit the fix.
2. If the `<base>..HEAD` diff touches the Keep import parser, run it on the real export in `data/` on the branch and on `main`, and compare the parsed and unparsed counts. In the pull request write only the outcome (better, worse or unchanged), never the numbers or any content of the note. If the export is missing, say so in the pull request.
3. `git push` to update the draft.
4. Rewrite the pull request body with `fj pr edit <pr> --body-file <file>`: what changes at a high level, checks run, findings not fixed, prerequisites for the owner, `Closes #<n>`, no attribution to models or tools.
5. `fj pr ready <pr>` to leave the draft and start the pipeline. If Forgejo leaves the `WIP: ` prefix in the title, remove it with `fj pr edit <pr> -t "<title>"`. **No user ok is needed**: the draft was shown at the beginning.
6. **Final summary** for the user, short:
   - the pull request link;
   - what was done, in 3-5 points;
   - the outcome of the checks;
   - **every review finding not fixed**: the medium and low ones, plus the high ones left `[!]`, each with its file and a one-line explanation;
   - the manual actions left to the owner, including restoring the issue assignee if it is no longer needed.

The task file stays in `.agents/work/` and can be deleted after the merge.
