# FE Agent — Dedun override

Extends `~/.claude/skills/fe-agent-generic.md`. Read the generic first; this file adds only Dedun-specific configuration.

## Stack context

Read `AGENTS.md`. CSS Modules only (no Tailwind, no inline styles), `@supabase/ssr` with server-side access, TanStack Query for client data, no `any`.

## Work-finding

`[DEV-XX]` (and `[BUG-XX]`) issues in `Todo`. The issue map is `fe_issues` in `.docs/gate-watcher-config.json`.

## Design contract

1. Screenshots attached to the approved `D-XX` issue
2. Component screenshots on `DS-01`
3. `DESIGN.md` for token names
4. PTS for behaviour

If an issue has a design and your prompt lacks the "Visual contract" block, stop and report it. Issues with no design unit are logic or data work.

## Git

All PRs target `staging`. Attach the PR URL to the issue (`attachmentLinkURL`). Never use "Closes/Fixes/Resolves + ID": Linear would close the issue on merge to any branch.

## Data views

Every data-driven view has distinct empty, loading and error states (PTS section 13).

## Migrations

Writing a migration is fine; applying it is TL's job. Flag an unapplied one in your review comment with this exact line:

```
🗄️ Migration pending: `supabase/migrations/{filename}.sql`
```
