#!/usr/bin/env bash
# Run tamia-update.service now and wait for its outcome: the exit code is the update's.
# This is the only command the CI deploy key may run (forced command in
# ~/.ssh/authorized_keys, see README "Deploy from the pipeline"): it takes no input and
# ignores the command the client asked for.
set -euo pipefail

# The user manager's socket; not always set in a non-interactive SSH session.
export XDG_RUNTIME_DIR="${XDG_RUNTIME_DIR:-/run/user/$(id -u)}"
unit=tamia-update.service

# Starting a unit that is already running only joins that run, which may have pulled
# before the new image was published: let it end, whatever its outcome, then run again.
if [[ "$(systemctl --user show --property=ActiveState --value "$unit")" == "activating" ]]; then
  systemctl --user start "$unit" || true
fi
if systemctl --user start "$unit"; then
  echo "update done"
else
  echo "update failed: see journalctl --user -u tamia-update on the host" >&2
  exit 1
fi
