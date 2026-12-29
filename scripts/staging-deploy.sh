#!/usr/bin/env bash
# On the staging host: build a commit of this repository and run it as staging, in place
# of whatever is there. Started by scripts/staging.sh and by the CI staging key, whose
# forced command this is: then the arguments are the command the client asked for.
#
#   staging-deploy.sh <full commit hash> [--reset]
#
#   --reset   start again from an empty database with the invented data; done anyway when
#             the database has more migrations than the commit
#
# Only the image comes from the commit. This script, docker-compose.staging.yml and the
# seed come from main, so a branch cannot choose what the host mounts or exposes.
# A change to this script takes effect from the next run.
set -euo pipefail
die() { echo "$*" >&2; exit 1; }

if (($# == 0)); then read -r -a args <<< "${SSH_ORIGINAL_COMMAND:-}"; else args=("$@"); fi
commit="${args[0]:-}"
reset="${args[1]:-}"
[[ "$commit" =~ ^[0-9a-f]{40}$ ]] || die "a full commit hash is required"
[[ (-z "$reset" || "$reset" == "--reset") && ${#args[@]} -le 2 ]] || die "unknown arguments after the commit"

cd "$(dirname "${BASH_SOURCE[0]}")/.."
image=tamia:staging
data=data/staging
url=http://127.0.0.1:3201/
compose() { docker compose --progress quiet -f docker-compose.staging.yml "$@" </dev/null; }

# One deploy at a time: a second one waits for the first.
exec 9> .git/staging.lock
flock -w 600 9 || die "another staging deploy is still running"

git fetch --quiet --prune origin '+refs/heads/*:refs/remotes/origin/*'
# GitHub also serves commits of forks by hash: accept only what is on a branch here.
[[ -n "$(git for-each-ref --count=1 --contains "$commit" refs/remotes/origin 2>/dev/null)" ]] ||
  die "${commit:0:7} is on no branch of origin"
git checkout --quiet --detach origin/main

echo "building ${commit:0:7}"
old="$(docker image inspect --format '{{.Id}}' "$image" 2>/dev/null || true)"
# The build context is the commit's tracked files; if the build fails, staging stays as it was.
git archive --format=tar "$commit" | nice docker build --quiet --tag "$image" - >/dev/null

start() {
  # The containers' user (uid 1000) must own it: Docker would create it as root.
  mkdir -p "$data"
  compose up -d --no-build --force-recreate --remove-orphans
  local i
  for ((i = 0; i < ${START_TRIES:-40}; i++)); do
    if curl --silent --fail --max-time 2 --output /dev/null "$url"; then return 0; fi
    sleep 0.5
  done
  return 1
}
empty() {
  echo "starting again from an empty database: clear the site's data on your devices too"
  compose down
  rm -f "$data/tamia.db" "$data/tamia.db-wal" "$data/tamia.db-shm"
}

if [[ "$reset" == "--reset" ]]; then empty; fi
if ! start; then
  logs="$(compose logs --no-color --tail 20 tamia 2>&1 || true)"
  # The message of `migrate` in server/src/db/migrate.ts.
  if [[ "$logs" == *"newer than the"*"known migrations"* ]]; then
    empty
    start || die "staging did not start, even from an empty database"
  else
    printf '%s\n' "$logs" >&2
    die "staging did not start"
  fi
fi

# It writes only to an empty log, so what was typed in staging survives the next deploy.
docker compose -f docker-compose.staging.yml exec -T tamia bun run - < scripts/staging-seed.ts

new="$(docker image inspect --format '{{.Id}}' "$image")"
# Some Docker image stores drop it by themselves once nothing uses it.
if [[ -n "$old" && "$old" != "$new" ]] && docker image inspect "$old" >/dev/null 2>&1; then
  docker image rm "$old" >/dev/null || echo "warning: could not remove the replaced image" >&2
fi
echo "staging is on ${commit:0:7}"
