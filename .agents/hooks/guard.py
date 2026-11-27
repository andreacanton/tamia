#!/usr/bin/env python3
"""Antigravity PreToolUse guardrail for Tamia.

Enforces three rules from AGENTS.md / CONTRIBUTING.md:
1. Never commit or push directly to `main`.
2. Never stage `data/` or dump real Keep export JSON files.
3. Ask before adding new dependencies (`bun add`).
"""

import json
import re
import subprocess
import sys


def respond(decision: str, reason: str = "") -> None:
    payload = {"decision": decision}
    if reason:
        payload["reason"] = reason
    print(json.dumps(payload))
    sys.exit(0)


def current_branch(cwd: str) -> str:
    try:
        out = subprocess.check_output(
            ["git", "-C", cwd, "rev-parse", "--abbrev-ref", "HEAD"],
            stderr=subprocess.DEVNULL,
            text=True,
            timeout=5,
        )
        return out.strip()
    except Exception:
        return ""


def main() -> None:
    try:
        data = json.load(sys.stdin)
    except Exception:
        respond("allow")

    tool_call = data.get("toolCall") or {}
    if tool_call.get("name") != "run_command":
        respond("allow")

    cmd = (tool_call.get("args") or {}).get("CommandLine") or ""
    cwd = data.get("cwd") or "."

    # 1. Block committing or pushing directly to main.
    if re.search(r"\bgit\b[^;&|\n]*\bcommit\b", cmd):
        if current_branch(cwd) == "main":
            respond(
                "deny",
                "CONTRIBUTING.md forbids committing directly to main. Create a kebab-case branch first.",
            )

    if re.search(r"\bgit\b[^;&|\n]*\bpush\b", cmd):
        push_targets_main = bool(
            re.search(r"\bgit\b[^;&|\n]*\bpush\b[^;&|\n]*(?:\smain(?:\s|$)|:main(?:\s|$))", cmd)
        )
        if push_targets_main or current_branch(cwd) == "main":
            respond(
                "deny",
                "CONTRIBUTING.md forbids pushing directly to main. Push a feature branch and open a PR instead.",
            )

    # 2. Privacy guardrail: never stage data/ or dump Keep export JSON files.
    if re.search(r"\bgit\b[^;&|\n]*\badd\b[^;&|\n]*(?:^|\s)\.?/?data(?:/|\s|$)", cmd):
        respond(
            "deny",
            "AGENTS.md privacy rule: real data under data/ must stay out of git.",
        )

    is_import_script = bool(re.search(r"\bbun\s+(?:run\s+)?(?:import|server/src/import/)", cmd))
    if not is_import_script and re.search(
        r"\b(?:cat|head|tail|less|more|grep|rg|jq|sed|awk|bat)\b[^;&|\n]*\bdata/[^\s;&|\n]*\.json\b",
        cmd,
    ):
        respond(
            "deny",
            "AGENTS.md privacy rule: do not print Keep export JSON files under data/; use `bun run import` which prints counts only.",
        )

    # 3. Dependency policy: require confirmation before adding dependencies.
    if re.search(r"\b(?:bun|npm|pnpm|yarn)\s+(?:add|install\s+[^-\s])", cmd):
        respond(
            "ask",
            "AGENTS.md dependency policy: do not add new dependencies without explicit user approval.",
        )

    respond("allow")


if __name__ == "__main__":
    main()
