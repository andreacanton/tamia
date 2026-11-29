# Issue structure

Extends the templates in `.forgejo/issue_template/`. Sections marked *(optional)* are omitted when empty; the others are always present.

```markdown
## Goal

Who gets what, and why. One or two sentences.

## Context

Current state and why it is not enough. README sections and files involved, with their path:
`server/src/…`, `web/src/…`, endpoint `GET /api/…`, table `event`.

## Expected behavior

What changes, described from the outside:
- API: method, path, body, responses and errors.
- Data: new columns or migrations (numbered, `.sql`).
- PWA: screen and mode (Home or Store), what the user sees and does, offline behavior.

## Out of scope

- What must not be done in this issue, even if it comes naturally. If it is future work, the number of the issue that covers it.

## Acceptance criteria

- [ ] Verifiable criterion (test, API response, observable behavior).
- [ ] `bun run typecheck`, `bun test` and `bun run build` pass.
- [ ] (if it touches the PWA or `e2e/`) `bun run test:e2e` passes.
- [ ] (if it touches the design) README updated in the "…" section.
- [ ] (if it touches the Keep import parser) rerun on the real export, outcome (better, worse, unchanged) in the pull request, without numbers.

## Constraints *(optional)*

Only the relevant ones, from the list in SKILL.md.

## Implementation notes *(optional)*

Non-binding hints: where to put the code, existing functions to reuse, edge cases to cover in tests.

## Dependencies *(optional)*

Blocked by #n (reason).

<details>
<summary>Original request</summary>

The starting text, unchanged (prompt or previous issue body).

</details>
```

## Example criteria

| No | Yes |
|---|---|
| Checking an item does not lose it | `PATCH /api/items/:id` with `state: "catalog"` keeps the row and writes an `event`; `GET /api/items/recently-checked` returns it first; test in `server/test/items.test.ts` |
| Prices work per store | Saving 2.40 €/kg for item A at Store A and 2.10 €/kg at Store B makes Store B the suggested place; a second price for item A at Store A replaces the first |
| It works offline | With no network, checking an item in Store mode updates the list at once and the change reaches the server when the network returns |
