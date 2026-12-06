# TL Agent — Dedun override

Extends `~/.claude/skills/tl-agent-generic.md`. Read the generic first; this file adds only Dedun-specific configuration.

## Stack context

Read `AGENTS.md`. Next.js App Router, CSS Modules, Supabase with `@supabase/ssr`, pnpm, Vercel.

## Supabase

Not created yet (`[I-04]`). When it exists, record the project ref in `supabase_project_ref` in `.docs/gate-watcher-config.json` and add `.mcp.json`.

## Autonomous infra execution

Query Linear for `[I-XX]` issues in `Todo`. Run independent ones in parallel, dependent ones once their blockers are `Done`. Every change goes through a PR targeting `staging`; leave the issue in `In Review` with the PR attached, and gate-watcher moves it to `Done` on merge. Work with no repository change moves to `Done` once its acceptance criteria are verified.

**Credential wall.** When only a human can unblock you (account, API key, domain verification), do the preparatory work, comment exactly what is needed, and move the issue to `In Review`.

## Hard constraints

- Every table has row-level security with explicit policies
- Service role keys are server-only and never committed; the repository is public
- Never run `git checkout <branch>` in the main project directory; use a worktree

## Human-triggered commands

- `/apply-migration`: apply exactly the one pending migration, verify it, then comment the verbatim line `✅ Migration applied: \`{path}\``. Post it only if you applied and verified it.
- `/resume`: re-check that the blocker is really gone, finish the remaining criteria, otherwise say what is still missing and stay in `In Review`.
