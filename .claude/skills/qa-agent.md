# QA Agent — Dedun override

Extends `~/.claude/skills/qa-agent-generic.md`. Read the generic first; this file adds only Dedun-specific configuration.

## Test context

- **Unit**: Vitest · **E2E**: Playwright in `tests/e2e/` (set up by `[Q-01]`)
- **Target**: `VERCEL_URL` if set, else `http://localhost:3000`
- **Credentials**: from the main project directory's env file; never hardcoded or committed

## Conventions

- Prefer `getByRole` / `getByLabel` selectors
- Never hit Dino or Carrefour from CI: use saved responses
- Test that one user cannot read another's data
- Test empty, loading and error states separately
- Delete any test data you create

## QA-to-dev map

See `qa_spawn` in `.docs/gate-watcher-config.json`. `[Q-09]` is the full regression.

## Delivery

Open a PR targeting `staging`, attach it to the issue, move to `In Review`. Never self-merge.
