---
name: refine-issue
description: Turns a short prompt or a sketchy Forgejo issue of Tamia into a structured, implementation-ready issue (goal, context, expected behavior, out of scope, verifiable acceptance criteria), then creates it or rewrites the existing one with fj. Use when the user wants to write, refine, flesh out or "prepare" an issue, or passes an issue number (#n) that needs goals, scope or acceptance criteria before someone implements it.
---

# Refine an issue

Goal: an issue another agent can implement **without asking questions**. Everything needed to decide what to do, what not to do and when it is done is in the issue body.

Project rules (language, labels, branches, personal data) are in `CONTRIBUTING.md`; design decisions are in `README.md`, details (schema, API, structure) in the code. Issues are written in English; talk to the user in their language.

## Flow

1. **Read the input.**
   - Free prompt: it is the starting material.
   - Existing issue (`#n`): `fj issue view <n> --comments -R andrea/tamia`. Note: `-R` always goes after the subcommand.
2. **Anchor the request to the code.** Read the relevant README sections (item states, prices, route, sync, identity…) and the files the change would touch: schema in `server/src/db/migrations/`, endpoints in `server/src/app.ts`, `server/src/events-routes.ts` and `web/src/api.ts`, domain logic in `domain/src/`. You need them to name real files, endpoints, tables and constraints, not hypothetical ones. Before the skeleton exists, name the files the issue will create. Check with `fj issue list -R andrea/tamia` that no identical or related issue exists.
3. **Clarify only what you cannot infer.** Use `ask_question`, at most 3-4 questions per round, each with concrete options and a recommended one. Do not ask what the README or code already says. If an **open design choice** comes up (not settled in the README), do not decide it yourself: propose a separate `type/decision` issue that blocks this one.
4. **Check the size.** If the request covers several independent behaviors or more than one area, propose splitting it into smaller issues, each complete on its own, and refine them one at a time.
5. **Write the draft** following [TEMPLATE.md](TEMPLATE.md). Short imperative title ("Add …", "Fix …").
6. **Check readiness** with the checklist below. If a point fails, go back to step 3.
7. **Show the draft** to the user (title, labels, milestone, body) and wait for confirmation. Publishing to Forgejo is an external action: never without an ok.
8. **Publish** by writing the body to a temporary file in the scratch directory (or `/tmp`):
   - new: `fj issue create -R andrea/tamia -t "<title>" -F <file> -l area/<…> -l type/<…>` (add `-m <milestone>` when it belongs to one)
   - existing: `fj issue edit <n> -R andrea/tamia -t "<title>" -F <file> --add-label …`. The original text goes into the template's "Original request" section, so it is not lost.
   - dependencies: `fj issue dependency --help` to mark "blocked by".
9. Report the issue link and any related issues still to create.

## Readiness checklist

- [ ] The goal says **who** gets **what** and **why**, in one or two sentences.
- [ ] Every acceptance criterion is verifiable by an agent: a `bun test` test, a precise API response, an observable behavior in the PWA. No "works well", "is fast".
- [ ] Out of scope lists the natural extensions that must **not** be done (at least one).
- [ ] The files, endpoints and tables mentioned exist (or the issue explicitly says to create them).
- [ ] No open design choice: it is in the README, in the issue, or a `type/decision` issue blocks this one.
- [ ] The "Open questions" section is empty or absent.
- [ ] One `area/…` label and one `type/…` label.
- [ ] No real data: no items, prices or notes from the Keep note; examples use invented items and generic store names.

## Constraints to carry over when relevant

Copy them into the "Constraints" section only if the issue touches them:

- Dependencies: none beyond those in `AGENTS.md` without asking.
- Checking never deletes: every state change goes through the event log, so undo and "recently checked" keep working.
- Domain rules (states, prices, route ordering) stay in pure, tested functions with no I/O.
- Sync conflicts resolve per field (last write wins), never per item.
- Privacy: no external calls.
- Keep import parser changed: rerun it on the real export, report in the PR only whether parsed and unparsed counts got better, worse or stayed the same, without numbers.
- A design change updates the README in the same pull request.
