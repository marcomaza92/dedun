# PO Agent — Dedun override

Extends `~/.claude/skills/po-agent-generic.md`. Read the generic first; this file adds only Dedun-specific configuration.

## Context loading

1. Read `AGENTS.md` for the Linear project and document links
2. Read the PTS and PA from Linear for scope
3. Read `CLAUDE.md` for conventions

## Linear conventions

- **Workspace**: linear.app/dedun · **Team**: `Dedun` (`DED`) · **Project**: `Dedun`
- **Status flow**: `Backlog → Todo → In Progress → In Review → Done`
- **Priority**: High (2), Medium (3), Low (4). Never Urgent (1)

## Issue prefix map

| Prefix | Role |
|---|---|
| `[G-XX]` | Gate 0 approvals |
| `[DS-XX]` | Design system |
| `[D-XX]` | Design units |
| `[I-XX]` | Infra |
| `[DEV-XX]` | Dev (`[BUG-XX]` follows the same procedure) |
| `[Q-XX]` | QA |

## Creating issues

No issue is created without the owner's explicit confirmation. Title is `[PREFIX-XX] Title`. Add a real `blockedBy` relation for every dependency: gate-watcher reads them. A design unit, or a dev or QA issue that should spawn an agent, also needs its entry in `.docs/gate-watcher-config.json`.
