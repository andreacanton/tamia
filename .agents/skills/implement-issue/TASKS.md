# Task file format

`.agents/work/<n>.md`, outside git. The file is compact: each agent receives only the lines that concern it, not the whole file and not the issue body.

```markdown
issue: #7  branch: recently-checked  base: 5b2df10  pr: 123
ctx: query on event, no new table; undo out of scope
ctx: tests next to server/test/items.test.ts, invented items only
## criteria
A1 checking an item moves it to catalog and writes an event
A2 recently checked returns the last 20, newest first
A3 a checked item is restored with one tap from the list
## tasks
- [x] T1 state change writes an event | server/src/items.ts | A1 | general | 3f9a1c2
- [!] T2 recently checked endpoint | server/src/routes/items.ts | A2 | general | event.at has second precision, ties unordered
- [ ] T3 recently checked list in Home mode | web/src/screens/home.tsx | A3 | general
## simplification
- [ ] done | general
## review
- [ ] done | explore (two lenses in parallel)
- [ ] R1 high server/src/routes/items.ts:18 limit not validated, A2 not guaranteed
- [x] R2 high server/src/items.ts:30 event written outside the transaction | 9be41d0
- R3 medium web/src/screens/home.tsx:120 empty state not handled
## notes
event ids are monotonic, use them to break ties on at
```

## Rules

- **State:** `[ ]` open, `[x]` done (the commit sha at the end of the line), `[!]` blocked (a short reason at the end of the line).
- **Task line:** `id title | files | criteria | agent`. Use `general` for tasks that run commands or write files; `explore` only for read-only work. Do not set a model unless the user asks for one.
- **Pull request and assignment:** `pr: <number>` is the draft opened right after the plan is approved and before the first task; at the same time assign the issue to the current user (`gh issue edit <n> --add-assignee @me`). At wrap-up update the body with `gh pr edit` and make it ready with `gh pr ready`.
- **The current phase** is the first section that still has `[ ]` lines: tasks, then simplification, then review. When everything is closed, move to wrap-up.
- **Review findings:** `R<n> severity file:line description`. Only **high** severity findings have a checkbox and get fixed; medium and low ones stay as plain lines and go into the final summary.
- **Notes:** one line per discovered fact that later tasks need. Not a diary.
- **Identifiers exist only here.** Never in commits, comments, test names or the pull request.
- **No real data**, as everywhere in the repo: no items, prices or notes from the Keep note.
