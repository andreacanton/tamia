"""Implements a Tamia Forgejo issue end to end via Antigravity run_workflow."""

import json
import re
from pathlib import Path

a = args or {}
TASK_FILE = a["taskFile"]
notes = list(a.get("notes") or [])
criteria_map = a.get("criteria") or {}


def criteria_text(ids):
    lines = [f"{cid} {criteria_map[cid]}" for cid in (ids or []) if cid in criteria_map]
    return "\n".join(lines) if lines else "(none: check that behavior stays unchanged)"


ALL_CRITERIA = "\n".join(f"{cid} {text}" for cid, text in criteria_map.items())

RULES = f"""Rules:
- You work on the current branch of the Tamia repo. AGENTS.md and CONTRIBUTING.md apply.
- Commit message in English, imperative, describing the change.
- NEVER put task file identifiers (T1, A2, R3…) in commits, comments, test names or strings: describe the behavior.
- In the task file {TASK_FILE} change only the line that concerns you.
- No new dependencies, no real data in tests (only invented items and generic store names)."""


def build_context():
    base_ctx = f"Issue #{a['issue']}, base {a['base']}.\nContext:\n{a.get('ctx') or '-'}"
    if notes:
        joined = "\n- ".join(notes)
        return f"{base_ctx}\nNotes from earlier tasks:\n- {joined}"
    return base_ctx


RESULT_SCHEMA = {
    "type": "object",
    "properties": {
        "ok": {"type": "boolean"},
        "commit": {"type": "string", "description": "short commit sha, empty if none"},
        "note": {"type": "string", "description": "a fact useful to later tasks, empty if none"},
        "reason": {"type": "string", "description": "if ok=false, why in one sentence"},
    },
    "required": ["ok"],
}

FINDINGS_SCHEMA = {
    "type": "object",
    "properties": {
        "findings": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "severity": {"type": "string", "enum": ["high", "medium", "low"]},
                    "file": {"type": "string"},
                    "line": {"type": "integer"},
                    "summary": {"type": "string", "description": "the defect in one sentence"},
                    "scenario": {"type": "string", "description": "concrete input or state -> wrong outcome"},
                },
                "required": ["severity", "file", "line", "summary", "scenario"],
            },
        }
    },
    "required": ["findings"],
}

SEVERITY = """Severity:
- high: a criterion is not met; a bug with a concrete scenario; data lost or exposed (an item deleted instead of changing state, a change that bypasses the event log, a sync conflict resolved per item instead of per field); an AGENTS.md constraint violated (new dependency, external call, real data, server not on 127.0.0.1, domain rules not pure); task file identifiers in commits, code or tests.
- medium: an unhandled edge case, a criterion with no test verifying it.
- low: readability, naming, small inconsistencies.
Report only real defects verified in the code, not preferences. Empty list if you find none."""


def record_review_in_task_file(task_file: str, finding_lines: list[str]) -> None:
    path = Path(task_file)
    content = path.read_text(encoding="utf-8")
    replacement = "- [x] done" + ("\n" + "\n".join(finding_lines) if finding_lines else "")
    pattern = re.compile(r"(## review\n)- \[ \] done", re.MULTILINE)
    updated, count = pattern.subn(rf"\1{replacement}", content, count=1)
    if count != 1:
        raise RuntimeError(f"Could not find '- [ ] done' under '## review' in {task_file}")
    path.write_text(updated, encoding="utf-8")


async def run_agent_safe(prompt: str, *, schema: dict, role: str, model: str = "inherit"):
    try:
        return await agent(prompt, schema=schema, role=role, model=model)
    except Exception as exc:
        return {"ok": False, "reason": str(exc)}


