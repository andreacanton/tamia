#!/usr/bin/env bash
# Put a branch on staging by hand, whatever the state of its pull request. Run it on your
# computer: the host does the work (scripts/staging-deploy.sh; README, "Staging").
#
#   scripts/staging.sh [--reset] [branch]     (default: the current branch)
#
#   --reset   start again from an empty database with the invented data
#
# It deploys what is pushed to origin, not the working tree.
#
# Environment (STAGING_HOST is also read from .env):
#   STAGING_HOST   SSH destination of the staging host   (required)
#   STAGING_DIR    clone on that host, relative to home  (default: tamia-staging)
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/.."
die() { echo "$*" >&2; exit 1; }

reset=""
branch=""
for arg in "$@"; do
  case "$arg" in
    --reset) reset="--reset" ;;
    -*) die "unknown option: $arg (usage: scripts/staging.sh [--reset] [branch])" ;;
    *) [[ -z "$branch" ]] || die "only one branch at a time"; branch="$arg" ;;
  esac
done

if [[ -z "${STAGING_HOST:-}" && -f .env ]]; then
  STAGING_HOST="$(sed -n 's/^STAGING_HOST=//p' .env | tail -n 1)"
fi
[[ -n "${STAGING_HOST:-}" ]] || die "STAGING_HOST is not set (environment or .env)"
dir="${STAGING_DIR:-tamia-staging}"
# It ends up in a command line on the host.
[[ "$dir" =~ ^[A-Za-z0-9][A-Za-z0-9._/-]*$ ]] || die "unsupported STAGING_DIR: $dir"
branch="${branch:-$(git symbolic-ref --quiet --short HEAD || true)}"
[[ -n "$branch" ]] || die "detached HEAD: name the branch to deploy"

pushed="$(git ls-remote origin "refs/heads/$branch" | cut -f1)"
[[ -n "$pushed" ]] || die "$branch is not on origin: push it first"
if local_commit="$(git rev-parse --quiet --verify "refs/heads/$branch")" && [[ "$local_commit" != "$pushed" ]]; then
  echo "note: your $branch differs from origin, deploying origin's ${pushed:0:7}" >&2
fi

echo "deploying $branch (${pushed:0:7})"
ssh -T "$STAGING_HOST" "$dir/scripts/staging-deploy.sh $pushed $reset"
