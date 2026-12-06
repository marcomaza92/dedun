#!/usr/bin/env bash
# After `gh pr merge`, bring local staging up to date.
# Never switches the branch checked out in this directory: if it is staging,
# fast-forward it; otherwise fast-forward the local staging ref in place.
input=$(cat)
cmd=$(echo "$input" | jq -r '.tool_input.command // empty')
echo "$cmd" | grep -qE '(^|[;&|[:space:]])gh pr merge([[:space:]]|$)' || exit 0

cd "${CLAUDE_PROJECT_DIR:-$PWD}" || exit 0
git fetch --prune origin || exit 0
git rev-parse --verify -q origin/staging >/dev/null || exit 0

if [ "$(git branch --show-current)" = "staging" ]; then
  git pull --ff-only origin staging
else
  # Fails harmlessly if staging is checked out in a worktree or has diverged.
  git fetch origin staging:staging 2>/dev/null || echo "staging not fast-forwarded (checked out elsewhere or diverged)"
fi
exit 0
