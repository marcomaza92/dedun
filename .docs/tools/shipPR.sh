#!/bin/bash
# usage: shipPR.sh <pr-number>  -- rebase on staging (auto-resolve DECISIONS.md), wait for CI, rebase-merge
set -u
N=$1; cd "$(git rev-parse --show-toplevel)" || exit 1
B=$(gh pr view $N --json headRefName --jq .headRefName); git fetch -q origin
W=.worktrees/ship$N; git worktree remove --force $W 2>/dev/null; git branch -D ship$N -q 2>/dev/null
git worktree add -q $W -b ship$N origin/$B || exit 1
cd $W
if ! git rebase origin/staging >/dev/null 2>&1; then
  for i in 1 2 3 4 5 6; do
    U=$(git diff --name-only --diff-filter=U)
    [ -z "$U" ] && break
    if [ "$U" != "DECISIONS.md" ]; then echo "UNRESOLVED CONFLICT: $U"; git rebase --abort; cd ../..; git worktree remove --force $W; exit 2; fi
    sed -i '' -E '/^(<<<<<<<|=======|>>>>>>>)/d' DECISIONS.md; git add DECISIONS.md
    GIT_EDITOR=true git rebase --continue >/dev/null 2>&1 && break
  done
fi
git push -q --force-with-lease origin HEAD:$B 2>&1 | tail -1
cd ../..; git worktree remove --force $W; git branch -D ship$N -q
sleep 20
until ! gh pr checks $N 2>&1 | grep -qE "pending|queued|in_progress"; do sleep 8; done
gh pr checks $N 2>&1 | awk '{print $1,$2}' | tr '\n' ';'; echo
if gh pr checks $N 2>&1 | grep -qE "[[:space:]]fail[[:space:]]"; then echo "CI FAILED on #$N"; exit 3; fi
gh pr merge $N --rebase 2>&1 | tail -1; gh pr view $N --json state --jq '"#'$N' \(.state)"'
