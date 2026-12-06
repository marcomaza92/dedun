# Gate Watcher — Dedun override

Extends `~/.claude/skills/gate-watcher-generic.md`. Read the generic first; this file adds only Dedun-specific configuration.

## Implementation

- Run: `python3 .docs/gate-watcher.py --once` (one cycle) or without `--once` to poll every 5 minutes
- Config: `.docs/gate-watcher-config.json`. Key → issue map is generated from issue titles

## Arming

With `"armed": false` (the default) or `--dry-run`, the watcher writes nothing to Linear, spawns nothing and saves no state. Only the owner sets `"armed": true`. Armed, it spawns `claude -p` agents with `--dangerously-skip-permissions`.

## Linear

Workspace linear.app/dedun · team `Dedun` (`DED`) · team id `eeb52c88-dec8-48ac-99cb-cc373192d8be`. Use the GraphQL API with `LINEAR_API_KEY`, never an MCP server.

## Checklists

A design unit unlocks its dev issue only when both the Accessibility and Manual review checklists on the latest review comment are fully ticked.
