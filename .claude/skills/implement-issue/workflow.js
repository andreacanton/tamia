export const meta = {
  name: 'implement-issue',
  description: 'Implements a Tamia issue: tests and code per task, simplification, review, fixes of severe findings',
  whenToUse: 'Launched by the implement-issue skill with args built from the task file',
  phases: [
    { title: 'Implementation', detail: 'one agent per task, in sequence', model: 'sonnet' },
    { title: 'Simplification', detail: 'whole diff, behavior unchanged', model: 'sonnet' },
    { title: 'Review', detail: 'correctness (opus) and project constraints (sonnet)' },
    { title: 'Fix', detail: 'high severity findings only', model: 'sonnet' },
  ],
}

const a = args || {}
const FILE = a.taskFile
const notes = [...(a.notes || [])]
const criteriaText = ids =>
  (ids || []).filter(id => a.criteria && a.criteria[id]).map(id => `${id} ${a.criteria[id]}`).join('\n') || '(none: check that behavior stays unchanged)'
const allCriteria = Object.entries(a.criteria || {}).map(([id, text]) => `${id} ${text}`).join('\n')

const RULES = `Rules:
- You work on the current branch of the Tamia repo. CLAUDE.md and CONTRIBUTING.md apply.
- Commit message in English, imperative, describing the change; end it with the Co-Authored-By attribution line of your model.
- NEVER task file identifiers (T1, A2, R3…) in commits, comments, test names or strings: describe the behavior.
- In the task file ${FILE} change only the line that concerns you.
- No new dependencies, no real data in tests (only invented items and generic store names).`

const context = () =>
  `Issue #${a.issue}, base ${a.base}.\nContext:\n${a.ctx || '-'}` +
  (notes.length ? `\nNotes from earlier tasks:\n- ${notes.join('\n- ')}` : '')

const RESULT = {
  type: 'object',
  properties: {
    ok: { type: 'boolean' },
    commit: { type: 'string', description: 'short commit sha, empty if none' },
    note: { type: 'string', description: 'a fact useful to later tasks, empty if none' },
    reason: { type: 'string', description: 'if ok=false, why in one sentence' },
  },
  required: ['ok'],
}

const FINDINGS = {
  type: 'object',
  properties: {
    findings: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          severity: { type: 'string', enum: ['high', 'medium', 'low'] },
          file: { type: 'string' },
          line: { type: 'integer' },
          summary: { type: 'string', description: 'the defect in one sentence' },
          scenario: { type: 'string', description: 'concrete input or state → wrong outcome' },
        },
        required: ['severity', 'file', 'line', 'summary', 'scenario'],
      },
    },
  },
  required: ['findings'],
}

const SEVERITY = `Severity:
- high: a criterion is not met; a bug with a concrete scenario; data lost or exposed (an item deleted instead of changing state, a change that bypasses the event log, a sync conflict resolved per item instead of per field); a CLAUDE.md constraint violated (new dependency, external call, real data, server not on 127.0.0.1, domain rules not pure); task file identifiers in commits, code or tests.
- medium: an unhandled edge case, a criterion with no test verifying it.
- low: readability, naming, small inconsistencies.
Report only real defects verified in the code, not preferences. Empty list if you find none.`

const done = [], fixed = [], unfixed = []

// Implementation: in sequence, each task starts from the previous one's commit.
phase('Implementation')
for (const t of a.tasks || []) {
  const base = `${context()}

Implement ONE task only, then stop; do not anticipate the next ones.
Task ${t.id}: ${t.title}
Files: ${t.files}
Criteria:
${criteriaText(t.criteria)}

Steps:
1. If the task is testable code: write the test first (next to the existing tests), check that it fails, then the code. If it is not (documentation, configuration, scripts): verify it as the criterion asks.
2. \`bun test\` on the test files touched and \`bun run typecheck\` must pass.
3. One commit.
4. In ${FILE}: \`- [ ] ${t.id}\` becomes \`- [x] ${t.id}\` with \` | <short sha>\` at the end of the line. A discovered fact useful to later tasks goes in a line under \`## notes\`.
If you cannot: do not commit, leave the changes in the working tree, return ok=false with the reason.

${RULES}`

  let r = await agent(base, { label: `${t.id} ${t.title}`, phase: 'Implementation', schema: RESULT, model: t.model || 'sonnet' })
  if (!r || !r.ok) {
    log(`${t.id}: first attempt failed (${(r && r.reason) || 'agent interrupted'}), retrying with opus`)
    r = await agent(
      `${base}

A previous attempt failed: ${(r && r.reason) || 'agent interrupted'}. Its changes, if any, are in the working tree: build on them or discard them.
If you cannot either: in ${FILE} \`- [ ] ${t.id}\` becomes \`- [!] ${t.id}\` with \` | <short reason>\` at the end of the line, and return ok=false.`,
      { label: `${t.id} (retry)`, phase: 'Implementation', schema: RESULT, model: 'opus' },
    )
  }
  if (!r || !r.ok) return { done, stopped: { id: t.id, reason: (r && r.reason) || 'agent interrupted' } }
  done.push({ id: t.id, commit: r.commit })
  if (r.note) notes.push(r.note)
}
if (a.stopAfter === 'impl') return { done, stoppedAfter: 'impl' }

