---
name: implement-issue
description: Implements a ready Forgejo issue of Tamia end to end. It plans the tasks in a resumable task file, then runs an Antigravity workflow (tests and code per task, simplification, review with fixes of the severe findings) and publishes the pull request. Use when the user asks to implement, build or "take on" an issue (#n), or to resume an interrupted implementation.
---

# Implement an issue

Input: `#n`, with the option `--until impl|simplification|review`, which stops the workflow after that phase.

State lives in `.agents/work/<n>.md`, outside git, in the format of [TASKS.md](TASKS.md). The workflow is in [workflow.py](workflow.py) and keeps no state: each run receives only the work still open, so you can stop it at any time and resume it, even in another session.

**Identifiers (T1, A2, R1…) stay in the task file.** They never go into commits, comments, test names or the PR.

Talk to the user in their language; the issue, commits and PR are in English.

## 1. Start or resume

- If `.agents/work/<n>.md` exists, you are **resuming**:
  1. `git checkout <branch>` (the branch is in the file).
  2. Compare the file with `git log --oneline <base>..HEAD`. If a commit is missing from the file, assign it to the right task by reading `git show --stat` and tick that task with the sha.
  3. If `git status` shows uncommitted changes, ask the user whether to keep them, so the task restarts from there, or discard them.
  4. Go to step 3.
- Otherwise it is a **start**: go to step 2.

## 2. Plan (main session)

1. `fj issue view <n> --comments -R andrea/tamia`. The issue must have a goal, out of scope and verifiable acceptance criteria, with no open questions and not blocked (`fj issue dependency list <n> -R andrea/tamia`). If something is missing, stop and suggest using the `refine-issue` skill on `#n`.
2. Read the README sections and the files the issue touches.
3. Prepare the branch: `git fetch origin`, then `git checkout -b <name> origin/main`. The name is in English and kebab-case, with no prefixes (see `CONTRIBUTING.md`). The `base` is the sha of `origin/main`.
4. Write `.agents/work/<n>.md` following [TASKS.md](TASKS.md):
   - **Criteria:** those of the issue, one per line, rephrased briefly.
   - **`ctx`:** at most 5 lines with what every agent needs: out of scope, constraints and conventions to follow.
   - **Tasks:** 1 to 8. Each is one commit, verifiable on its own, and leaves the tests green. Order them so each depends only on earlier ones. If more than 8 are needed, the issue is too big: propose splitting it.
5. **Show the plan and wait for the ok.** It must be short and high level, in plain words: the branch name, then 3 to 6 points on what changes for the people who use or maintain Tamia, then any risks or prerequisites. Do not list files, identifiers or technical details: those stay in the file.

## 3. Workflow

Read the task file and build `Args`. Include only what is still open and skip the keys of phases already done.

```json
{
  "taskFile": ".agents/work/7.md",
  "issue": 7,
  "base": "<sha>",
  "stopAfter": null,
  "ctx": "<ctx lines>",
  "notes": ["<## notes lines>"],
  "criteria": { "A1": "…", "A2": "…" },
  "tasks": [{ "id": "T2", "title": "…", "files": "…", "criteria": ["A2"], "model": "pro" }],
  "simplify": true,
  "review": true,
  "findings": [{ "id": "R1", "file": "…", "line": 18, "summary": "…" }]
}
```

- `tasks`: the `[ ]` lines of the tasks section. `[!]` lines are blocked: ask the user whether to retry them before including them.
- `simplify` and `review`: `true` if the corresponding line is not ticked yet.
- `findings`: the open `[ ]` high severity lines.
- `model`: `"pro"` only if the file says so on the task (omit otherwise so it defaults to `"inherit"`).

Run `run_workflow` with:
- `ScriptPath`: `<repo>/.agents/skills/implement-issue/workflow.py`
- `Description`: `Implement issue #<n>`
- `Args`: the JSON object above

When the workflow finishes, read the JSON object printed in its `Output:` section:
- If the result has `stopped`, tell the user the reason in one or two sentences and stop. Running the skill again resumes from there.
- If `stoppedAfter` stopped the workflow, tell the user and stop.

## 4. Wrap-up (main session)

1. Run `bun run typecheck`, `bun test` and `bun run build`. If `<base>..HEAD` touches `web/` or `e2e/`, also run `bun run test:e2e`. If something fails, fix it and commit the fix.
2. If the `<base>..HEAD` diff touches the Keep import parser, run it on the real export in `data/` on the branch and on `main`, and compare the parsed and unparsed counts. In the PR write only the outcome (better, worse or unchanged), never the numbers or any content of the note. If the export is missing, the PR says so.
3. `git push -u origin <branch>`.
4. Write the PR description to a temporary file in the scratch directory (or `/tmp`):
   - what changes, at a high level;
   - the checks done;
   - the findings not fixed;
   - prerequisites for the owner, if the issue has any;
   - `Closes #<n>`.
5. Create the PR with `fj pr create -R andrea/tamia -t "<title>" -F <file> -H <branch>`. **No user ok is needed.**
6. **Final summary** for the user, short:
   - the PR link;
   - what was done, in 3-5 points;
   - the outcome of the checks;
   - **every review finding not fixed**: the medium and low ones, plus the high ones left `[!]`, each with its file and a one-line explanation;
   - manual actions left to the owner.

The task file stays in `.agents/work/` and can be deleted after the merge.
