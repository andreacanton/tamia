#!/usr/bin/env bash
# Put a branch on the staging deployment, in place of whatever is there. Run it on your
# computer; it builds the image on the staging host, over SSH (README, "Staging").
#
#   scripts/staging.sh [--reset] [branch]     (default: the current branch)
#
#   --reset   start again from an empty database with the invented data. Needed after a
#             branch with more migrations than this one: the server refuses to start.
#
# It deploys what is pushed to origin, not the working tree. If the build fails, the
# version that was running stays up.
#
# Environment (STAGING_HOST is also read from .env):
#   STAGING_HOST   SSH destination of the staging host   (required)
#   STAGING_DIR    clone on that host, relative to home  (default: tamia-staging)
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/.."
die() { echo "$*" >&2; exit 1; }

reset=no
branch=""
for arg in "$@"; do
  case "$arg" in
    --reset) reset=yes ;;
    -*) die "unknown option: $arg (usage: scripts/staging.sh [--reset] [branch])" ;;
    *) [[ -z "$branch" ]] || die "only one branch at a time"; branch="$arg" ;;
  esac
done

if [[ -z "${STAGING_HOST:-}" && -f .env ]]; then
  STAGING_HOST="$(sed -n 's/^STAGING_HOST=//p' .env | tail -n 1)"
fi
[[ -n "${STAGING_HOST:-}" ]] || die "STAGING_HOST is not set (environment or .env)"
dir="${STAGING_DIR:-tamia-staging}"
branch="${branch:-$(git symbolic-ref --quiet --short HEAD || true)}"
[[ -n "$branch" ]] || die "detached HEAD: name the branch to deploy"
# Both end up in a command line on the host.
[[ "$branch" =~ ^[A-Za-z0-9][A-Za-z0-9._/-]*$ ]] || die "unsupported branch name: $branch"
[[ "$dir" =~ ^[A-Za-z0-9][A-Za-z0-9._/-]*$ ]] || die "unsupported STAGING_DIR: $dir"

pushed="$(git ls-remote origin "refs/heads/$branch" | cut -f1)"
[[ -n "$pushed" ]] || die "$branch is not on origin: push it first"
if local_commit="$(git rev-parse --quiet --verify "refs/heads/$branch")" && [[ "$local_commit" != "$pushed" ]]; then
  echo "note: your $branch differs from origin, deploying origin's ${pushed:0:7}" >&2
fi

echo "deploying $branch (${pushed:0:7}) to staging"
ssh -T "$STAGING_HOST" "bash -s -- '$dir' '$pushed' '$reset'" <<'REMOTE'
set -euo pipefail
cd "$HOME/$1"
commit="$2"
reset="$3"

# Two deploys at once would mix their images.
exec 9> .git/staging.lock
flock -n 9 || { echo "another staging deploy is running" >&2; exit 1; }

# Refuse to work in a folder that is not a staging one: production has the same layout.
setting() { sed -n "s/^$1=//p" .env | tail -n 1; }
image="$(setting TAMIA_IMAGE)"
port="$(setting PORT)"
data="$(setting DATA_DIR)"
[[ "$image" == "tamia:staging" ]] || { echo "$PWD/.env must set TAMIA_IMAGE=tamia:staging" >&2; exit 1; }
[[ -n "$port" && "$port" != 3200 ]] || { echo "$PWD/.env must set a PORT other than 3200" >&2; exit 1; }
[[ -z "$data" || "$data" == "./data" ]] || { echo "$PWD/.env must leave DATA_DIR at ./data" >&2; exit 1; }

git fetch --quiet origin "$commit"
git checkout --quiet --detach "$commit"
# The container's user (uid 1000) must own it: Docker would create it as root.
mkdir -p data

old="$(docker image inspect --format '{{.Id}}' "$image" 2>/dev/null || true)"
echo "building the image"
nice docker build --quiet --tag "$image" . </dev/null >/dev/null

if [[ "$reset" == yes ]]; then
  echo "removing the staging database"
  docker compose --progress quiet down </dev/null
  rm -f data/tamia.db data/tamia.db-wal data/tamia.db-shm
fi
docker compose --progress quiet up -d --no-build </dev/null

ready=no
for ((i = 0; i < 40; i++)); do
  if curl --silent --fail --max-time 2 --output /dev/null "http://127.0.0.1:$port/"; then ready=yes; break; fi
  sleep 0.5
done
if [[ "$ready" == no ]]; then
  docker compose logs --tail 15 tamia >&2 </dev/null
  echo "staging did not start; if the database is newer than the branch, run again with --reset" >&2
  exit 1
fi

new="$(docker image inspect --format '{{.Id}}' "$image")"
# Some Docker image stores drop it by themselves once nothing uses it.
if [[ -n "$old" && "$old" != "$new" ]] && docker image inspect "$old" >/dev/null 2>&1; then
  docker image rm "$old" >/dev/null || echo "warning: could not remove the replaced image" >&2
fi
REMOTE

# It writes only to an empty log, so data typed in staging survives the next deploy.
ssh -T "$STAGING_HOST" "cd '$dir' && docker compose exec -T tamia bun run -" < scripts/staging-seed.ts
echo "staging is on $branch (${pushed:0:7})"
