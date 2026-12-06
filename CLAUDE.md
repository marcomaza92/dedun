# CLAUDE.md — Dedun working agreement

@AGENTS.md

## Posture

- Default to critical analysis. Verify before claiming. No sycophancy.
- Push back on premature optimization and scope creep.
- Test a premise before acting on it.

## Git workflow

- Every change goes through a PR. No direct commits to `main` or `staging`.
- New branches and worktrees start from fresh `origin/staging`. `main` only receives release promotions.
- Never `git checkout <branch>` in the main project directory while the pipeline is armed: use a worktree (`.worktrees/`). Pencil's live file is bound to that directory.
- After `gh pr merge`, a local hook (`.claude/hooks/sync-staging.sh`) fast-forwards `staging` without switching branches.
- Flow: branch → PR → `staging` → validate on the preview → PR → `main`.
- Conventional commits. Rebase merge, delete the branch (never `staging` or `main`).
- Shipping signals, owner only: `ready-to-merge` label, or a `/merge` or `/ship` PR comment. `/fix <prompt>` sends a PR back to an agent.

## Mid-cycle issues

No issue is created without the owner's confirmation. Add real `blockedBy` relations, and a config entry if an agent should be spawned for it.

## Design review commands (Linear comments on a design issue)

| Command | Effect |
|---|---|
| `/promote` | Attaches the latest screens and adds the review checklists |
| `/redesign` + prompt | Regenerates and re-submits |
| `/approve` | Needs all boxes ticked; opens the design PR |
| `/refresh` | Re-captures screens |

## Design spec

Never edit `DESIGN.md` directly: changes come from the design agent and the owner approves them.

## Known brittle tools

- The Pencil desktop app (`/Applications/Pen.app`) must be running with `designs/dedun.pen` open.
- Pencil `export_nodes`: one node per call.
- Linear `commentCreate` rejects a `bodyData` paragraph that ends in `hardBreak`.

## Session habits

- Update the Roadmap frontmatter at session end.
- Append to the Annoy Log when something slowed you down.
- Spawned-agent timing and cost: `.docs/agent-logs/usage.jsonl` (gitignored).
