#!/usr/bin/env bash
# Unattended update of a Tamia deployment: fast-forward the git clone to origin/main
# and, only if the commit differs from the last one applied, build the image on this
# machine and recreate the container. Meant for a systemd user timer; prints commits,
# paths and outcomes only (never database content).
#
# Environment (optional, usually from .env.update):
#   DATA_DIR        host data folder                 (default: DATA_DIR in .env, else ./data)
#   HEALTH_TRIES    health checks, 5 s apart         (default: 24, past several 30 s probes)
# What counts as "up to date" is the commit recorded in $DATA_DIR/.update-applied after
# the last healthy update, so a run that failed halfway is retried on the next one.
# The clone must be clean: a local edit to a tracked file makes the fast-forward fail.
set -euo pipefail
# No strict umask here: git checks out the files the image is built from, and they must
# stay readable by the container's user.

script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$script_dir/.."

HEALTH_TRIES="${HEALTH_TRIES:-24}"
[[ "$HEALTH_TRIES" =~ ^[1-9][0-9]*$ ]] || { echo "HEALTH_TRIES must be a positive integer" >&2; exit 1; }
# Same data folder as the container: compose reads DATA_DIR from .env, and an exported
# value would override it, so only read it here.
if [[ -z "${DATA_DIR:-}" && -f .env ]]; then
  DATA_DIR="$(sed -n 's/^DATA_DIR=//p' .env | tail -n 1)"
fi
DATA_DIR="${DATA_DIR:-./data}"

applied_file="$DATA_DIR/.update-applied"
git fetch --quiet origin
git merge --ff-only --quiet origin/main
commit="$(git rev-parse HEAD)"
commit_applied="$(cat "$applied_file" 2>/dev/null || true)"

if [[ "$commit_applied" == "$commit" ]]; then
  echo "up to date: commit $commit"
  exit 0
fi

echo "updating: commit ${commit_applied:-none} -> $commit"
docker compose up -d --build >/dev/null

cid="$(docker compose ps -q tamia)"
health=""
for ((i = 1; i <= HEALTH_TRIES; i++)); do
  health="$(docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}' "$cid")"
  if [[ "$health" == "healthy" ]]; then
    mkdir -p "$DATA_DIR"
    echo "$commit" > "$applied_file"
    echo "update done: container healthy (commit $commit)"
    exit 0
  fi
  ((i < HEALTH_TRIES)) && sleep 5
done
echo "update failed: container not healthy (last status: ${health:-unknown})" >&2
exit 1