// Simplification: one agent on the whole diff.
if (a.simplify) {
  phase('Simplification')
  const r = await agent(
    `${context()}

Simplify the implementation: \`git diff ${a.base}..HEAD\`. Behavior stays identical.
Look for: duplicated code or code reimplementing helpers already in the repo, needless abstractions, dead branches, redundant tests, obvious inefficiencies.
Do not add features, do not touch code outside the diff except to reuse it.
\`bun run typecheck\` and \`bun test\` (all) must pass. If you changed something, one commit.
In ${FILE}, under \`## simplification\`: \`- [ ] done\` becomes \`- [x] done | <short sha or "no changes">\`.

${RULES}`,
    { label: 'simplification', phase: 'Simplification', schema: RESULT, model: 'sonnet' },
  )
  if (!r || !r.ok) return { done, stopped: { id: 'simplification', reason: (r && r.reason) || 'agent interrupted' } }
}
if (a.stopAfter === 'simplification') return { done, stoppedAfter: 'simplification' }

// Review: two lenses in parallel, then the findings are written to the file.
let toFix = a.findings || []
if (a.review) {
  phase('Review')
  const intro = `${context()}

Review \`git diff ${a.base}..HEAD\` and \`git log ${a.base}..HEAD\`. Do not change anything.
Acceptance criteria of the issue:
${allCriteria}`
  const [spec, rules] = await parallel([
    () => agent(
      `${intro}

Lens: correctness and fit to the issue. Is every criterion met and verified by a test or a check? Are there bugs, broken edge cases, unhandled errors, regressions? Does anything go beyond the scope given in the context?

${SEVERITY}`,
      { label: 'correctness review', phase: 'Review', schema: FINDINGS, model: 'opus', effort: 'high' },
    ),
    () => agent(
      `${intro}

Lens: project constraints and security. Check the CLAUDE.md constraints (dependencies, privacy and external calls, items never deleted by a check, every change through the event log, per-field conflicts, pure domain rules, no real data in tests, server on 127.0.0.1), the handling of untrusted input, and that commits, comments and tests contain no identifiers such as T1, A2, R3.

${SEVERITY}`,
      { label: 'constraints review', phase: 'Review', schema: FINDINGS, model: 'sonnet' },
    ),
  ])
  const seen = new Set()
  const order = { high: 0, medium: 1, low: 2 }
  const all = [spec, rules].filter(Boolean).flatMap(r => r.findings)
    .filter(f => { const k = `${f.file}:${f.line}`; if (seen.has(k)) return false; seen.add(k); return true })
    .sort((x, y) => order[x.severity] - order[y.severity])
    .map((f, i) => ({ ...f, id: `R${i + 1}` }))
  const lines = all.map(f => `${f.severity === 'high' ? '- [ ] ' : '- '}${f.id} ${f.severity} ${f.file}:${f.line} ${f.summary}`)
  const rec = await agent(
    `In ${FILE}, under \`## review\`: \`- [ ] done\` becomes \`- [x] done\`, and right below it add these lines exactly as they are:
${lines.join('\n') || '(no lines to add)'}
Do not change anything else.`,
    { label: 'record review', phase: 'Review', schema: RESULT, model: 'haiku', effort: 'low' },
  )
  if (!rec || !rec.ok) return { done, stopped: { id: 'review', reason: 'findings not recorded in the file', findings: all } }
  toFix = all.filter(f => f.severity === 'high')
  unfixed.push(...all.filter(f => f.severity !== 'high'))
  log(`review: ${all.length} findings, ${toFix.length} high severity`)
}
if (a.stopAfter === 'review') return { done, stoppedAfter: 'review', toFix, unfixed }

// Fix: one per severe finding, in sequence; a failure does not stop the others.
phase('Fix')
for (const f of toFix) {
  const r = await agent(
    `${context()}

Fix this review finding, and only this one:
${f.file}:${f.line} ${f.summary}
${f.scenario ? `Scenario: ${f.scenario}` : ''}

1. If the problem is in the code, first a regression test that fails, then the fix.
   If it is an identifier in commit messages, rewrite them on the unpublished branch with \`git filter-branch -f --msg-filter\` on ${a.base}..HEAD.
2. \`bun run typecheck\` and \`bun test\` (all) must pass. One commit.
3. In ${FILE}: \`- [ ] ${f.id}\` becomes \`- [x] ${f.id}\` with \` | <short sha>\`.
If the problem is not real or you cannot fix it: \`- [!] ${f.id}\` with \` | <short reason>\`, no commit, ok=false.

${RULES}`,
    { label: `fix ${f.id}`, phase: 'Fix', schema: RESULT, model: 'sonnet' },
  )
  if (r && r.ok) fixed.push({ ...f, commit: r.commit })
  else unfixed.push({ ...f, reason: (r && r.reason) || 'agent interrupted' })
}

return { done, fixed, unfixed }
