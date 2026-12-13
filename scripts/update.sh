#!/usr/bin/env bash
# Unattended update of a Tamia deployment: pull the pre-built image from GHCR and,
# only if the image ID differs from the last one applied (or from the running
# container), recreate the container. Meant for a systemd user timer; prints image
# IDs, paths and outcomes only (never database content).
#
# Environment (optional, usually from .env.update):
#   DATA_DIR        host data folder                 (default: DATA_DIR in .env, else ./data)
#   HEALTH_TRIES    health checks, 5 s apart         (default: 24, past several 30 s probes)
#   TAMIA_IMAGE     image reference to pull          (default: TAMIA_IMAGE in .env, else ghcr.io/andreacanton/tamia:latest)
# What counts as "up to date" is the image ID recorded in $DATA_DIR/.update-applied
# after the last healthy update matching both the pulled image and the running
# container, so a run that failed halfway is retried on the next one.
set -euo pipefail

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

if [[ -z "${TAMIA_IMAGE:-}" && -f .env ]]; then
  TAMIA_IMAGE="$(sed -n 's/^TAMIA_IMAGE=//p' .env | tail -n 1)"
fi
image="${TAMIA_IMAGE:-ghcr.io/andreacanton/tamia:latest}"

applied_file="$DATA_DIR/.update-applied"
docker compose pull --quiet >/dev/null
image_id="$(docker image inspect --format '{{.Id}}' "$image")"

cid="$(docker compose ps -q tamia)"
running_id=""
if [[ -n "$cid" ]]; then
  running_id="$(docker inspect --format '{{.Image}}' "$cid" 2>/dev/null || true)"
fi
applied_id="$(cat "$applied_file" 2>/dev/null || true)"

if [[ "$applied_id" == "$image_id" && "$running_id" == "$image_id" ]]; then
  echo "up to date: image $image_id"
  exit 0
fi

echo "updating: image ${applied_id:-none} -> $image_id"
docker compose up -d --no-build >/dev/null

cid="$(docker compose ps -q tamia)"
health=""
for ((i = 1; i <= HEALTH_TRIES; i++)); do
  health="$(docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}' "$cid")"
  if [[ "$health" == "healthy" ]]; then
    mkdir -p "$DATA_DIR"
    echo "$image_id" > "$applied_file"
    echo "update done: container healthy (image $image_id)"
    exit 0
  fi
  ((i < HEALTH_TRIES)) && sleep 5
done
echo "update failed: container not healthy (last status: ${health:-unknown})" >&2
exit 1
