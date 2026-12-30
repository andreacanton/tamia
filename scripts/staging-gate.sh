#!/usr/bin/env bash
# Whether a pushed commit goes to staging by itself (.github/workflows/staging.yml).
# It does when the branch has an open pull request that is at this commit, is not a work
# in progress (a draft, or a title starting with WIP) and is linked to an issue: one it
# closes, or "Part of #n" for the parts of an epic.
# Prints the reason, and writes `deploy=true` or `deploy=false` to $GITHUB_OUTPUT.
#
#   staging-gate.sh <branch> <commit>     (needs gh with GH_TOKEN, and GITHUB_REPOSITORY)
set -euo pipefail
branch="$1"
commit="$2"
repo="$GITHUB_REPOSITORY"

answer() {
  echo "$2"
  echo "$2" >> "${GITHUB_STEP_SUMMARY:-/dev/null}"
  echo "deploy=$1" >> "${GITHUB_OUTPUT:-/dev/null}"
  exit 0
}

# gh matches the branch name in forks as well: keep the pull requests from this repository.
pr="$(gh pr list --repo "$repo" --head "$branch" --state open \
  --json number,title,body,isDraft,isCrossRepository,headRefOid,closingIssuesReferences \
  --jq '[.[] | select(.isCrossRepository | not)][0] // empty')"
[[ -n "$pr" ]] || answer false "Not deployed: the branch has no open pull request."
field() { jq -r "$1" <<< "$pr"; }
number="$(field .number)"

[[ "$(field .headRefOid)" == "$commit" ]] || answer false "Not deployed: #$number has a newer commit."
[[ "$(field .isDraft)" == false ]] || answer false "Not deployed: #$number is a draft."
if [[ "$(field '.title | test("^\\W*WIP\\b"; "i")')" == true ]]; then
  answer false "Not deployed: the title of #$number says WIP."
fi

issue="$(field '.closingIssuesReferences[0].number // empty')"
if [[ -z "$issue" ]]; then
  # GitHub links issues by keyword only when the base is main, and "Part of" never.
  for n in $(field '.body // "" | [scan("(?i)\\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?|part of):? #([0-9]+)")[0]] | unique | .[]'); do
    # A pull request is an issue too, for this API; a number that does not exist fails.
    if [[ "$(gh api "repos/$repo/issues/$n" --jq 'has("pull_request")' 2>/dev/null)" == false ]]; then
      issue="$n"
      break
    fi
  done
fi
[[ -n "$issue" ]] || answer false "Not deployed: #$number is not linked to an issue (\"Closes #n\" or \"Part of #n\")."
answer true "Deploying ${commit:0:7} of #$number, linked to issue #$issue."
