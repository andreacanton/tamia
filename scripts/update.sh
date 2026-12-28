#!/usr/bin/env bash
# Unattended update of a Tamia deployment: fast-forward the git clone (this script and
# docker-compose.yml), pull the pre-built image from GHCR and, only if the commit or the
# image differs from the last ones applied (or the image from the running container),
# bring the container up to date. Run by tamia-update.service, which the CI deploy job starts; prints commits, image
# IDs, paths and outcomes only (never database content).
#
# Environment (optional, usually from .env.update):
#   DATA_DIR        host data folder                 (default: DATA_DIR in .env, else ./data)
#   HEALTH_TRIES    health checks, 5 s apart         (default: 24, past several 30 s probes)
#   TAMIA_IMAGE     image reference to pull          (default: TAMIA_IMAGE in .env, else ghcr.io/andreacanton/tamia:latest)
# What counts as "up to date" is the image ID and commit recorded in
# $DATA_DIR/.update-applied after the last healthy update matching the pulled ones, and
# the running container matching the image, so a run that failed halfway is retried on
# the next one. A commit that changes neither the image nor docker-compose.yml does not
# restart the container: `docker compose up` leaves it as it is.
# A change to this script takes effect from the next run.
# The clone must be clean: a local edit to a tracked file can make the git pull fail,
# and then nothing is updated.
# After a healthy update the images it replaced are removed (see remove_replaced_images).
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

# Each pull moves the tag to the new image and leaves the old one untagged. Remove the
# untagged images built from the same repository as the deployed one, told by the source
# label CI adds: other projects' images and tagged ones (a pinned sha-...) are not touched.
# GHCR still has them for a rollback. No --force: Docker refuses to remove an image in use.
remove_replaced_images() {
  local deployed="$1" label="org.opencontainers.image.source" source ids id removed=0 failed=0
  source="$(docker image inspect --format "{{index .Config.Labels \"$label\"}}" "$deployed")" || return 1
  # A locally built image has no label: there is no safe way to tell its old versions.
  [[ -n "$source" && "$source" != "<no value>" ]] || return 0
  ids="$(docker image ls --quiet --no-trunc --filter dangling=true --filter "label=$label=$source")" || return 1
  for id in $ids; do
    [[ "$id" == "$deployed" ]] && continue
    if docker image rm "$id" >/dev/null; then removed=$((removed + 1)); else failed=1; fi
  done
  if ((removed > 0)); then echo "removed $removed replaced image(s)"; fi
  return "$failed"
}

applied_file="$DATA_DIR/.update-applied"
# The deployment tracks main. A clone left on another branch would stop updating for good
# once that branch is deleted from the remote: go back to main instead.
branch="$(git symbolic-ref --quiet --short HEAD || true)"
if [[ "$branch" != "main" ]]; then
  echo "clone on ${branch:-a detached HEAD}, switching back to main"
  git checkout --quiet main
fi
# Named explicitly, so the branch's upstream configuration does not matter.
git pull --ff-only --quiet origin main
commit="$(git rev-parse HEAD)"

docker compose pull --quiet >/dev/null
image_id="$(docker image inspect --format '{{.Id}}' "$image")"

cid="$(docker compose ps -q tamia)"
running_id=""
if [[ -n "$cid" ]]; then
  running_id="$(docker inspect --format '{{.Image}}' "$cid" 2>/dev/null || true)"
fi
# "<image ID> <commit>"; a record written before commits were tracked has the image only.
applied="$(cat "$applied_file" 2>/dev/null || true)"

if [[ "$applied" == "$image_id $commit" && "$running_id" == "$image_id" ]]; then
  echo "up to date: image $image_id commit $commit"
  exit 0
fi

echo "updating: ${applied:-none} -> $image_id $commit"
docker compose up -d --no-build >/dev/null

cid="$(docker compose ps -q tamia)"
health=""
for ((i = 1; i <= HEALTH_TRIES; i++)); do
  health="$(docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}' "$cid")"
  if [[ "$health" == "healthy" ]]; then
    mkdir -p "$DATA_DIR"
    echo "$image_id $commit" > "$applied_file"
    echo "update done: container healthy (image $image_id commit $commit)"
    # Best effort: the update is already done, so a failed cleanup does not fail the run.
    remove_replaced_images "$image_id" || echo "warning: could not remove every replaced image" >&2
    exit 0
  fi
  ((i < HEALTH_TRIES)) && sleep 5
done
echo "update failed: container not healthy (last status: ${health:-unknown})" >&2
exit 1