async def main():
    done = []
    fixed = []
    unfixed = []

    # 1. Implementation: sequential, each task starts from the previous commit.
    phase("Implementation")
    for t in a.get("tasks") or []:
        tid = t["id"]
        title = t["title"]
        base_prompt = f"""{build_context()}

Implement ONE task only, then stop; do not anticipate the next ones.
Task {tid}: {title}
Files: {t['files']}
Criteria:
{criteria_text(t.get('criteria'))}

Steps:
1. If the task is testable code: write the test first (next to the existing tests), check that it fails, then the code. If it is not (documentation, configuration, scripts): verify it as the criterion asks.
2. `bun test` on the test files touched and `bun run typecheck` must pass.
3. One commit.
4. In {TASK_FILE}: `- [ ] {tid}` becomes `- [x] {tid}` with ` | <short sha>` at the end of the line. A discovered fact useful to later tasks goes in a line under `## notes`.
If you cannot: do not commit, leave the changes in the working tree, return ok=false with the reason.

{RULES}"""

        task_model = t.get("model") or "inherit"
        r = await run_agent_safe(base_prompt, schema=RESULT_SCHEMA, role=f"{tid} {title}", model=task_model)
        if not r or not r.get("ok"):
            reason = (r and r.get("reason")) or "agent interrupted"
            log(f"{tid}: first attempt failed ({reason}), retrying with pro")
            retry_prompt = f"""{base_prompt}

A previous attempt failed: {reason}. Its changes, if any, are in the working tree: build on them or discard them.
If you cannot either: in {TASK_FILE} `- [ ] {tid}` becomes `- [!] {tid}` with ` | <short reason>` at the end of the line, and return ok=false."""
            r = await run_agent_safe(retry_prompt, schema=RESULT_SCHEMA, role=f"{tid} (retry)", model="pro")
        if not r or not r.get("ok"):
            return {"done": done, "stopped": {"id": tid, "reason": (r and r.get("reason")) or "agent interrupted"}}
        done.append({"id": tid, "commit": r.get("commit", "")})
        if r.get("note"):
            notes.append(r["note"])

    if a.get("stopAfter") == "impl":
        return {"done": done, "stoppedAfter": "impl"}

    # 2. Simplification: one agent on the whole diff.
    if a.get("simplify"):
        phase("Simplification")
        r = await run_agent_safe(
            f"""{build_context()}

Simplify the implementation: `git diff {a['base']}..HEAD`. Behavior stays identical.
Look for: duplicated code or code reimplementing helpers already in the repo, needless abstractions, dead branches, redundant tests, obvious inefficiencies.
Do not add features, do not touch code outside the diff except to reuse it.
`bun run typecheck` and `bun test` (all) must pass. If you changed something, one commit.
In {TASK_FILE}, under `## simplification`: `- [ ] done` becomes `- [x] done | <short sha or "no changes">`.

{RULES}""",
            schema=RESULT_SCHEMA,
            role="Simplification",
            model="inherit",
        )
        if not r or not r.get("ok"):
            return {"done": done, "stopped": {"id": "simplification", "reason": (r and r.get("reason")) or "agent interrupted"}}

    if a.get("stopAfter") == "simplification":
        return {"done": done, "stoppedAfter": "simplification"}

    # 3. Review: two lenses in parallel, then record findings directly in the task file.
    to_fix = list(a.get("findings") or [])
    if a.get("review"):
        phase("Review")
        intro = f"""{build_context()}

Review `git diff {a['base']}..HEAD` and `git log {a['base']}..HEAD`. Do not change anything.
Acceptance criteria of the issue:
{ALL_CRITERIA}"""

        lenses = [
            {
                "role": "Correctness review",
                "model": "pro",
                "body": (
                    "Lens: correctness and fit to the issue. Is every criterion met and verified by a test or a check? "
                    "Are there bugs, broken edge cases, unhandled errors, regressions? "
                    "Does anything go beyond the scope given in the context?"
                ),
            },
            {
                "role": "Constraints review",
                "model": "inherit",
                "body": (
                    "Lens: project constraints and security. Check the AGENTS.md constraints "
                    "(dependencies, privacy and external calls, items never deleted by a check, every change through "
                    "the event log, per-field conflicts, pure domain rules, no real data in tests, server on 127.0.0.1), "
                    "the handling of untrusted input, and that commits, comments and tests contain no identifiers such as T1, A2, R3."
                ),
            },
        ]

        results = await parallel(
            lenses,
            lambda lens: agent(
                f"{intro}\n\n{lens['body']}\n\n{SEVERITY}",
                schema=FINDINGS_SCHEMA,
                role=lens["role"],
                model=lens["model"],
            ),
        )

        seen = set()
        order = {"high": 0, "medium": 1, "low": 2}
        raw_findings = [f for res in results if res for f in res.get("findings", [])]
        deduped = []
        for f in raw_findings:
            key = f"{f['file']}:{f['line']}"
            if key not in seen:
                seen.add(key)
                deduped.append(f)
        deduped.sort(key=lambda f: order.get(f["severity"], 9))

        all_findings = [{**f, "id": f"R{i + 1}"} for i, f in enumerate(deduped)]
        lines = [
            f"{'- [ ] ' if f['severity'] == 'high' else '- '}{f['id']} {f['severity']} {f['file']}:{f['line']} {f['summary']}"
            for f in all_findings
        ]

        try:
            record_review_in_task_file(TASK_FILE, lines)
        except Exception as exc:
            return {"done": done, "stopped": {"id": "review", "reason": str(exc), "findings": all_findings}}

        to_fix = [f for f in all_findings if f["severity"] == "high"]
        unfixed.extend(f for f in all_findings if f["severity"] != "high")
        log(f"review: {len(all_findings)} findings, {len(to_fix)} high severity")

    if a.get("stopAfter") == "review":
        return {"done": done, "stoppedAfter": "review", "toFix": to_fix, "unfixed": unfixed}

    # 4. Fix: one agent per high-severity finding, in sequence.
    phase("Fix")
    for f in to_fix:
        fid = f["id"]
        scenario_line = f"Scenario: {f['scenario']}\n" if f.get("scenario") else ""
        r = await run_agent_safe(
            f"""{build_context()}

Fix this review finding, and only this one:
{f['file']}:{f['line']} {f['summary']}
{scenario_line}
1. If the problem is in the code, first a regression test that fails, then the fix.
   If it is an identifier in commit messages, rewrite them on the unpublished branch with `git filter-branch -f --msg-filter` on {a['base']}..HEAD.
2. `bun run typecheck` and `bun test` (all) must pass. One commit.
3. In {TASK_FILE}: `- [ ] {fid}` becomes `- [x] {fid}` with ` | <short sha>`.
If the problem is not real or you cannot fix it: `- [!] {fid}` with ` | <short reason>`, no commit, ok=false.

{RULES}""",
            schema=RESULT_SCHEMA,
            role=f"Fix {fid}",
            model="inherit",
        )
        if r and r.get("ok"):
            fixed.append({**f, "commit": r.get("commit", "")})
        else:
            unfixed.append({**f, "reason": (r and r.get("reason")) or "agent interrupted"})

    return {"done": done, "fixed": fixed, "unfixed": unfixed}


result = await main()
print(json.dumps(result, indent=2))
