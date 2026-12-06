# AGENTS.md — Dedun

Plugs the global generic skills (`~/.claude/skills/`) into this project. Files in `.claude/skills/` override them.

## Project

- **Name**: Dedun, a shopping assistant (Dino and Carrefour, Córdoba)
- **Repo**: github.com/marcomaza92/dedun (**public**: never commit secrets or personal data)
- **Stack**: Next.js 15 (App Router) · React 19 · TypeScript · CSS Modules · Supabase (planned) · Vercel (planned)
- **Package manager**: pnpm
- **No Tailwind. No inline styles.**
- **Design tool**: Pencil, single file `designs/dedun.pen`
- **Language**: interface copy in Spanish (Argentina, voseo) for now; code, comments, commits and docs in English; i18n later

## Code layout

- Routes live in `app/(main-layout)/<route>/`
- A route's own code sits beside it in `_components/` and `_lib/`
- Each component has its own CSS Module

## Issue tracker

- **Tool**: Linear · **Workspace**: linear.app/dedun · **Team**: `Dedun` (`DED`)
- **Project**: [Dedun](https://linear.app/dedun/project/dedun-f0e564f809f3)
- **Status flow**: `Backlog → Todo → In Progress → In Review → Done`
- **Max priority**: High (2)
- **Access**: GraphQL API with `LINEAR_API_KEY` from `.env` (gitignored; see `.env.example`)

## Issue prefix map

| Prefix | Role |
|---|---|
| `[G-XX]` | Gate 0 approvals (owner) |
| `[DS-XX]`, `[D-XX]` | design-agent |
| `[I-XX]` | TL |
| `[DEV-XX]`, `[BUG-XX]` | FE |
| `[Q-XX]` | QA |

PR titles use the Linear identifier: `[DED-XX] type(scope): description`.

## Agent → skill mapping

| Role | Generic skill | Project override |
|---|---|---|
| PO | `~/.claude/skills/po-agent-generic.md` | `.claude/skills/po-agent.md` |
| TL | `~/.claude/skills/tl-agent-generic.md` | `.claude/skills/tl-agent.md` |
| FE | `~/.claude/skills/fe-agent-generic.md` | `.claude/skills/fe-agent.md` |
| QA | `~/.claude/skills/qa-agent-generic.md` | `.claude/skills/qa-agent.md` |
| design-agent | `~/.claude/skills/design-agent-generic.md` | `.claude/skills/design-agent.md` |
| gate-watcher | `~/.claude/skills/gate-watcher-generic.md` | `.claude/skills/gate-watcher.md` |

## Gates

- **Gate 0**: `G-01`–`G-04` Done → design starts with `DS-01`; infra and QA setup unlock through their blockers
- **Gate 1** (per `D-XX`): design approved with both checklists ticked → its `DEV-XX` unlocks
- **Gate 2**: `Q-09` full regression Done → `DEV-14` release

## Orchestration

- `python3 .docs/gate-watcher.py --once` — one cycle; **not armed** until the config says so
- `python3 .docs/session-start.py` — where things stand
- Summon phrase: "summon the team" (needs the local hook)

## Docs (Linear)

- [Roadmap](https://linear.app/dedun/document/roadmap-53abca24b262)
- [Annoy Log](https://linear.app/dedun/document/annoy-log-5e17c1dfa856)
- [PA: Dedun](https://linear.app/dedun/document/pa-dedun-37b6c0c5ea9f)
- [PTS: Shopping assistant](https://linear.app/dedun/document/pts-shopping-assistant-a60875787e6a)

## Autonomous mode (v0.0.1 run)

For the v0.0.1 run the owner has pre-approved everything. Do **not** ask the owner questions and do not wait for an answer in Linear.

- When something is unclear, pick the simplest option that fits `.prds/0001-shopping-assistant/PLAN.md`, write one row in `DECISIONS.md`, and continue.
- Put the decision in your PR description too, under "Assumptions".
- The owner's session reviews, ticks checklists, merges PRs and applies migrations. You still open a PR for your own work, link it to the Linear issue, and stop. You never merge or approve your own work.
- The interface is Spanish (Argentina, voseo). Sign-in is Google only.
- If you are truly blocked (a missing secret, or a service that is down), say exactly what is missing in a Linear comment and finish the rest of the issue.

## Current state (2026-12-06)

Phase 0. Pipeline and issues created; Gate 0 awaits approval. No shopping-assistant feature is implemented beyond the migrated calculator.
