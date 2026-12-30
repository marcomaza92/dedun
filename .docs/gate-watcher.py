#!/usr/bin/env python3
"""
Gate Watcher — Dedun pipeline automation (ported from Yorokobu)
Polls Linear every 5 min, detects status transitions, propagates to downstream
issues, and auto-spawns the right agent the moment an issue becomes Todo.

Reads issue ID map from .docs/gate-watcher-map.json
Logs all actions to .docs/gate-watcher.log
Agent output logs go to .docs/agent-logs/<spawn-key>.log

Safety: unless "armed": true is set in gate-watcher-config.json (and --dry-run is
not passed), nothing is written to Linear, no agent is spawned and no state is
saved. The cycle only reports what it would do.
"""

from __future__ import annotations

import json
import os
import re
import subprocess
import sys
import urllib.parse
import urllib.request
import urllib.error
from datetime import datetime, timezone
from pathlib import Path

PROJECT_DIR    = Path(__file__).parent.parent
MAP_FILE       = Path(__file__).parent / "gate-watcher-map.json"
CONFIG_FILE    = Path(__file__).parent / "gate-watcher-config.json"
LOG_FILE       = Path(__file__).parent / "gate-watcher.log"
STATE_FILE     = Path(__file__).parent / "gate-watcher-state.json"
AGENT_LOGS     = Path(__file__).parent / "agent-logs"
SKILLS_DIR     = PROJECT_DIR / ".claude" / "skills"
PENDING_AGENTS = Path(__file__).parent / "pending-agents.json"
DESIGN_FILE    = PROJECT_DIR / "DESIGN.md"

# ── Sub-app config ────────────────────────────────────────────────────────────

def _load_config() -> dict:
    if not CONFIG_FILE.exists():
        print(f"ERROR: {CONFIG_FILE} not found — create it for the active sub-app")
        sys.exit(1)
    return json.loads(CONFIG_FILE.read_text())

cfg = _load_config()

DRY_RUN = "--dry-run" in sys.argv or not cfg.get("armed", False)

# ── Linear API ────────────────────────────────────────────────────────────────

def _load_linear_key() -> str:
    """Load LINEAR_API_KEY from env, .env.local or .env."""
    key = os.environ.get("LINEAR_API_KEY", "")
    for name in (".env.local", ".env"):
        env_file = PROJECT_DIR / name
        if key or not env_file.exists():
            continue
        for line in env_file.read_text().splitlines():
            if line.startswith("LINEAR_API_KEY="):
                key = line.split("=", 1)[1].strip()
                break
    return key

LINEAR_API_KEY = _load_linear_key()
LINEAR_URL     = "https://api.linear.app/graphql"

# Snippet injected into every spawned agent prompt — replaces mcp__linear-yorokobu__* usage.
# Agents read the key from .env.local and use curl for all Linear interactions.
LINEAR_API_SNIPPET = """
## Linear API

Do NOT use Linear MCP tools. Use curl against the Linear GraphQL API directly.

LINEAR_API_KEY is already set in your environment. Never print it or write it to a file.

Pattern for all queries/mutations:
  curl -s -X POST https://api.linear.app/graphql \\
    -H "Authorization: $LINEAR_API_KEY" \\
    -H "Content-Type: application/json" \\
    -d '{"query": "...", "variables": {...}}'

Key mutations:
- Post comment:    commentCreate(input: { issueId: $id, bodyData: $body })
- Update state:    issueUpdate(id: $id, input: { stateId: $s, priority: $p })
- Create issue:    issueCreate(input: { teamId: $t, projectId: $p, title: $title, description: $desc, stateId: $s, priority: 2 })
- Upload file:     fileUpload(contentType: $ct, filename: $fn, size: $sz) → uploadFile { uploadUrl assetUrl headers { key value } }
- Read issue:      issue(id: $id) { id identifier title description state { name id } }

Use the DED-XX identifier as the `id` field for issue lookups and mutations.

Right after opening a PR, link it to its issue (the pipeline needs this to mark the issue Done on merge):
  attachmentLinkURL(issueId: $issueUuid, url: $prUrl, title: "Pull request")
"""

PR_BODY_TEMPLATE = """\
### What does this PR do?
{what_it_does}

### What is changing?
{what_is_changing}

### How should it be tested manually?
{how_to_test}

**Expected result:** {expected_result}

### Which are the relevant tickets?
- {linear_id}

### Are there any related PRs?
{related_prs}

### Screenshots
{screenshots}

🤖 Generated with [Claude Code](https://claude.com/claude-code)"""

# Cache: state name → state UUID (populated on first set_status call)
_state_id_cache: dict[str, str] = {}


def _gql(query: str, variables: dict | None = None) -> dict:
    """Execute a Linear GraphQL request. Raises on HTTP/auth errors."""
    if DRY_RUN and query.lstrip().startswith("mutation"):
        log("  [dry-run] skipped a Linear write")
        return {"data": {}}
    payload = json.dumps({"query": query, "variables": variables or {}}).encode()
    req = urllib.request.Request(
        LINEAR_URL,
        data=payload,
        headers={"Authorization": LINEAR_API_KEY, "Content-Type": "application/json"},
    )
    with urllib.request.urlopen(req, timeout=30) as resp:
        return json.loads(resp.read())


def _get_state_id(state_name: str, team_id: str) -> str | None:
    """Return the Linear UUID for a state name within a team (cached)."""
    cache_key = f"{team_id}:{state_name}"
    if cache_key in _state_id_cache:
        return _state_id_cache[cache_key]
    data = _gql("""
        query($teamId: String!) {
          team(id: $teamId) { states { nodes { id name } } }
        }
    """, {"teamId": team_id})
    for node in data.get("data", {}).get("team", {}).get("states", {}).get("nodes", []):
        _state_id_cache[f"{team_id}:{node['name']}"] = node["id"]
    return _state_id_cache.get(cache_key)


# ── Logging ──────────────────────────────────────────────────────────────────

def log(msg: str):
    ts = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    line = f"[{ts}] {msg}"
    print(line)
    with open(LOG_FILE, "a") as f:
        f.write(line + "\n")


# ── Claude subprocess ─────────────────────────────────────────────────────────

def run_claude(prompt: str, timeout: int = 90) -> str:
    """Blocking claude -p call — used for Linear reads/writes."""
    result = subprocess.run(
        ["claude", "-p", prompt, "--output-format", "text"],
        capture_output=True, text=True, timeout=timeout,
        env={**os.environ, "CLAUDE_USAGE_SKIP": "1"},
    )
    return result.stdout.strip()


# ── Agent spawning ────────────────────────────────────────────────────────────

def read_skill(skill_name: str) -> str:
    f = SKILLS_DIR / f"{skill_name}.md"
    return f.read_text() if f.exists() else ""


# Role → MCP servers. Spawned agents get --strict-mcp-config with exactly this
# set — no Linear MCP (REST only, see LINEAR_API_SNIPPET), no account-wide
# Vercel/other connectors. Confirmed ~44% cheaper per spawn than the unscoped
# default (agentic-system-v2.md §2a). Roles not listed here (fe-agent,
# qa-agent, po-agent) get an empty server set — REST/CLI only.
ROLE_MCP_SERVERS: dict[str, dict] = {
    "design-agent": {
        "pencil": {
            "command": "/Applications/Pen.app/Contents/Resources/app.asar.unpacked/out/mcp-server-darwin-x64",
            "args": ["--app", "desktop", "--agent", "claudeCodeCLI"],
            "env": {},
            "type": "stdio",
        },
    },
}

if cfg.get("supabase_project_ref"):
    ROLE_MCP_SERVERS["tl-agent"] = {
        "supabase": {
            "type": "http",
            "url": f"https://mcp.supabase.com/mcp?project_ref={cfg['supabase_project_ref']}",
        },
    }

MCP_CONFIGS_DIR = Path(__file__).parent / "mcp-configs"


def _mcp_config_path_for(skill_name: str) -> Path:
    """Write (idempotently) and return the path to a role-scoped MCP config file."""
    MCP_CONFIGS_DIR.mkdir(exist_ok=True)
    servers = ROLE_MCP_SERVERS.get(skill_name, {})
    path = MCP_CONFIGS_DIR / f"{skill_name}.json"
    path.write_text(json.dumps({"mcpServers": servers}, indent=2))
    return path


# Terminal state each role's skill instructs it to reach on success — used
# to tell "finished successfully" apart from "exited without doing the
# work" (e.g. paused on a judgment call it had no way to get answered).
# tl-agent is absent: release/gate0/staging-deploy spawns aren't tied to
# one issue's state cleanly and stay high-touch/manual by design.
SPAWN_EXPECTED_STATE = {
    "design-agent": "In Review",
    "fe-agent": "In Review",
    # QA now stops at In Review (opens a PR, waits for human merge) instead of
    # self-approving straight to Done — matches fe-agent/design-agent and the
    # never-self-approve rule. propagate_merged_prs() picks up the Done
    # transition automatically once the PR merges, same mechanism already
    # used for design/dev PRs — no new code needed for that part.
    "qa-agent": "In Review",
}


WORKTREES_DIR = PROJECT_DIR / ".worktrees"


def _worktree_dir(spawn_key: str) -> Path:
    """Deterministic isolated-worktree path for a given spawn_key — computed
    the same way whether called from a prompt-builder (to reference the path
    in the agent's own instructions, before the worktree exists) or from
    spawn_agent() (to actually create it). Deterministic on spawn_key alone
    so callers never need worktree creation to happen before prompt text is
    built."""
    return WORKTREES_DIR / spawn_key


def _create_worktree(spawn_key: str, base_branch: str = "staging") -> Path | None:
    """Create an isolated git worktree for this spawn's git operations, on a
    fresh throwaway branch off base_branch — so checkout/commit/push here
    can never collide with (or be silently reset by) an unrelated checkout
    happening in the shared main working directory (PROJECT_DIR).

    Confirmed necessary 2026-07-24 (YOR-216/BUG-23): a design-agent /approve
    spawn's `git checkout staging` in the shared main directory reset
    designs/dedun.pen mid-session, discarding uncommitted work; the same
    batch of design work then had to be redone from scratch, producing a
    duplicated 12-commit block once it landed a second time. Same underlying
    mechanism as YOR-191/I-79's runtime-state-file incident, just on a real
    tracked file that can't be gitignored away — PROJECT_DIR must never be
    checked out to a different branch by anyone (spawns or the interactive
    session); it stays on staging permanently since Pencil's live document
    is bound to that fixed path.

    Idempotent — reuses an existing worktree for the same spawn_key (a
    resumed spawn). Returns None (caller falls back to PROJECT_DIR) if
    worktree setup itself fails, so a git hiccup here degrades to the old
    behavior rather than blocking the spawn entirely."""
    wt_dir = _worktree_dir(spawn_key)
    if wt_dir.exists():
        return wt_dir
    branch = f"spawn/{spawn_key}"
    try:
        WORKTREES_DIR.mkdir(exist_ok=True)
        subprocess.run(
            ["git", "fetch", "origin", base_branch],
            cwd=str(PROJECT_DIR), check=True, capture_output=True, timeout=30,
        )
        subprocess.run(
            ["git", "worktree", "add", str(wt_dir), "-b", branch, f"origin/{base_branch}"],
            cwd=str(PROJECT_DIR), check=True, capture_output=True, timeout=30,
        )
        return wt_dir
    except Exception as e:
        log(f"  ⚠️  worktree setup failed for {spawn_key} ({e}) — falling back to shared main directory")
        return None


def _remove_worktree(spawn_key: str):
    """Best-effort cleanup after a spawn finishes — removes both the
    worktree directory and its throwaway branch. Safe to call even if no
    worktree exists for this spawn_key (e.g. worktree setup itself failed
    and the spawn fell back to PROJECT_DIR)."""
    wt_dir = _worktree_dir(spawn_key)
    if not wt_dir.exists():
        return
    try:
        subprocess.run(
            ["git", "worktree", "remove", str(wt_dir), "--force"],
            cwd=str(PROJECT_DIR), check=True, capture_output=True, timeout=30,
        )
    except Exception as e:
        log(f"  ⚠️  failed to remove worktree dir for {spawn_key}: {e}")
    try:
        subprocess.run(
            ["git", "branch", "-D", f"spawn/{spawn_key}"],
            cwd=str(PROJECT_DIR), capture_output=True, timeout=10,
        )
    except Exception:
        pass


def _worktree_note(spawn_key: str) -> str:
    """Appended to a spawn's task_prompt when it runs in an isolated
    worktree, so the agent doesn't second-guess and `cd`/checkout its way
    back into the shared main directory (which would defeat the isolation
    this exists to provide)."""
    return f"""

## Working directory note

Your shell's actual working directory is an isolated git worktree
({_worktree_dir(spawn_key)}), already checked out on a fresh branch off
`staging` — this is a full checkout of the repo, not a partial one. Do all
file edits and git commands right here. Do NOT `cd` to the main project
directory ({PROJECT_DIR}) or run `git checkout staging`/`git pull` again —
that setup is already done for you, and repeating it would defeat the
isolation (and risk colliding with unrelated work happening in the shared
main directory)."""


def spawn_agent(
    skill_name: str,
    spawn_key: str,
    task_prompt: str,
    state: dict,
    linear_id: str | None = None,
    expected_state: str | None = None,
    ticket_key: str | None = None,
    prior_status: str | None = None,
    use_worktree: bool = False,
):
    """
    Autonomously spawn a claude -p session for the given agent task.
    Uses subprocess.Popen (non-blocking) so gate-watcher continues polling
    while the agent runs in the background.

    Falls back to pending-agents.json queue if the claude CLI is not found.
    spawn_key is tracked in state so each agent is spawned only once.

    use_worktree: run this spawn's shell in an isolated git worktree
    (_create_worktree) instead of the shared main directory (PROJECT_DIR).
    True for every spawn that does real git checkout/commit/push work —
    False (default) for spawns that only edit designs/dedun.pen live via
    Pencil MCP (which is bound to PROJECT_DIR's fixed path regardless of
    cwd, so isolation buys those spawns nothing) or that never touch git at
    all. See _create_worktree's docstring for why this exists (YOR-216).

    linear_id: the issue this spawn is working on. Used by
    reap_stale_spawns() to check whether it actually finished, and to post
    an escalation comment if it didn't. Pass None for spawns not tied to
    one issue's state (tl-agent releases, gate0 bootstrap) — those are
    excluded from outcome-checking entirely.

    expected_state: overrides SPAWN_EXPECTED_STATE's per-skill default —
    needed because the same skill can finish in different states depending
    on which task it's doing (e.g. a normal design spawn ends at "In
    Review", but a /approve spawn ends at "Done").

    ticket_key / prior_status: the internal key (e.g. "D-16") and the Linear
    status the issue was in immediately before this spawn flipped it (e.g.
    "In Review" before a set_status(..., "In Progress") call). If the spawn
    dies before reaching expected_state, _finish_spawn() reverts the issue
    back to prior_status — otherwise the ticket is stranded in a status the
    normal detection loops don't scan (confirmed 2026-07-20 on D-16/YOR-137:
    a /redesign spawn hit a 429 and died with the issue stuck In Progress;
    the slash-command loop only ever looks at issues currently In Review, so
    no reply or repost could resume it without a manual status fix). Pass
    None for spawns that don't flip status before running (e.g. /approve,
    which stays In Review until the agent itself moves it to Done).
    """
    if spawn_key in state.get("spawned", []):
        return  # already spawned or queued

    if DRY_RUN:
        log(f"  [dry-run] would spawn {skill_name} [{spawn_key}]")
        return

    skill = read_skill(skill_name)
    full_prompt = (
        f"{skill}\n\n---\n\n## Active task\n\n{task_prompt}"
        if skill else task_prompt
    )

    AGENT_LOGS.mkdir(exist_ok=True)
    log_path = AGENT_LOGS / f"{spawn_key}.log"

    resolved_expected_state = expected_state if expected_state is not None else SPAWN_EXPECTED_STATE.get(skill_name)
    # design-agent spawns that target "In Review" are always the ones
    # responsible for delivering fresh screenshots (initial generation,
    # /redesign) — /promote and /approve either don't spawn an agent at all
    # or spawn one for a different terminal state, so this flag only applies
    # to those two. _finish_spawn() below uses it to verify a screenshot was
    # actually delivered rather than trusting the agent's own "done" claim —
    # confirmed necessary 2026-07-22: YOR-163's audit spawn reached In Review
    # with no screenshots and nothing caught it until a human noticed.
    #
    # NOTE: this checks the newest COMMENT for an embedded image
    # (![...](uploads.linear.app/...)), not the issue's `attachments`
    # resource count. Screenshots are delivered inline in the "Screens
    # delivered" comment by design — they only ever become separate Linear
    # attachment resources later, via /promote's attachmentLinkURL (a
    # human-only trigger). Checking `attachments` here would false-escalate
    # every normal first-time generation and every /redesign, since that
    # count is legitimately still zero at this point in the flow (confirmed
    # 2026-07-22: an earlier version of this check did exactly that).
    verify_screenshot_delivery = skill_name == "design-agent" and resolved_expected_state == "In Review" and linear_id

    spawn_cwd = PROJECT_DIR
    worktree_dir: Path | None = None
    if use_worktree:
        worktree_dir = _create_worktree(spawn_key)
        if worktree_dir:
            spawn_cwd = worktree_dir

    try:
        import shutil
        claude_bin = shutil.which("claude")
        if not claude_bin:
            raise FileNotFoundError("claude CLI not found")

        mcp_config_path = _mcp_config_path_for(skill_name)

        with open(log_path, "w") as log_f:
            proc = subprocess.Popen(
                [
                    claude_bin, "-p", full_prompt,
                    "--dangerously-skip-permissions",
                    "--strict-mcp-config", "--mcp-config", str(mcp_config_path),
                    "--output-format", "json",
                ],
                stdout=log_f,
                stderr=log_f,
                cwd=str(spawn_cwd),
                env={**os.environ, "CLAUDE_USAGE_SKIP": "1", "LINEAR_API_KEY": LINEAR_API_KEY},
            )
        state.setdefault("running", {})[spawn_key] = {
            "pid": proc.pid,
            "skill_name": skill_name,
            "started_at": datetime.now().isoformat(),
            "linear_id": linear_id,
            "expected_state": resolved_expected_state,
            "ticket_key": ticket_key,
            "prior_status": prior_status,
            "verify_screenshot_delivery": verify_screenshot_delivery,
            "escalated_at": None,
            "worktree_dir": str(worktree_dir) if worktree_dir else None,
        }
        log(f"  🚀 Spawned {skill_name} [{spawn_key}] PID={proc.pid} → {log_path.name}" + (f" (worktree: {worktree_dir.name})" if worktree_dir else ""))

    except Exception as e:
        # Fallback: write to pending-agents.json for manual pickup
        log(f"  ⚠️  claude CLI spawn failed ({e}) — falling back to pending-agents.json")
        if worktree_dir:
            _remove_worktree(spawn_key)  # never actually launched — don't leak the worktree
        pending: list[dict] = []
        if PENDING_AGENTS.exists():
            try:
                pending = json.loads(PENDING_AGENTS.read_text())
            except Exception:
                pending = []
        pending.append({
            "task_id": spawn_key,
            "type": skill_name,
            "description": f"{skill_name} — {spawn_key}",
            "prompt": full_prompt,
            "status": "pending",
            "queued_at": datetime.now().isoformat(),
        })
        PENDING_AGENTS.write_text(json.dumps(pending, indent=2))
        log(f"  📋 Queued {skill_name} [{spawn_key}] → pending-agents.json (manual pickup needed)")

    state.setdefault("spawned", []).append(spawn_key)


# Wall-clock ceiling for a single spawned agent. Past this, the process is
# killed rather than left to burn quota indefinitely on a stuck task.
SPAWN_TIMEOUT_SECONDS = int(cfg.get("spawn_timeout_seconds", 1800))  # 30 min

# Spawns run with CLAUDE_USAGE_SKIP=1, so the interactive record-usage.py Stop
# hook never logs them (avoids double-counting) — but that also means spawn
# cost was previously recorded nowhere at all. --output-format json on the
# spawn Popen call (see spawn_agent) makes each agent's log file end in a
# single JSON result blob; USAGE_LOG captures the cost/token fields from it.
USAGE_LOG = AGENT_LOGS / "usage.jsonl"


def _record_spawn_usage(spawn_key: str, skill_name: str, started_at: str | None = None):
    """Best-effort: extract cost/usage/timing from a finished spawn's log and append to USAGE_LOG.

    duration_seconds is measured against the log file's mtime (when the
    process actually wrote its result), not "now" — this function only runs
    when reap_stale_spawns() next polls, which can lag the agent's real
    finish time by up to a full cycle. Using mtime instead of "now" avoids
    inflating every recorded duration by that reap-lag gap (confirmed via a
    real spawn: reap-time math said 745s, Linear's own state-transition
    timestamps said 518s — the 227s difference was pure reap lag).
    Falls back to "now" only when the log is missing/invalid (killed mid-run
    — no reliable completion signal exists), so those durations stay
    approximate rather than wrong in the same direction every time.
    """
    log_path = AGENT_LOGS / f"{spawn_key}.log"

    result = {}
    finished_at = datetime.now()
    if log_path.exists():
        try:
            result = json.loads(log_path.read_text())
            finished_at = datetime.fromtimestamp(log_path.stat().st_mtime)
        except (json.JSONDecodeError, OSError):
            pass  # killed mid-run, or no output — falls back to "now" above

    duration_seconds = None
    if started_at:
        try:
            duration_seconds = (finished_at - datetime.fromisoformat(started_at)).total_seconds()
        except ValueError:
            pass

    entry = {
        "spawn_key": spawn_key,
        "skill_name": skill_name,
        "recorded_at": datetime.now().isoformat(),
        "started_at": started_at,
        "duration_seconds": duration_seconds,
        "total_cost_usd": result.get("total_cost_usd"),
        "usage": result.get("usage"),
        "num_turns": result.get("num_turns"),
        "is_error": result.get("is_error"),
    }
    with open(USAGE_LOG, "a") as f:
        f.write(json.dumps(entry) + "\n")


def _spawn_result_text(spawn_key: str) -> str:
    """Extract the final assistant text from a finished spawn's JSON log
    (spawns run with --output-format json, confirmed: the text lives at
    result["result"]). Falls back to a note if the file isn't valid JSON —
    e.g. killed mid-write."""
    log_path = AGENT_LOGS / f"{spawn_key}.log"
    if not log_path.exists():
        return "(no output captured)"
    try:
        result = json.loads(log_path.read_text())
        return result.get("result") or "(empty result)"
    except (json.JSONDecodeError, OSError):
        return "(log file is not valid JSON — likely killed mid-write)"


ESCALATION_MARKER = "⚠️ Automated agent did not complete this task"


def _escalate(spawn_key: str, info: dict, reason: str):
    """Post what the agent actually said as a Linear comment, so a stuck
    spawn is visible somewhere a human will see it instead of silently
    dying into a log file nobody's watching — and mark it escalated so
    check_escalated_replies() knows to watch for a reply instead of this
    function re-escalating every cycle."""
    linear_id = info.get("linear_id")
    if not linear_id:
        return
    body = (
        f"{ESCALATION_MARKER} ({reason}).\n\n"
        f"Spawned: `{spawn_key}` at {info.get('started_at')}\n"
        f"Expected: issue to reach **{info.get('expected_state')}**\n\n"
        f"Agent's last output:\n\n> {_spawn_result_text(spawn_key)}\n\n"
        "Reply to this comment with guidance — the agent will automatically "
        "retry with your answer included as context."
    )
    comment = post_linear_comment_with_meta(linear_id, body)
    if comment:
        info["escalated_at"] = comment["createdAt"]
        info["escalation_comment_id"] = comment["id"]
        log(f"  🆘 escalated [{spawn_key}] to {linear_id} — {reason}")
    else:
        log(f"  WARN: escalation comment failed to post for [{spawn_key}] — will retry next cycle")


def _finish_spawn(spawn_key: str, info: dict, running: dict, issues: list[dict], reason: str):
    """A spawn's process is no longer running (exited on its own, or just
    killed for timeout). Check whether it actually finished the work
    before clearing it — success (matches expected_state, or nothing to
    check) drops it from `running` as before; anything else reverts the
    issue to prior_status (if one was recorded — see spawn_agent) so it
    lands back somewhere the normal detection loops still scan, then
    escalates and stays in `running` (with escalated_at set) so a reply can
    be detected.

    The revert matters because several spawns optimistically flip status
    away from a "waiting" state (In Review, Todo) before the agent even
    starts — if the process then dies mid-run, the issue is left stuck in
    whatever status the spawn flipped it to, which the slash-command loop
    (only scans In Review) and the Backlog/Todo auto-spawn loops (only scan
    Todo) never look at again. Without this, neither a Linear reply nor a
    fresh slash-command repost can ever resume it — confirmed 2026-07-20 on
    D-16/YOR-137, where a /redesign spawn hit a 429 and died with the issue
    stranded In Progress."""
    skill_name = info.get("skill_name", "unknown")
    _record_spawn_usage(spawn_key, skill_name, info.get("started_at"))

    expected_state = info.get("expected_state")
    if not expected_state:
        if info.get("worktree_dir"):
            _remove_worktree(spawn_key)
        del running[spawn_key]  # not tied to one issue's state — leave as before
        return
    linear_id = info.get("linear_id")
    # "Done" always counts as success alongside the literal expected_state —
    # a PR can auto-merge fast enough that propagate_merged_prs() carries the
    # issue straight past "In Review" to "Done" before this next reap cycle
    # even runs, which otherwise reads as a failed spawn and gets reverted +
    # escalated despite the work being fully complete (confirmed live
    # 2026-07-25 on BUG-11/YOR-192: PR #195 merged, ticket hit Done, then got
    # reverted to Todo one cycle later — a human had to manually restore it).
    current_status = get_status(linear_id, issues)
    if current_status == expected_state or current_status == "Done":
        if info.get("verify_screenshot_delivery") and info.get("started_at"):
            if not _new_comment_has_screenshot(linear_id, info["started_at"]):
                _escalate(spawn_key, info,
                          f"reached {expected_state} but no comment with an embedded "
                          f"screenshot was posted since the spawn started")
                return
        if info.get("worktree_dir"):
            _remove_worktree(spawn_key)
        del running[spawn_key]  # success
        return

    prior_status = info.get("prior_status")
    if linear_id and prior_status and get_status(linear_id, issues) != prior_status:
        set_status(linear_id, info.get("ticket_key") or spawn_key, prior_status,
                   f"reverted after spawn failure ({reason}) — see escalation comment")

    _escalate(spawn_key, info, reason)


def reap_stale_spawns(state: dict, issues: list[dict]):
    """
    Check every spawn recorded as still-running: once its process has
    exited (or is killed for exceeding SPAWN_TIMEOUT_SECONDS), check
    whether it actually reached its expected Linear state before clearing
    it — success drops it as before; anything else escalates instead of
    silently disappearing (see _finish_spawn/_escalate). Entries already
    escalated (escalated_at set) are skipped here — they're waiting on a
    human reply, not a live process; see check_escalated_replies().

    Uses os.waitpid(WNOHANG) rather than os.kill(pid, 0) — gate-watcher.py is
    the real parent of these subprocesses (via Popen), so a finished child
    stays a zombie (and os.kill(pid, 0) keeps reporting it as "alive") until
    something calls wait() on it. Falls back to a liveness-only check for
    PIDs that aren't children of the current process (e.g. after a
    gate-watcher.py restart, where state was reloaded from disk).
    """
    import signal

    running = state.get("running", {})
    if not running:
        return

    now = datetime.now()
    for spawn_key, info in list(running.items()):
        if info.get("escalated_at"):
            continue  # waiting on a human reply, not a live process

        pid = info.get("pid")
        try:
            started_at = datetime.fromisoformat(info["started_at"])
        except (KeyError, ValueError):
            del running[spawn_key]
            continue

        alive = True
        try:
            reaped_pid, _ = os.waitpid(pid, os.WNOHANG)
            if reaped_pid != 0:
                alive = False  # exited just now; waitpid already reaped it
        except ChildProcessError:
            try:
                os.kill(pid, 0)
            except (ProcessLookupError, PermissionError):
                alive = False

        if not alive:
            _finish_spawn(spawn_key, info, running, issues, "exited without reaching expected state")
            continue

        elapsed = (now - started_at).total_seconds()
        if elapsed > SPAWN_TIMEOUT_SECONDS:
            log(f"  ⏱️  {spawn_key} PID={pid} exceeded {SPAWN_TIMEOUT_SECONDS}s — killing")
            try:
                os.kill(pid, signal.SIGTERM)
                os.waitpid(pid, 0)  # block briefly, reap so it doesn't zombie
            except (ProcessLookupError, ChildProcessError):
                pass
            _finish_spawn(spawn_key, info, running, issues, "timed out")


def check_escalated_replies(state: dict):
    """For every running entry with escalated_at set, check whether a
    human has replied since (any newer comment counts — this workspace's
    single API-key identity means we can't tell a human's reply from the
    bot's own comment by author, same constraint get_latest_slash_command
    already lives with). If so, clear it from BOTH `running` and the
    permanent `spawned` dedup list, so spawn_agent's own guard allows a
    fresh spawn — prompt_design()/prompt_fe()/prompt_qa_test() already
    inject fetch_comments() as feedback, so the reply flows into the retry
    automatically.

    Explicitly excludes the escalation comment itself by id, not just by
    timestamp — comparing the escalation comment's own createdAt (a Linear
    server-clock value) against a locally-captured `escalated_at` used to
    self-trigger in the same cycle it was posted, immediately clearing a
    spawn with no real human reply (confirmed 2026-07-19 on DEV-04/YOR-21).
    _escalate() now stores both from the same server response, but the id
    exclusion here is the real fix — it holds even if the two timestamps
    ever end up equal.

    Also excludes every OTHER escalation comment on the same issue by
    content (ESCALATION_MARKER prefix), not just this entry's own — when
    an issue has multiple spawns escalate in quick succession (e.g. every
    retry hits the same external blocker), each new escalation comment is
    "newer" than the previous one's escalated_at, so without this the
    previous entry reads its sibling's escalation as a human reply and
    clears itself for an immediate, unwanted retry. Confirmed live
    2026-07-20: D-17/YOR-139 auto-retried three times in ~8 minutes this
    way against a real Pencil connectivity blocker, no human involved,
    burning a spawn's cost each time."""
    running = state.get("running", {})
    spawned = state.get("spawned", [])
    for spawn_key, info in list(running.items()):
        escalated_at = info.get("escalated_at")
        if not escalated_at:
            continue
        linear_id = info.get("linear_id")
        if not linear_id:
            continue
        escalation_comment_id = info.get("escalation_comment_id")
        try:
            data = _gql("""
                query($id: String!) {
                  issue(id: $id) {
                    comments { nodes { id body createdAt } }
                  }
                }
            """, {"id": linear_id})
            nodes = (data.get("data") or {}).get("issue", {}).get("comments", {}).get("nodes", [])
        except Exception as e:
            log(f"  WARN: could not check replies for [{spawn_key}] — {e}")
            continue
        others = [
            n for n in nodes
            if n.get("id") != escalation_comment_id
            and not (n.get("body") or "").startswith(ESCALATION_MARKER)
        ]
        if not others:
            continue
        latest = sorted(others, key=lambda x: x.get("createdAt", ""), reverse=True)[0].get("createdAt", "")
        if latest > escalated_at:
            del running[spawn_key]
            if spawn_key in spawned:
                spawned.remove(spawn_key)
            log(f"  ↩️  [{spawn_key}] reply detected on {linear_id} — cleared for retry")


# ── Linear helpers ────────────────────────────────────────────────────────────

# Team + project IDs (team is fixed; project comes from active sub-app config).
# project_ids (plural) is the supported form — a sub-app's work can span more
# than one Linear project over time. project_id (singular) is kept as a
# fallback for configs that haven't been migrated yet.
_TEAM_ID     = cfg["team_id"]
_PROJECT_IDS = cfg.get("project_ids") or [cfg["project_id"]]


def _blocked_by_from_relations(issue_node: dict) -> list[str]:
    """Extract "what blocks this issue" from a fetch_issues() GraphQL node's
    inverseRelations connection. Linear's schema has no literal "blockedBy"
    relation type — every IssueRelation is stored directionally as
    type == "blocks" (confirmed via live queries: querying an issue's own
    `relations` only shows what IT blocks, e.g. DEV-23.relations shows
    "blocks Q-13", nothing about D-15; the inverse edge — "D-15 blocks
    DEV-23", i.e. what blocks DEV-23 — only shows up under DEV-23's
    `inverseRelations`, and critically under `.issue.identifier`, not
    `.relatedIssue.identifier` — the latter redundantly points back at the
    queried issue itself on the inverse side). Contrast
    fetch_cycle_issues()'s `relations`+type=="blocks" check, which
    correctly answers "what does this issue block" for its own narrower
    next-cycle-unlock use case — not touched here."""
    return [
        rel["issue"]["identifier"]
        for rel in issue_node.get("inverseRelations", {}).get("nodes", [])
        if rel.get("type") == "blocks" and rel.get("issue")
    ]


def fetch_issues() -> list[dict]:
    """Return all issues across every configured project via Linear GraphQL,
    paginated per project. One project's fetch failing (or exceeding a page)
    doesn't blank the others — kept as separate per-project queries rather
    than a single team-wide one specifically for that resilience.

    Page size is 50, not 100: fetching `relations` (needed for Layer 2's
    blockedBy-driven unlock) per issue pushes first:100 over Linear's
    GraphQL complexity budget ("Query too complex", confirmed empirically
    — complexity 11351 at first:100 vs. a 10000 max; 50 tested clean)."""
    issues: list[dict] = []
    for project_id in _PROJECT_IDS:
        cursor: str | None = None
        try:
            while True:
                data = _gql("""
                    query($projectId: String!, $after: String) {
                      project(id: $projectId) {
                        issues(first: 50, after: $after) {
                          nodes {
                            identifier
                            title
                            state { name }
                            inverseRelations {
                              nodes {
                                type
                                issue { identifier }
                              }
                            }
                          }
                          pageInfo { hasNextPage endCursor }
                        }
                      }
                    }
                """, {"projectId": project_id, "after": cursor})
                page = (data.get("data") or {}).get("project", {}).get("issues", {})
                nodes = page.get("nodes", [])
                issues.extend(
                    {
                        "id": n["identifier"],
                        "title": n["title"],
                        "status": n["state"]["name"],
                        "blocked_by": _blocked_by_from_relations(n),
                    }
                    for n in nodes
                )
                page_info = page.get("pageInfo", {})
                if not page_info.get("hasNextPage"):
                    break
                cursor = page_info.get("endCursor")
        except Exception as e:
            log(f"  WARN: Linear API fetch failed for project {project_id} — {e}")
    return issues


def fetch_cycle_issues(cycle_id: str) -> dict:
    """
    Query Linear for all issues in a cycle and return them grouped by identifier prefix.
    Returns a dict with keys:
      - ds_deps: issues matching DS-
      - d_deps:  issues matching D- (but not DS-)
      - dev_deps: issues matching DEV-
      - q_keys:  issues matching Q-
      - blocks_map: {identifier: [list of identifiers that block it]}
    """
    try:
        data = _gql("""
            query($id: String!) {
              cycle(id: $id) {
                issues {
                  nodes {
                    identifier
                    title
                    state { name }
                    relations {
                      nodes {
                        type
                        relatedIssue { identifier state { name } }
                      }
                    }
                  }
                }
              }
            }
        """, {"id": cycle_id})
        nodes = (data.get("data") or {}).get("cycle", {}).get("issues", {}).get("nodes", [])
    except Exception as e:
        log(f"  WARN: fetch_cycle_issues({cycle_id}) failed — {e}")
        return {"ds_deps": [], "d_deps": [], "dev_deps": [], "q_keys": [], "blocks_map": {}}

    ds_deps, d_deps, dev_deps, q_keys = [], [], [], []
    blocks_map: dict[str, list[str]] = {}

    for node in nodes:
        ident = node["identifier"]
        entry = {
            "identifier": ident,
            "title": node["title"],
            "state": node["state"]["name"],
        }
        if ident.startswith("DS-"):
            ds_deps.append(entry)
        elif ident.startswith("DEV-"):
            dev_deps.append(entry)
        elif ident.startswith("D-"):
            d_deps.append(entry)
        elif ident.startswith("Q-"):
            q_keys.append(entry)

        # Build blocks_map: find relations where this issue blocks another
        # type == "blocks" means this issue blocks relatedIssue
        blockers: list[str] = []
        for rel in node.get("relations", {}).get("nodes", []):
            if rel.get("type") == "blocks":
                related_id = (rel.get("relatedIssue") or {}).get("identifier")
                if related_id:
                    blockers.append(related_id)
        if blockers:
            blocks_map[ident] = blockers

    return {
        "ds_deps": ds_deps,
        "d_deps": d_deps,
        "dev_deps": dev_deps,
        "q_keys": q_keys,
        "blocks_map": blocks_map,
    }


def fetch_comments(linear_id: str) -> str:
    """Return all comments on an issue as a formatted string, or '' if none."""
    try:
        data = _gql("""
            query($id: String!) {
              issue(id: $id) {
                comments { nodes { body createdAt user { name } } }
              }
            }
        """, {"id": linear_id})
        nodes = (data.get("data") or {}).get("issue", {}).get("comments", {}).get("nodes", [])
        if not nodes:
            return ""
        lines = ["## Feedback comments from Linear\n"]
        for c in nodes:
            author = (c.get("user") or {}).get("name", "unknown")
            lines.append(f"**{author}** ({c.get('createdAt', '')[:10]}):\n{c['body']}\n")
        return "\n".join(lines)
    except Exception as e:
        log(f"  WARN: could not fetch comments for {linear_id} — {e}")
        return ""


REVIEW_SECTION_MARKERS = ("Accessibility review checklist", "Manual review checklist")


def attach_screens_on_promote(d_key: str, linear_id: str) -> int:
    """
    /promote: delete stale `{d_key} —` attachments, then attach every
    screenshot from the latest '🎨 Screens delivered - vN' comment as a
    Linear resource, titled `{d_key} — {frame label} — v{N}` per the
    design-agent skill's /promote spec.

    Screenshots live in the delivery comment, not the checklist comment
    /promote itself posts — that comment only links back to "the comment
    above".
    """
    try:
        data = _gql("""
            query($id: String!) {
              issue(id: $id) {
                id
                comments { nodes { body createdAt } }
                attachments { nodes { id title } }
              }
            }
        """, {"id": linear_id})
        issue = (data.get("data") or {}).get("issue") or {}
        issue_uuid = issue.get("id")
        if not issue_uuid:
            return 0

        stale_prefix = f"{d_key} —"
        for a in issue.get("attachments", {}).get("nodes", []) or []:
            if (a.get("title") or "").startswith(stale_prefix):
                try:
                    _gql("""
                        mutation($id: String!) {
                          attachmentDelete(id: $id) { success }
                        }
                    """, {"id": a["id"]})
                except Exception as ee:
                    log(f"  ⚠️  failed to delete stale attachment {a.get('id')} on {linear_id}: {ee}")

        # Find latest '🎨 Screens delivered - vN' comment
        nodes = issue.get("comments", {}).get("nodes", []) or []
        sorted_nodes = sorted(nodes, key=lambda x: x.get("createdAt", ""), reverse=True)
        latest_body: str | None = None
        version = "1"
        for c in sorted_nodes:
            body = c.get("body", "") or ""
            m = re.search(r"Screens delivered\s*-\s*v(\d+)", body)
            if m:
                latest_body = body
                version = m.group(1)
                break

        if not latest_body:
            # Fallback: some delivery comments (e.g. multi-ticket merge
            # summaries) don't use the standard "Screens delivered - vN"
            # header but still embed real screenshots — confirmed on
            # YOR-170/BUG-22, where a custom-titled merge-summary comment
            # carried 7 real images that /promote silently skipped because
            # the header regex never matched. Fall back to the latest
            # comment containing at least one markdown image.
            for c in sorted_nodes:
                body = c.get("body", "") or ""
                if re.search(r"!\[[^\]]*\]\(https?://", body):
                    latest_body = body
                    vm = re.search(r"\bv(\d+)\b", body)
                    version = vm.group(1) if vm else "1"
                    log(f"  ℹ️  {linear_id}: no standard 'Screens delivered' header found, using latest comment with embedded images as fallback")
                    break

        if not latest_body:
            log(f"  ⚠️  {linear_id}: no 'Screens delivered' comment found — skipping auto-attach")
            return 0

        pairs = re.findall(r"!\[([^\]]*)\]\((https?://[^\s)]+)\)", latest_body)

        created = 0
        for alt, url in pairs:
            title = f"{d_key} — {alt} — v{version}"
            try:
                _gql("""
                    mutation($issueId: String!, $url: String!, $title: String!) {
                      attachmentCreate(input: { issueId: $issueId, url: $url, title: $title }) {
                        success
                      }
                    }
                """, {"issueId": issue_uuid, "url": url, "title": title})
                created += 1
            except Exception as ee:
                log(f"  ⚠️  failed to attach {url} to {linear_id}: {ee}")
        return created
    except Exception as e:
        log(f"  WARN: could not auto-attach screens for {linear_id} — {e}")
        return 0


def _new_comment_has_screenshot(linear_id: str, since_iso: str) -> bool:
    """True if any comment created after since_iso (a spawn's started_at)
    embeds at least one markdown image (![...](url)) — the design-agent
    skill's actual delivery mechanism (see the Screens delivered template),
    not the separate `attachments` resource list that only /promote
    populates. Used by _finish_spawn() to verify a design-agent spawn
    genuinely delivered screenshots instead of trusting its own claim."""
    try:
        data = _gql("""
            query($id: String!) {
              issue(id: $id) { comments { nodes { body createdAt } } }
            }
        """, {"id": linear_id})
        nodes = (data.get("data") or {}).get("issue", {}).get("comments", {}).get("nodes", []) or []
        since = datetime.fromisoformat(since_iso)
        for c in nodes:
            created_at = c.get("createdAt")
            if not created_at:
                continue
            # Linear timestamps are UTC ("...Z"); started_at (since_iso) is a
            # naive LOCAL isoformat() — .astimezone() with no args converts
            # the aware UTC value to the system's local tz before stripping
            # it, so both sides end up naive-local and comparable. Skipping
            # the astimezone() step here previously compared UTC-labeled and
            # local-labeled naive times as if they were the same timezone.
            try:
                c_dt = datetime.fromisoformat(created_at.replace("Z", "+00:00")).astimezone().replace(tzinfo=None)
            except ValueError:
                continue
            if c_dt < since:
                continue
            if re.search(r"!\[[^\]]*\]\(https?://[^\s)]+\)", c.get("body", "") or ""):
                return True
        return False
    except Exception as e:
        log(f"  WARN: could not check comments for screenshot delivery on {linear_id} — {e}")
        return True  # fail open — don't escalate on our own query failure


def check_review_approved(linear_id: str) -> tuple[bool, list[str]]:
    """
    Inspect the most recent comment on `linear_id` containing BOTH review
    checklists and verify every checkbox is ticked across both:
      - 'Accessibility review checklist'
      - 'Manual review checklist'

    Returns (approved, unchecked_items).
    - approved=True only if a comment is found that contains both checklist
      headings AND no '- [ ]' lines remain under either.
    - approved=False if no qualifying comment exists, any box is unticked,
      either section is missing, or fetch fails. Failing closed is intentional:
      a missing or partial review must block propagation.
    """
    try:
        data = _gql("""
            query($id: String!) {
              issue(id: $id) {
                comments { nodes { body createdAt } }
              }
            }
        """, {"id": linear_id})
        nodes = (data.get("data") or {}).get("issue", {}).get("comments", {}).get("nodes", [])
        latest_body: str | None = None
        for c in sorted(nodes, key=lambda x: x.get("createdAt", ""), reverse=True):
            body = c.get("body", "") or ""
            if all(m in body for m in REVIEW_SECTION_MARKERS):
                latest_body = body
                break
        if not latest_body:
            joined = " AND ".join(f"'{m}'" for m in REVIEW_SECTION_MARKERS)
            return False, [f"No comment found containing both {joined}"]
        unchecked: list[str] = []
        current_section: str | None = None
        for line in latest_body.split("\n"):
            stripped = line.strip()
            if stripped.startswith("#"):
                hit = next((m for m in REVIEW_SECTION_MARKERS if m in stripped), None)
                current_section = hit  # None if heading is outside our two sections
                continue
            if current_section and stripped.startswith("- [ ]"):
                item = stripped[5:].strip()
                unchecked.append(f"[{current_section}] {item}")
        return (len(unchecked) == 0), unchecked
    except Exception as e:
        log(f"  WARN: could not check review for {linear_id} — {e}")
        return False, [f"error fetching comments: {e}"]


def post_linear_comment(linear_id: str, body: str) -> bool:
    """Post a comment on a Linear issue. Returns True on success."""
    try:
        issue_data = _gql("query($id: String!) { issue(id: $id) { id } }", {"id": linear_id})
        issue_uuid = (issue_data.get("data") or {}).get("issue", {}).get("id")
        if not issue_uuid:
            return False
        _gql("""
            mutation($issueId: String!, $body: String!) {
              commentCreate(input: { issueId: $issueId, body: $body }) {
                success
              }
            }
        """, {"issueId": issue_uuid, "body": body})
        return True
    except Exception as e:
        log(f"  WARN: could not post comment on {linear_id} — {e}")
        return False


def post_linear_comment_with_meta(linear_id: str, body: str) -> dict | None:
    """Like post_linear_comment, but returns the created comment's {id, createdAt}
    (both Linear-server-clock values) instead of a bool. Used by _escalate() so
    check_escalated_replies() can compare against this comment's own id/timestamp
    without risking local-vs-server clock skew. Returns None on failure."""
    try:
        issue_data = _gql("query($id: String!) { issue(id: $id) { id } }", {"id": linear_id})
        issue_uuid = (issue_data.get("data") or {}).get("issue", {}).get("id")
        if not issue_uuid:
            return None
        resp = _gql("""
            mutation($issueId: String!, $body: String!) {
              commentCreate(input: { issueId: $issueId, body: $body }) {
                success
                comment { id createdAt }
              }
            }
        """, {"issueId": issue_uuid, "body": body})
        return (resp.get("data") or {}).get("commentCreate", {}).get("comment")
    except Exception as e:
        log(f"  WARN: could not post comment on {linear_id} — {e}")
        return None


def get_latest_fix_prompt(linear_id: str) -> str:
    """
    Return the fix prompt from the most recent '🔧 `/fix` received' comment on the issue,
    or '' if none found. The GitHub workflow posts this comment when /fix is triggered on a PR.
    """
    try:
        data = _gql("""
            query($id: String!) {
              issue(id: $id) {
                comments { nodes { body createdAt } }
              }
            }
        """, {"id": linear_id})
        nodes = (data.get("data") or {}).get("issue", {}).get("comments", {}).get("nodes", [])
        fix_comments = [
            c for c in nodes
            if "🔧 `/fix` received" in (c.get("body") or "")
        ]
        if not fix_comments:
            return ""
        latest = sorted(fix_comments, key=lambda x: x.get("createdAt", ""), reverse=True)[0]
        body = (latest.get("body") or "")
        # Body format: "🔧 `/fix` received — spawning agent\n\n{prompt}"
        parts = body.split("\n\n", 1)
        return parts[1].strip() if len(parts) > 1 else ""
    except Exception as e:
        log(f"  WARN: could not fetch fix prompt for {linear_id} — {e}")
        return ""


def handle_slash_fix(
    dev_key: str, dev_lid: str, description: str, deps: str, state: dict,
    spawn_key_override: str | None = None,
):
    """
    Triggered when a DEV issue moves In Review → In Progress (via GitHub /fix workflow).
    Fetches the fix prompt from the latest Linear fix comment, then re-spawns the FE agent
    with the original task context + the specific feedback to address.

    spawn_key_override: used by the resume-once fallback below — a fixed key instead of
    a fresh timestamped one, so a resumed attempt is still capped at one retry via
    spawn_agent's normal dedup, same as the gate0 design-spawn resume path.
    """
    fix_prompt = get_latest_fix_prompt(dev_lid)
    if not fix_prompt:
        log(f"  ⚠️  {dev_key} In Progress but no /fix comment found — skipping re-spawn")
        return

    fix_key = spawn_key_override or f"fix-{dev_key.lower()}-{datetime.now().strftime('%Y%m%d%H%M')}"
    design_ref = _design_ref_for_dev(dev_key)

    task_prompt = f"""
Linear issue {dev_key} ({dev_lid}) was moved back to In Progress by a /fix command on GitHub.

{dev_key}: {description}

Project root: {PROJECT_DIR}
PTS: {cfg["pts_url"]}
DESIGN: {DESIGN_FILE}

Dependencies already Done: {deps}

{design_ref}

## Feedback to address

{fix_prompt}

Read AGENTS.md and CLAUDE.md for full stack constraints.

When done:
1. Open a PR targeting **staging** (`--base staging`) with a clear description. In the PR body, reference the ticket under a "Which are the relevant tickets?" section (e.g. `- {dev_lid}`) — do NOT use a GitHub magic-closing keyword ("Closes"/"Fixes"/"Resolves" + ID). Linear's GitHub integration auto-closes on that keyword the instant the PR merges to ANY branch, including staging, which skips straight from whatever state the issue is in to Done — bypassing the In Review checkpoint this very step sets up and the human "review + move to Done" step in step 3 below (confirmed 2026-07-24, YOR-129).
2. Move {dev_lid} to **'In Review'** in Linear via curl issueUpdate (see Linear API section below).
3. Post a comment on {dev_lid} via curl commentCreate:
   ```
   👀 FE Agent — {dev_key} re-submitted after fix

   **What was addressed:** [brief description of changes made]
   **PR:** [PR link]
   **Depends on:** {deps}

   ---
   👉 TL: please review and merge the PR to staging, then move to **Done**.
   ```

Do not merge your own PR.
{LINEAR_API_SNIPPET}
""".strip() + _worktree_note(fix_key)

    spawn_agent("fe-agent", fix_key, task_prompt, state, linear_id=dev_lid, use_worktree=True)
    log(f"  🔧 {dev_key} /fix → re-spawned fe-agent [{fix_key}]")


MIGRATION_MARKER_RE = re.compile(r"🗄️ Migration pending: `([^`]+)`")
MIGRATION_APPLIED_RE = re.compile(r"✅ Migration applied: `([^`]+)`")


def get_pending_migration_path(linear_id: str) -> str:
    """Scan all comments for the most recent '🗄️ Migration pending: `path`'
    marker — fe-agent posts this verbatim when it leaves a Supabase migration
    unapplied (schema writes are TL's job, not FE's). Returns the path, or ''
    if no marker is found."""
    try:
        data = _gql("""
            query($id: String!) {
              issue(id: $id) {
                comments { nodes { body createdAt } }
              }
            }
        """, {"id": linear_id})
        nodes = (data.get("data") or {}).get("issue", {}).get("comments", {}).get("nodes", [])
        marked = []
        for c in nodes:
            m = MIGRATION_MARKER_RE.search(c.get("body") or "")
            if m:
                marked.append((c.get("createdAt", ""), m.group(1)))
        if not marked:
            return ""
        marked.sort(key=lambda x: x[0], reverse=True)
        return marked[0][1]
    except Exception as e:
        log(f"  WARN: could not check pending migration for {linear_id} — {e}")
        return ""


def is_migration_resolved(linear_id: str) -> bool:
    """True if there's no pending-migration marker at all, OR the latest one
    has a matching '✅ Migration applied: `path`' comment posted AFTER it for
    the SAME path. Used to hard-block a ticket from reaching Done on PR-merge
    alone — a merged PR says nothing about whether its migration actually
    landed on the live Supabase project (confirmed live 2026-07-27, YOR-212:
    DEV-31's push_subscriptions migration was flagged pending, the PR merged,
    propagate_merged_prs() moved the ticket to Done with zero awareness of
    the still-unapplied schema — every push-notification write on staging
    then failed identically until a human noticed and manually intervened)."""
    try:
        data = _gql("""
            query($id: String!) {
              issue(id: $id) {
                comments { nodes { body createdAt } }
              }
            }
        """, {"id": linear_id})
        nodes = (data.get("data") or {}).get("issue", {}).get("comments", {}).get("nodes", [])
    except Exception as e:
        log(f"  WARN: could not check migration resolution for {linear_id} — {e}")
        return True  # fail open — same posture as has_rejection_signal()

    pending = []
    applied = []
    for c in nodes:
        body = c.get("body") or ""
        created = c.get("createdAt", "")
        m = MIGRATION_MARKER_RE.search(body)
        if m:
            pending.append((created, m.group(1)))
        m = MIGRATION_APPLIED_RE.search(body)
        if m:
            applied.append((created, m.group(1)))

    if not pending:
        return True

    pending.sort(key=lambda x: x[0], reverse=True)
    latest_created, latest_path = pending[0]
    return any(
        a_created > latest_created and a_path == latest_path
        for a_created, a_path in applied
    )


def notify_pending_migration(dev_key: str, linear_id: str) -> bool:
    """If the latest '🗄️ Migration pending' marker hasn't already been
    notified (no existing '📣 Pending migration detected' comment referencing
    the same path), post a notice asking a human to post /apply-migration.
    Deliberately does NOT auto-spawn tl-agent — a live DB write stays
    human-gated, same as every other risky step in this pipeline (/approve,
    staging→main). Returns True if a notice was posted."""
    path = get_pending_migration_path(linear_id)
    if not path:
        return False
    try:
        data = _gql("""
            query($id: String!) { issue(id: $id) { comments { nodes { body } } } }
        """, {"id": linear_id})
        nodes = (data.get("data") or {}).get("issue", {}).get("comments", {}).get("nodes", [])
    except Exception as e:
        log(f"  WARN: could not check migration notices for {linear_id} — {e}")
        return False
    already_notified = any(
        "📣 Pending migration detected" in (c.get("body") or "") and path in (c.get("body") or "")
        for c in nodes
    )
    if already_notified:
        return False
    body = (
        f"📣 Pending migration detected: `{path}`\n\n"
        "Flagged by the FE agent as a schema change it could not apply itself "
        "(DB schema changes are TL's responsibility, not FE's).\n\n"
        "Post `/apply-migration` on this issue to have the TL agent review and apply "
        "it, or apply it yourself and ignore this notice."
    )
    if post_linear_comment(linear_id, body):
        log(f"  🗄️  {dev_key}: pending migration notice posted for `{path}`")
        return True
    return False


def handle_apply_migration(dev_key: str, dev_lid: str, state: dict):
    """/apply-migration: spawn tl-agent to apply exactly the one migration
    file flagged in the most recent '🗄️ Migration pending' marker comment.
    Tightly scoped — apply, verify, report. No other schema changes, no PR
    merge. tl-agent already carries live Supabase MCP access for this
    project (see .docs/mcp-configs/tl-agent.json) — nothing new to grant."""
    path = get_pending_migration_path(dev_lid)
    if not path:
        post_linear_comment(
            dev_lid,
            "❌ `/apply-migration` failed — no pending migration marker found on this issue.",
        )
        return

    path_key = re.sub(r"[^a-z0-9]+", "-", path.lower()).strip("-")
    apply_key = f"apply-migration-{dev_key.lower()}-{path_key}"

    task_prompt = f"""
A human has posted /apply-migration on {dev_key} ({dev_lid}) to apply a pending Supabase migration.

Migration file: `{path}`
Project root: {PROJECT_DIR}

Your task, scoped narrowly:
1. Read the migration file at `{path}` and confirm it exists and matches what {dev_key}'s Linear description/comments say it should do.
2. Apply this migration to the linked Supabase project using your Supabase MCP tools — this exact migration only, no other schema changes.
3. Verify it landed — query the affected table/column/enum directly to confirm.
4. Post a comment on {dev_lid} reporting what you applied and how you verified it. This comment MUST include the exact line, verbatim, unmodified: `✅ Migration applied: \`{path}\`` — gate-watcher parses this line with a regex to unblock the ticket's Done transition, which stays hard-blocked otherwise (confirmed live 2026-07-27, YOR-212: a merged PR alone was enough to move a ticket to Done with its migration still unapplied — do not skip or paraphrase this line).

Do NOT modify any other schema, RLS policy, or Edge Function. Do NOT merge or touch {dev_key}'s PR — that stays the normal FE/TL review flow. If the migration looks unsafe or doesn't match the ticket, stop and report why instead of applying it — do NOT post the "Migration applied" line unless you actually applied and verified it.
{LINEAR_API_SNIPPET}
""".strip()

    spawn_agent("tl-agent", apply_key, task_prompt, state, linear_id=dev_lid)
    log(f"  🗄️  {dev_key}: /apply-migration detected — spawned tl-agent [{apply_key}]")


def handle_resume_infra(i_key: str, i_lid: str, state: dict):
    """/resume on an I-XX ticket sitting In Review after hitting a
    credential wall (see tl-agent.md's credential-wall convention): a
    human has presumably just supplied the missing credential and wants
    the ticket picked back up. Re-checks whether the blocker is actually
    resolved and finishes the remaining acceptance criteria if so.

    Gated by the same one-at-a-time tl-agent check as the I-XX
    batch-spawn trigger — never run two tl-agent sessions concurrently
    against the same Supabase project."""
    if any(info.get("skill_name") == "tl-agent" for info in state.get("running", {}).values()):
        log(f"  ⏸️  {i_key}: /resume detected but a tl-agent is already running — will retry next cycle")
        return

    resume_key = f"resume-{i_key.lower()}-{datetime.now().strftime('%Y%m%d%H%M')}"
    task_prompt = f"""
A human has posted /resume on {i_key} ({i_lid}) — it was previously blocked on a
credential wall (see the issue's comment history for exactly what was needed and why).

Project root: {PROJECT_DIR}

Your task:
1. Read {i_key}'s full comment history in Linear to see exactly what was blocking it and what was asked for.
2. Check whether the blocker is actually resolved now (e.g. env vars present in `.env.local` and Vercel, account created, domain verified) — verify directly, don't assume it landed just because a human said so.
3. If resolved: complete the remaining acceptance criteria (e.g. a real send-test, a real address-search verification against the actual provider), then move {i_lid} to Done with a comment confirming exactly what was verified.
4. If still not resolved: post a comment explaining exactly what's still missing, and leave the issue at In Review.

Do not touch any other I-XX ticket, or any schema/infra unrelated to this one, while handling this.
{LINEAR_API_SNIPPET}
""".strip()

    spawn_agent("tl-agent", resume_key, task_prompt, state, linear_id=i_lid)
    log(f"  🔁  {i_key}: /resume detected — spawned tl-agent [{resume_key}]")


def get_latest_slash_command(linear_id: str) -> tuple[str | None, str]:
    """
    Return (command, args) if the latest comment is a slash command, else (None, '').
    Recognized commands: approve, promote, redesign, refresh, apply-migration, resume.
    """
    try:
        data = _gql("""
            query($id: String!) {
              issue(id: $id) {
                comments { nodes { body createdAt } }
              }
            }
        """, {"id": linear_id})
        nodes = (data.get("data") or {}).get("issue", {}).get("comments", {}).get("nodes", [])
        if not nodes:
            return None, ""
        latest = sorted(nodes, key=lambda x: x.get("createdAt", ""), reverse=True)[0]
        body = (latest.get("body") or "").strip()
        for cmd in ("approve", "promote", "redesign", "refresh", "apply-migration", "resume"):
            prefix = f"/{cmd}"
            if body == prefix:
                return cmd, ""
            if body.startswith(prefix + "\n") or body.startswith(prefix + " "):
                return cmd, body[len(prefix):].strip()
        return None, ""
    except Exception as e:
        log(f"  WARN: could not fetch latest slash command for {linear_id} — {e}")
        return None, ""


def handle_slash_promote(d_key: str, d_lid: str):
    """
    /promote: attach the latest screenshots to the issue as Linear resources,
    then post the formal review comment with both checklists unticked.
    The human reviewer ticks all boxes then posts /approve to unblock development.
    Does not change issue status — remains In Review.
    """
    n = attach_screens_on_promote(d_key, d_lid)
    if n:
        post_linear_comment(d_lid, f"📎 Designs attached as resources — {n} screen(s).")
        log(f"  📎 {d_key} /promote → attached {n} screen(s)")
    else:
        log(f"  ⚠️  {d_key} /promote → no screenshots attached (see warning above)")

    body = f"""✅ Design submitted for review — {d_key}

Review the screens delivered in the comment above, then tick every box in BOTH checklists.

### Accessibility review checklist

**Human reviewer: tick every box before posting `/approve`. Gate-watcher blocks downstream propagation until both checklists are fully ticked.**

- [ ] **6. Color contrast** — verified
- [ ] **7. ARIA labels** — verified
- [ ] **8. Color-independent state** — verified
- [ ] **9. Target size 48×48** — verified

### Manual review checklist

**Human reviewer: tick every box before posting `/approve`. Gate-watcher blocks downstream propagation until both checklists are fully ticked.**

- [ ] **2. Above-the-fold information** — verified
- [ ] **4. Currency display** — verified
- [ ] **5. Action distance** — verified

---
👉 Tick every box in BOTH checklists, then post `/approve` to move to Done and unblock development."""

    if post_linear_comment(d_lid, body):
        log(f"  📋 {d_key} /promote → posted formal review checklist")
    else:
        log(f"  ⚠️  {d_key} /promote → failed to post review checklist")


def handle_slash_approve(
    d_key: str, d_lid: str, d_screen: str, state: dict,
):
    """
    /approve: validate both review checklists are fully ticked, then spawn the
    design-agent to commit the .pen file, open a PR, and move the issue to Done.
    DEV unlock is handled by the existing design_dev_map logic once the issue is Done.
    """
    approved, unchecked = check_review_approved(d_lid)

    if not approved:
        if len(unchecked) == 1 and "No comment found" in unchecked[0]:
            msg = (
                "❌ `/approve` failed — no review checklist found. "
                "The design agent must submit the In-Review comment first."
            )
        else:
            items = "\n".join(f"- {item}" for item in unchecked)
            msg = (
                f"❌ `/approve` failed — {len(unchecked)} checklist item(s) not yet ticked:\n\n"
                f"{items}\n\nTick all boxes and post `/approve` again."
            )
        post_linear_comment(d_lid, msg)
        log(f"  ⚠️  {d_key} /approve blocked — {len(unchecked)} unchecked item(s)")
        return

    approve_key = f"slash-approve-{d_key.lower()}-{datetime.now().strftime('%Y%m%d%H%M')}"

    # Flip status away from In Review before spawning — same pattern as
    # handle_slash_redesign. Without this, the generic slash-command loop's
    # only gate is "latest comment is /approve and status is In Review",
    # which stays true for every cycle the spawn is still running (an
    # /approve does real git + gh work, easily >60s), so each cycle spawns
    # ANOTHER concurrent /approve for the same issue with a fresh timestamped
    # key. Confirmed live 2026-07-20 on D-16/YOR-137: two concurrent
    # design-agent /approve spawns fired 66s apart, both attempting
    # `git checkout -b design/d-16` — only avoided a real collision because
    # both happened to die first for an unrelated reason.
    set_status(d_lid, d_key, "In Progress", "/approve command — spawning design-agent")

    task_prompt = f"""
You are handling an /approve command for design issue {d_key} ({d_lid}).

A human reviewer has approved the design. All review checklists have been verified.
Your task is to commit the approved .pen file and open a PR.

Screen: {d_screen}
Live Pencil file (the approved content lives here, on disk, right now): {PROJECT_DIR}/designs/dedun.pen

Steps:
1. Run the pre-flight gate — stop if any other D-XX is In Progress.
2. Copy the live-edited file into your worktree (see working-directory note
   below — your worktree's own checked-out copy still reflects staging's
   last commit, not today's approved edits):
   cp {PROJECT_DIR}/designs/dedun.pen designs/dedun.pen
3. git add designs/dedun.pen
4. git commit -m "design({d_key.lower()}): add approved screens for {d_screen}"
5. git branch -m design/{d_key.lower()}
6. git push -u origin design/{d_key.lower()}
7. Open the PR via `gh pr create --base staging`, title `[{d_lid}] design({d_key.lower()}): add approved {d_screen} screens`, body via heredoc using this exact template (fill in the blanks, keep every section):

```
### What does this PR do?
Commits approved Pencil screens for {d_lid} — {d_screen}. Closes Gate 1 for this screen.

### What is changing?
- `designs/dedun.pen`

### How should it be tested manually?
N/A — design file only, no runnable code.

**Expected result:** N/A

### Which are the relevant tickets?
- {d_lid}

### Are there any related PRs?
N/A

### Screenshots
See screens attached to {d_lid} in Linear.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
```

8. Post the PR URL as a comment on {d_lid} via curl commentCreate (see Linear API section below).
9. Move {d_lid} to Done via curl issueUpdate.

CRITICAL: Do not merge your own PR. Do not pick up any other design issue.
{LINEAR_API_SNIPPET}
""".strip() + _worktree_note(approve_key)

    spawn_agent("design-agent", approve_key, task_prompt, state, linear_id=d_lid, expected_state="Done",
                ticket_key=d_key, prior_status="In Review", use_worktree=True)
    log(f"  ✅ {d_key} /approve validated — spawned design-agent [{approve_key}] for git+PR")


def handle_slash_redesign(
    d_key: str, d_lid: str, d_screen: str, d_detail: str,
    redesign_prompt: str, state: dict,
):
    """
    /redesign <prompt>: move issue to In Progress and spawn design-agent to apply
    the redesign via Pencil batch_design. Branches on D-XX (page screens) vs DS-XX
    (component frames) — different naming format and scope context for each.
    """
    if not redesign_prompt:
        post_linear_comment(
            d_lid,
            "❌ `/redesign` requires a prompt. Usage:\n```\n/redesign\nYour detailed redesign instructions here.\n```",
        )
        log(f"  ⚠️  {d_key} /redesign: empty prompt — skipping")
        return

    redesign_key = f"slash-redesign-{d_key.lower()}-{datetime.now().strftime('%Y%m%d%H%M')}"
    set_status(d_lid, d_key, "In Progress", "/redesign command — spawning design-agent")

    is_ds = d_key.startswith("DS-")

    if is_ds:
        scope_line = f"Components: {d_key} components"
        frame_naming = f"[{d_key}] {{{{ComponentName}}}} — {{{{Variant}}}}"
        frame_example = f"e.g. [{d_key}] Button — Primary"
        step4 = f"4. Locate the [{d_key}] grouping frame (fill $--white). Create it if absent — all frames for this issue must be nested inside it."
        step5 = (
            f"5. Identify all existing frames nested inside [{d_key}] "
            f"(names starting with \"[{d_key}]\").\n"
            f"6. Apply the redesign prompt by regenerating affected frames via mcp__pencil__batch_design.\n"
            f"   Frame naming: \"{frame_naming}\" ({frame_example})\n"
            f"   All generated frames must be nested inside the [{d_key}] grouping frame."
        )
        step_offset = 3  # next step number after step5 block
    else:
        scope_line = f"Screen: {d_screen}\n{d_detail}"
        frame_naming = f"[{d_key}] {d_screen} — {{{{State}}}} — {{{{resolution}}}}px"
        step4 = f"4. Locate the [{d_key}] grouping frame (fill $--white). Create it if absent — all frames for this issue must be nested inside it."
        step5 = (
            f"5. Identify all existing frames nested inside [{d_key}] "
            f"(names starting with \"[{d_key}]\").\n"
            f"6. Apply the redesign prompt by regenerating affected frames via mcp__pencil__batch_design.\n"
            f"   Frame naming: \"{frame_naming}\"\n"
            f"   All generated frames must be nested inside the [{d_key}] grouping frame."
        )
        step_offset = 3

    task_prompt = f"""
You are handling a /redesign command for design issue {d_key} ({d_lid}).

{scope_line}

REDESIGN PROMPT (from human reviewer):
{redesign_prompt}

Project root: {PROJECT_DIR}
Design file: {PROJECT_DIR}/designs/dedun.pen
DESIGN.md: {DESIGN_FILE}
PTS: {cfg["pts_url"]}

Steps:
1. Call mcp__pencil__get_editor_state(include_schema: true) — verify active file is dedun.pen. Stop if not.
2. Call mcp__pencil__get_variables — use returned tokens for all visual decisions.
3. Read DESIGN.md for style rules.
{step4}
{step5}
7. Call mcp__pencil__get_screenshot for each regenerated frame.
8. Upload each screenshot to Linear (fileUpload → PUT → assetUrl).
9. Post a new "🎨 Screens delivered - vN" comment on {d_lid} via curl commentCreate
   following the Screens delivered template from your design-agent skill
   (bodyData Prosemirror JSON with inline images + rubric self-check, NO checklists).
   End with: "👉 Post /redesign <prompt> to keep iterating, or /promote when satisfied to start formal review."
10. Move {d_lid} back to In Review with priority 2 via curl issueUpdate.

CRITICAL:
- Do NOT self-approve. Move to In Review, not Done.
- Do NOT commit designs/dedun.pen — only committed on /approve.
- Never reuse prior assetUrls — always re-capture and re-upload.
- All frames must be nested inside the [{d_key}] grouping frame.
""".strip()

    spawn_agent("design-agent", redesign_key, task_prompt, state, linear_id=d_lid,
                ticket_key=d_key, prior_status="In Review")
    log(f"  🔄 {d_key} /redesign → spawned design-agent [{redesign_key}]")


def handle_slash_refresh(d_key: str, d_lid: str, state: dict):
    """/refresh: spawn design-agent to re-capture current Pencil frames and post
    an updated In-Review comment. No frame regeneration, no status change."""
    refresh_key = f"slash-refresh-{d_key.lower()}-{datetime.now().strftime('%Y%m%d%H%M')}"
    task_prompt = f"""You are handling a /refresh command for design issue {d_key} ({d_lid}).

Check whether the last delivery comment's screenshots are in sync with the current .pen file.

Your task:
1. Call mcp__pencil__get_editor_state(include_schema: true). Verify active file is dedun.pen — stop if not.
2. Locate the [{d_key}] grouping frame. Filter frames nested inside it with prefix [{d_key}] — these are the current canonical frames.
3. Call mcp__pencil__get_screenshot for each frame.
4. Compare frame count and visual content with the screenshot URLs in the last "Screens delivered" comment on {d_lid}.
   - If stale (count or content differs): upload fresh screenshots to Linear (fileUpload → PUT → collect assetUrl),
     increment vN, post a new "🎨 Screens delivered - vN" comment using the Screens delivered template
     (inline images + rubric self-check, NO checklists).
     End with: "👉 Post /redesign <prompt> to iterate, /promote to start formal review, or /refresh to re-check."
   - If up to date: post a brief comment: "✅ Screenshots are in sync with the current .pen file — no update needed."
5. Do NOT change issue status — leave it In Review.
6. Do NOT call batch_design. Do NOT commit designs/dedun.pen.

Hard constraints:
- Active file gate: stop if dedun.pen is not open.
- Never reuse prior assetUrls.
- Never commit the .pen file.
- Do not change issue state.
"""
    spawn_agent("design-agent", refresh_key, task_prompt, state, linear_id=d_lid)
    log(f"  🔄 {d_key} /refresh → spawned design-agent [{refresh_key}]")


def _is_pending_in_queue(spawn_key: str) -> bool:
    """True if spawn_key exists in pending-agents.json with status != 'done'."""
    if not PENDING_AGENTS.exists():
        return False
    try:
        pending = json.loads(PENDING_AGENTS.read_text())
        return any(t.get("task_id") == spawn_key and t.get("status") != "done" for t in pending)
    except Exception:
        return False


REJECTION_KEYWORDS = ("❌", "rework", "rejected", "changes requested", "not approved")


def has_rejection_signal(linear_id: str) -> bool:
    """
    Returns True if the issue's comment history shows a real design rejection:
    - any comment contains explicit rejection keywords, OR
    - the latest review comment has unticked checklist items.
    Returns False for clean-reset transitions (all boxes ticked, no keywords).
    Fails open: if comments can't be fetched, assumes rejection to avoid silently
    dropping a real rework request.
    """
    try:
        data = _gql("""
            query($id: String!) {
              issue(id: $id) {
                comments { nodes { body createdAt } }
              }
            }
        """, {"id": linear_id})
        nodes = (data.get("data") or {}).get("issue", {}).get("comments", {}).get("nodes", [])
        if not nodes:
            return False
        for c in nodes:
            body = (c.get("body") or "").lower()
            if any(kw in body for kw in REJECTION_KEYWORDS):
                return True
        for c in sorted(nodes, key=lambda x: x.get("createdAt", ""), reverse=True):
            body = c.get("body", "") or ""
            if all(m in body for m in REVIEW_SECTION_MARKERS):
                return "- [ ]" in body
        return False
    except Exception as e:
        log(f"  WARN: could not check rejection signal for {linear_id} — {e}")
        return True  # fail open


def _recent_spawn_for_key(key: str, state: dict, within_seconds: int = 180) -> bool:
    """True if any spawn key containing this ticket key (case-insensitive) was
    recorded within the last `within_seconds`. Spawn keys embed a YYYYMMDDHHMM
    timestamp suffix (e.g. redesign-d-21-202607251450, slash-approve-d-21-...).

    Guards the "design feedback → re-queue design agent" edge-trigger against
    firing on a status flip its own earlier action (or another spawn's revert)
    caused a cycle or two ago — the state snapshot compared against there is up
    to one full cycle stale, so ANY In Review -> In Progress -> In Review
    round-trip within that window reads as a fresh rejection, regardless of
    what actually caused it (confirmed live 2026-07-25 on D-21: fired once
    right after a /redesign spawn, and again after an unrelated /approve
    spawn's failure got reverted — I-72)."""
    key_lower = key.lower()
    now = datetime.now()
    for spawn_key in state.get("spawned", []):
        if key_lower not in spawn_key.lower():
            continue
        m = re.search(r"(\d{12})$", spawn_key)
        if not m:
            continue
        try:
            ts = datetime.strptime(m.group(1), "%Y%m%d%H%M")
        except ValueError:
            continue
        if (now - ts).total_seconds() <= within_seconds:
            return True
    return False


def _get_github_pr_url(linear_id: str) -> str | None:
    """Return the first GitHub PR URL attached to the given Linear issue, or None."""
    try:
        data = _gql("""
            query($id: String!) {
              issue(id: $id) {
                attachments { nodes { url } }
              }
            }
        """, {"id": linear_id})
        nodes = (data.get("data") or {}).get("issue", {}).get("attachments", {}).get("nodes", [])
        for node in nodes:
            url = node.get("url", "")
            if "github.com" in url and "/pull/" in url:
                return url
        return None
    except Exception as e:
        log(f"  WARN: could not fetch attachments for {linear_id} — {e}")
        return None


def propagate_merged_prs(issues: list[dict], issue_map: dict) -> int:
    """
    For every tracked issue currently 'In Review', check if its linked GitHub
    PR has been merged. If so, move the Linear issue to Done — unless it left
    a Supabase migration unapplied (see is_migration_resolved()), in which
    case Done is hard-blocked and the ticket stays at In Review until a human
    resolves it via /apply-migration.
    Returns the number of issues propagated (blocked tickets don't count).
    """
    reverse_map = {v: k for k, v in issue_map.items()}
    in_review = [i for i in issues if i.get("status") == "In Review" and i["id"] in reverse_map]
    propagated = 0
    for issue in in_review:
        lid = issue["id"]
        key = reverse_map[lid]
        pr_url = _get_github_pr_url(lid)
        if not pr_url:
            continue
        try:
            result = subprocess.run(
                ["gh", "pr", "view", pr_url, "--json", "state,mergedAt"],
                capture_output=True, text=True, timeout=15,
            )
            if result.returncode != 0:
                continue
            pr_data = json.loads(result.stdout)
            if pr_data.get("state") == "MERGED":
                # A merged PR says nothing about whether a pending Supabase
                # migration it left unapplied actually landed — hard-block
                # Done until is_migration_resolved() confirms it did (or
                # confirms there was never one). Confirmed live 2026-07-27,
                # YOR-212: DEV-31's push_subscriptions migration was flagged
                # pending, the PR merged, this exact code path moved the
                # ticket to Done anyway — every push-notification write on
                # staging then failed identically until a human noticed.
                if not is_migration_resolved(lid):
                    path = get_pending_migration_path(lid)
                    blocked_marker = f"🚫 Blocked on unapplied migration: `{path}`"
                    try:
                        _data = _gql("""
                            query($id: String!) { issue(id: $id) { comments { nodes { body } } } }
                        """, {"id": lid})
                        _nodes = (_data.get("data") or {}).get("issue", {}).get("comments", {}).get("nodes", [])
                    except Exception:
                        _nodes = []
                    already_blocked = any(blocked_marker in (c.get("body") or "") for c in _nodes)
                    if not already_blocked:
                        post_linear_comment(
                            lid,
                            f"{blocked_marker}\n\n"
                            "The PR for this ticket merged, but it left a Supabase migration "
                            "unapplied and no confirmation that it landed yet. Staying at "
                            "**In Review** — Done is blocked until a human posts `/apply-migration` "
                            "(or applies it manually and posts the confirmation marker) so this "
                            "doesn't ship silently broken, same as happened live on YOR-212."
                        )
                    log(f"  🚫 {key} ({lid}): PR merged but migration unresolved — blocking Done")
                    continue
                log(f"  🔀 {key} ({lid}): PR merged on GitHub → Done")
                set_status(lid, key, "Done", "PR merged on GitHub")
                propagated += 1
        except Exception as e:
            log(f"  WARN: could not check PR for {lid} — {e}")
    return propagated


def get_status(linear_id: str, issues: list[dict]) -> str | None:
    for issue in issues:
        if issue.get("id") == linear_id:
            return issue.get("status")
    return None


# PRIORITY RULE: Never set Urgent (priority=1). Maximum is High (priority=2).
# Urgent is reserved exclusively for production hotfixes — never for regular pipeline work.
def set_status(linear_id: str, internal_key: str, new_status: str, reason: str):
    log(f"  → {internal_key} ({linear_id}): → {new_status}  [{reason}]")
    try:
        # Resolve issue UUID from identifier (e.g. YOR-18)
        issue_data = _gql("""
            query($id: String!) { issue(id: $id) { id } }
        """, {"id": linear_id})
        issue_uuid = (issue_data.get("data") or {}).get("issue", {}).get("id")
        if not issue_uuid:
            log(f"  ERROR: could not resolve UUID for {linear_id}")
            return
        state_id = _get_state_id(new_status, _TEAM_ID)
        if not state_id:
            log(f"  ERROR: unknown state '{new_status}' for {linear_id}")
            return
        _gql("""
            mutation($id: String!, $stateId: String!) {
              issueUpdate(id: $id, input: { stateId: $stateId }) {
                success
              }
            }
        """, {"id": issue_uuid, "stateId": state_id})
    except Exception as e:
        log(f"  ERROR updating {linear_id}: {e}")


# ── State ─────────────────────────────────────────────────────────────────────

_TITLE_PREFIX_RE = re.compile(r"^\[([A-Za-z0-9-]+)\]")


def build_map_from_issues(issues: list[dict]) -> dict:
    """Derive the ticket-key -> Linear identifier map directly from issue
    titles, replacing gate-watcher-map.json as the source of truth. Every
    issue in this project follows "[PREFIX-XX] Title" (confirmed with zero
    exceptions across 100+ tickets), including the four Gate 0 issues —
    renumbered 2026-08-01 from a shared literal "[G0]" tag to individual
    [G-01]..[G-04] tags (YOR-5..YOR-8), so they no longer need the
    ascending-identifier-order disambiguation the old shared tag required.
    """
    m: dict[str, str] = {}
    for issue in issues:
        match = _TITLE_PREFIX_RE.match(issue["title"].strip())
        if not match:
            continue
        prefix = match.group(1)
        m[prefix] = issue["id"]

    return m


def save_map(m: dict):
    """Persist the auto-generated map so it stays a readable/diffable
    artifact even though it's no longer hand-edited."""
    MAP_FILE.write_text(json.dumps(dict(sorted(m.items())), indent=2))


_CONFIG_KEY_RE = re.compile(r"^(?:D|DS|DEV|Q|I|BUG|G)-\d+$")


def _collect_referenced_keys(node) -> set[str]:
    """Recursively walk gate-watcher-config.json's structure, collecting
    every internal ticket-key-shaped string (D-01, DS-07, DEV-23, ...) it
    references — used as a drift lint against the auto-generated map."""
    found: set[str] = set()
    if isinstance(node, dict):
        for k, v in node.items():
            if isinstance(k, str) and _CONFIG_KEY_RE.match(k):
                found.add(k)
            found |= _collect_referenced_keys(v)
    elif isinstance(node, list):
        for item in node:
            found |= _collect_referenced_keys(item)
    elif isinstance(node, str) and _CONFIG_KEY_RE.match(node):
        found.add(node)
    return found


def load_map() -> dict:
    """Fallback only — used if a cycle somehow runs with zero fetched
    issues. Normal operation always uses build_map_from_issues() against
    live data."""
    if not MAP_FILE.exists():
        log("ERROR: gate-watcher-map.json not found and no issues fetched")
        sys.exit(1)
    return json.loads(MAP_FILE.read_text())


def load_state() -> dict:
    if STATE_FILE.exists():
        return json.loads(STATE_FILE.read_text())
    return {}


def save_state(state: dict):
    if DRY_RUN:
        return
    STATE_FILE.write_text(json.dumps(state, indent=2))


# ── Agent task prompts ────────────────────────────────────────────────────────

def prompt_design(key: str, linear_id: str, screen: str, details: str) -> str:
    """Focused prompt for a single design issue — runs in its own serial agent."""
    comments = fetch_comments(linear_id)
    feedback_section = f"\n\n{comments}" if comments else ""
    revision_note = (
        "\n\nThis is a REVISION — address every point in the feedback above before "
        "moving to In Review."
        if comments else ""
    )
    return f"""
Gate 0 has been cleared for the Dedun {cfg["sub_app"]} sub-app.
You are working on ONE design issue: {key} ({linear_id}).

Screen: {screen}
{details}{feedback_section}

Design references (read before starting):
- PTS: {cfg["pts_url"]}
- DESIGN: {DESIGN_FILE}

Steps:
1. Read DESIGN.md for palette, typography and component rules. If it does not exist yet, stop and report it.
2. Read the PTS sections relevant to this screen.
3. Open/create the .pen file via mcp__pencil__open_document. Call mcp__pencil__get_editor_state to
   check existing frames. Locate the [{key}] grouping frame (fill $--white) — create it if absent.
   All frames for this issue must be nested inside it. Filter nested frames for names starting with
   "[{key}]". Parse the normalized title format "[{key}] {{ScreenName}} — {{State}} — {{resolution}}px"
   to identify which State+resolution combinations already exist. Only generate missing frames via
   mcp__pencil__batch_design — skip frames that already exist, nest all new frames inside [{key}].
   Use title format "[{key}] {{ScreenName}} — {{State}} — {{resolution}}px" (States: Initial, Error,
   Filled, Confirm, Preview; Resolutions: 320px, 820px, 1440px).
4. Capture screenshots of each frame with mcp__pencil__get_screenshot.
5. Move {linear_id} to 'In Review' with priority 2 (High) via curl issueUpdate (see Linear API section below).
6. Post the In-Review comment to {linear_id} via curl commentCreate using the template from your design-agent skill.

Do NOT commit designs/dedun.pen at any point in this task — per the design-agent skill, the
.pen file is only ever committed on human /approve, never during generation.

IMPORTANT:
- This is your ONLY task — do not pick up another design issue after finishing.
- Never mark the issue as Done yourself. Only 'In Review'.
- Iterate Pencil frames until the screens faithfully match DESIGN.md tokens.{revision_note}
{LINEAR_API_SNIPPET}
""".strip()


def prompt_ds(key: str, linear_id: str) -> str:
    """Focused prompt for a single DS-XX component issue — runs in its own serial agent.

    Unlike prompt_design(), there's no per-entry screen/detail in config (ds_issues is
    just {key: linear_id}) — the component list already lives in the Linear issue's own
    description (see design-agent skill / PO agent conventions), so the agent reads it
    directly instead of it being pre-extracted here.
    """
    comments = fetch_comments(linear_id)
    feedback_section = f"\n\n{comments}" if comments else ""
    revision_note = (
        "\n\nThis is a REVISION — address every point in the feedback above before "
        "moving to In Review."
        if comments else ""
    )
    return f"""
Gate 0 has been cleared for the Dedun {cfg["sub_app"]} sub-app.
You are working on ONE design issue: {key} ({linear_id}) — a component set, not a screen.

Read {linear_id}'s full description in Linear first (curl issue query, see Linear API section
below) — it lists the exact component frames to generate under "Scope".{feedback_section}

Design references (read before starting):
- PTS: {cfg["pts_url"]}
- DESIGN: {DESIGN_FILE}

Steps:
1. Read DESIGN.md. If it does not exist and this issue is the design-system genesis (DS-01),
   propose it following your design-agent skill; otherwise stop and report it.
2. Read {linear_id}'s description for the component list and acceptance criteria.
3. Open/create the .pen file via mcp__pencil__open_document. Call mcp__pencil__get_editor_state to
   check existing frames. Locate the [{key}] grouping frame (fill $--white) — create it if absent.
   All frames for this issue must be nested inside it. Use title format
   "[{key}] {{ComponentName}} — {{Variant}}". Only generate frames that don't already exist.
4. Capture screenshots of each frame with mcp__pencil__get_screenshot.
5. Move {linear_id} to 'In Review' with priority 2 (High) via curl issueUpdate (see Linear API section below).
6. Post the In-Review comment to {linear_id} via curl commentCreate using the template from your design-agent skill.

Do NOT commit designs/dedun.pen at any point in this task — per the design-agent skill, the
.pen file is only ever committed on human /approve, never during generation.

IMPORTANT:
- This is your ONLY task — do not pick up another design issue after finishing.
- Never mark the issue as Done yourself. Only 'In Review'.
- Iterate Pencil frames until the components faithfully match DESIGN.md tokens.{revision_note}
{LINEAR_API_SNIPPET}
""".strip()


# Design issue catalogue — loaded from gate-watcher-config.json
# Format per entry: [key, linear_id, screen_title, detail]
DESIGN_ISSUES: list[tuple[str, str, str, str]] = [
    tuple(entry) for entry in cfg.get("design_issues", [])
]


def prompt_qa_setup(linear_id: str) -> str:
    return f"""
Your job is to complete Q-01 ({linear_id}): set up the test frameworks.

This is scaffold only — no feature tests yet. Read the issue description for acceptance criteria.

Project root: {PROJECT_DIR}

Steps:
1. Add Vitest (unit) and @playwright/test (e2e) with pnpm.
2. Add playwright.config.ts targeting the VERCEL_URL env var (fallback http://localhost:3000).
3. Add one passing unit test and tests/e2e/smoke.spec.ts.
4. Add "test" and "test:e2e" scripts to package.json.
5. Open a PR targeting **staging**, titled `[{linear_id}] test(setup): add vitest and playwright`.
6. Move {linear_id} to 'In Review' and comment with the PR link. Do not merge your own PR.
{LINEAR_API_SNIPPET}
""".strip()


SCREENSHOTS_DIR = Path(__file__).parent / "design-screenshots"


def _fetch_attachments(lid: str) -> list[dict]:
    """Return attachment nodes [{url, title}] for a Linear issue ID, or [] on failure."""
    try:
        data = _gql("""
            query($id: String!) {
              issue(id: $id) { attachments { nodes { url title } } }
            }
        """, {"id": lid})
        return (data.get("data") or {}).get("issue", {}).get("attachments", {}).get("nodes", []) or []
    except Exception as e:
        log(f"  WARN: could not fetch attachments for {lid} — {e}")
        return []


def _download_attachments(attachments: list[dict], issue_key: str) -> list[dict]:
    """Download attachment images to SCREENSHOTS_DIR/{issue_key}/, return [{title, path}]."""
    dest_dir = SCREENSHOTS_DIR / issue_key
    dest_dir.mkdir(parents=True, exist_ok=True)
    result = []
    for att in attachments:
        url   = att.get("url", "")
        title = att.get("title", "untitled")
        # Attachments can point anywhere (PR links, third-party sites). The API key
        # goes only to Linear's own upload host, and only over https.
        parts = urllib.parse.urlsplit(url)
        if parts.scheme != "https" or parts.netloc != "uploads.linear.app":
            continue
        safe_name = "".join(c if c.isalnum() or c in "-_ " else "_" for c in title).strip().replace(" ", "_") + ".png"
        dest = dest_dir / safe_name
        try:
            req = urllib.request.Request(url)
            # Unredirected: urllib must not forward the key if Linear redirects elsewhere.
            req.add_unredirected_header("Authorization", LINEAR_API_KEY)
            with urllib.request.urlopen(req, timeout=20) as r:
                dest.write_bytes(r.read())
            result.append({"title": title, "path": str(dest)})
        except Exception as e:
            log(f"  WARN: could not download {title} — {e}")
    return result


def _design_ref_for_dev(dev_key: str) -> str:
    """Download D-XX and DS-XX screenshots locally; return prompt snippet with local paths."""
    # Resolve DEV-XX → D-XX
    dev_to_d = {v[0]: d_key for d_key, v in cfg.get("design_dev_map", {}).items()}
    d_key = dev_to_d.get(dev_key)
    if not d_key:
        return ""

    # Resolve D-XX → YOR-ID
    d_lid = next((row[1] for row in cfg.get("design_issues", []) if row[0] == d_key), None)
    if not d_lid:
        return ""

    # Resolve D-XX → DS-XX → YOR-ID
    ds_key = cfg.get("d_to_ds_map", {}).get(d_key)
    ds_lid = cfg.get("ds_issues", {}).get(ds_key) if ds_key else None

    # Fetch metadata then download
    d_files  = _download_attachments(_fetch_attachments(d_lid),  d_key)
    ds_files = _download_attachments(_fetch_attachments(ds_lid), ds_key) if ds_lid else []

    if not d_files and not ds_files:
        return ""

    lines = [
        "## Visual contract — REQUIRED before writing any code",
        "",
        "Screenshots have been downloaded locally. Use the Read tool on each path below to",
        "view them before writing any code. They are the pixel-perfect spec.",
        "DESIGN.md governs CSS token names only — not layout or visual hierarchy.",
        "",
    ]

    if d_files:
        lines.append(f"### Screen designs — {d_key} [PRIMARY]")
        for f in d_files:
            lines.append(f"- {f['title']}: Read(\"{Path(f['path']).resolve()}\")")
        lines.append("")

    if ds_files:
        lines.append(f"### Design system components — {ds_key} [SECONDARY]")
        for f in ds_files:
            lines.append(f"- {f['title']}: Read(\"{Path(f['path']).resolve()}\")")
        lines.append("")

    return "\n".join(lines).strip()


def prompt_fe(issue_key: str, linear_id: str, description: str, deps: str) -> str:
    design_ref = _design_ref_for_dev(issue_key)
    comments = fetch_comments(linear_id)
    feedback_section = f"\n\n{comments}" if comments else ""
    return f"""
Linear issue {issue_key} ({linear_id}) has moved to Todo — this is your task.

{issue_key}: {description}

Project root: {PROJECT_DIR}
PTS: {cfg["pts_url"]}
DESIGN: {DESIGN_FILE}

Dependencies already Done: {deps}

{design_ref}{feedback_section}

Read AGENTS.md and CLAUDE.md for full stack constraints.

If any comment above is guidance from a human responding to a question this
task previously raised, treat it as authoritative and proceed accordingly —
don't re-raise the same question.

When done:
1. Open a PR targeting **staging** (`--base staging`):
   - Title: `[{linear_id}] feat(<scope>): <imperative description>` — use the Linear identifier, not the pipeline tag.
   - Body: use the template below, filling every placeholder. Pass it via heredoc to `gh pr create --body "$(cat <<'EOF' ... EOF)"`.

PR body template (fill all fields — write N/A if a section does not apply):

### What does this PR do?
Brief description of what {issue_key} implements and its business impact.

### What is changing?
- List every file or directory modified (bullet per entry)

### How should it be tested manually?
- Step-by-step user-flow to verify the implementation

**Expected result:** Describe what the user should see when testing correctly.

### Which are the relevant tickets?
- {linear_id}

### Are there any related PRs?
- Link to corresponding D-XX PR if one exists, otherwise N/A

### Screenshots
N/A

🤖 Generated with [Claude Code](https://claude.com/claude-code)
2. Move {linear_id} to **'In Review'** in Linear via curl:
   ```
   curl -s -X POST https://api.linear.app/graphql \
     -H "Authorization: $LINEAR_API_KEY" -H "Content-Type: application/json" \
     -d '{{"query":"mutation($id:String!,$s:String!){{issueUpdate(id:$id,input:{{stateId:$s}}){{success}}}}","variables":{{"id":"{linear_id}","s":"<in-review-state-id>"}}}}'
   ```
3. Post a comment on {linear_id} via curl commentCreate:
   ```
   👀 FE Agent — {issue_key} ready for review

   **What was implemented:** [brief description]
   **PR:** [PR link]
   **Depends on:** {deps}

   ---
   👉 TL: please review and merge the PR to staging, then move to **Done**.
   ```

Do not merge your own PR.
{LINEAR_API_SNIPPET}
""".strip()


def prompt_release(q_key: str, rel: dict) -> str:
    version      = rel["version"]
    name         = rel["name"]
    dev_issues   = rel.get("dev_issues", [])
    design_issues = rel.get("design_issues", [])
    infra_issues = rel.get("infra_issues", [])
    team_id      = _TEAM_ID

    dev_lines    = "\n".join(f"- {k}" for k in dev_issues)
    design_lines = "\n".join(f"- {k}" for k in design_issues)
    infra_lines  = "\n".join(f"- {k}" for k in infra_issues)

    changelog = f"""## v{version} — {name}

### Features
{dev_lines}

### Design
{design_lines}

### Infrastructure
{infra_lines}"""

    return f"""
{q_key} has passed — all tests green. Your task is to cut release v{version} for the Dedun {cfg["sub_app"]} sub-app.

Project root: {PROJECT_DIR}
Version: v{version}
Release name: {name}

## What's included

{changelog}

## Steps

1. **Create a Linear release issue** via curl issueCreate (see Linear API section below):
   - Team: {team_id}
   - Project: {_PROJECT_IDS[0]}
   - Title: `Release v{version} — {name}`
   - Priority: 2 (High)
   - Description (use exactly):
{changelog}

   Save the returned issue identifier (e.g. DED-XX) — you will need it for the PR title.

2. **Create and push the git tag** (your worktree is already at staging's tip — see working-directory note below, no checkout/pull needed):
   ```
   git tag -a v{version} -m "v{version} — {name}"
   git push origin v{version}
   ```

3. **Open the staging → main PR** using `gh pr create`:
   ```
   gh pr create \\
     --base main \\
     --head staging \\
     --title "[DED-XX] release(v{version}): {name}" \\
     --body "$(cat <<'BODY'
## v{version} — {name}

{changelog}

### Commit range
$(git log --oneline origin/main..origin/staging)

🤖 Generated with [Claude Code](https://claude.com/claude-code)
BODY
)"
   ```
   Replace `DED-XX` with the issue identifier from step 1.

4. **Create the GitHub Release** using `gh release create`:
   ```
   gh release create v{version} \\
     --title "v{version} — {name}" \\
     --notes "$(cat <<'NOTES'
{changelog}

**Full changelog:** compare/$(git describe --tags --abbrev=0 HEAD^)...v{version}
NOTES
)"
   ```
   If no previous tag exists, omit the full changelog line.

5. **Post a comment** on the Linear release issue (from step 1) via curl commentCreate:
   ```
   🚀 Release v{version} cut

   **Tag:** v{version}
   **PR:** [link from step 3]
   **GitHub Release:** [link from step 4]

   👉 Review and merge the PR to deploy to production. Do not self-merge.
   ```

6. **Move the release issue to In Review** via curl issueUpdate.

CRITICAL:
- Do not merge the PR yourself.
- Do not skip creating the Linear issue — the identifier is needed for the PR title.
- If a previous tag exists, derive the prior tag with `git describe --tags --abbrev=0 HEAD^` for the changelog range.
{LINEAR_API_SNIPPET}
""".strip()


def prompt_qa_test(issue_key: str, linear_id: str, description: str, feature_issues: str) -> str:
    comments = fetch_comments(linear_id)
    feedback_section = f"\n\n{comments}" if comments else ""
    return f"""
Linear issue {issue_key} ({linear_id}) has moved to Todo — this is your QA task.

{issue_key}: {description}

Features being tested (now Done): {feature_issues}

Project root: {PROJECT_DIR}
Tests dir: {PROJECT_DIR}/tests/e2e/

Staging URL: {cfg["staging_url"]}
Test credentials: read from .env.local{feedback_section}

Test against staging, not production — per the merge flow (feat/dev-XX → PR →
staging → validate on Vercel staging preview → PR → main), this feature has
only merged as far as staging when its QA suite runs. Production doesn't yet
have this code.

If any comment above is guidance from a human responding to a question this
task previously raised, treat it as authoritative and proceed accordingly —
don't re-raise the same question.

Write Playwright E2E tests for this feature:
1. Navigate using the staging URL above. Use the test credentials for any login/register flows.
2. Cover the happy path and at least one edge case.
3. Use stable selectors (data-testid, ARIA roles) — no brittle CSS class selectors.
4. Each assertion must be explicit (no timing-dependent waits).
5. Run the tests to confirm they pass.
6. If a bug is found, create a Linear bug issue with: steps to reproduce,
   expected vs actual, and a screenshot attached.
7. Commit and open a PR — do not move to Done yet, a human must merge first:
   a. git branch -m test/{issue_key.lower()}-<short-slug>
   b. git add tests/e2e/<your-test-file>.spec.ts (and any fixture changes)
   c. git commit -m "test({issue_key.lower()}): <imperative summary> ({{n}} tests)"
   d. git push -u origin test/{issue_key.lower()}-<short-slug>
   e. Open the PR via `gh pr create --base staging`:
      - Title: `[{linear_id}] test({issue_key.lower()}): <imperative summary>` — use the Linear identifier, not the pipeline tag.
      - Body via heredoc:

```
### What does this PR do?
Adds the {issue_key} E2E test suite: {description}

### What is changing?
- List every test file or fixture added/modified (bullet per entry)

### How should it be tested manually?
`pnpm exec playwright test tests/e2e/<your-test-file>.spec.ts` against staging.

**Expected result:** All tests pass.

### Which are the relevant tickets?
- {linear_id}

### Are there any related PRs?
- Link to the corresponding DEV-XX PR(s) if applicable, otherwise N/A

### Screenshots
N/A

🤖 Generated with [Claude Code](https://claude.com/claude-code)
```

8. Move {linear_id} to **'In Review'** in Linear via curl:
   curl -s -X POST https://api.linear.app/graphql \
     -H "Authorization: $LINEAR_API_KEY" -H "Content-Type: application/json" \
     -d '{{"query":"mutation($id:String!,$s:String!){{issueUpdate(id:$id,input:{{stateId:$s}}){{success}}}}","variables":{{"id":"{linear_id}","s":"<in-review-state-id>"}}}}'
9. Post a comment on {linear_id} via curl commentCreate:

   ✅ QA Agent — {issue_key} ready for review
   **Tests written:** [list test file(s) created]
   **Coverage:** [happy path + edge cases tested]
   **Bugs found:** [list bug issue keys if any, or "None"]
   **PR:** [PR link]

   ---
   👉 A human must review and merge the PR to staging — issue moves to Done automatically once merged.

Do not merge your own PR. Do not move {linear_id} to Done yourself — the pipeline moves it to Done automatically once the PR merges.
{LINEAR_API_SNIPPET}
""".strip()


# ── Roadmap doc sync (YOR-166) ───────────────────────────────────────────────
# Roadmap frontmatter previously only got updated by an interactive session
# remembering to do it at the end — confirmed 2026-07-22: the doc still said
# "Cart page (D-03/DS-03) next" and last_session_date 2026-07-13 nine days
# after Cart had actually shipped, misleading session-start.py the whole
# time. This mirrors that staleness check into every gate-watcher cycle
# instead of relying on session-end discipline.

ROADMAP_DOC_ID = cfg["roadmap_doc_id"]

_FRONTMATTER_RE = re.compile(r'(```yaml\n---\n)(.*?)(\n---\n```)', re.DOTALL)


def fetch_document_content(doc_id: str) -> str:
    try:
        data = _gql("""
            query($id: String!) {
              document(id: $id) { content }
            }
        """, {"id": doc_id})
        return ((data.get("data") or {}).get("document") or {}).get("content", "")
    except Exception as e:
        log(f"  WARN: could not fetch Roadmap doc — {e}")
        return ""


def update_document_content(doc_id: str, content: str) -> bool:
    try:
        resp = _gql("""
            mutation($id: String!, $content: String!) {
              documentUpdate(id: $id, input: { content: $content }) {
                success
              }
            }
        """, {"id": doc_id, "content": content})
        return bool((resp.get("data") or {}).get("documentUpdate", {}).get("success"))
    except Exception as e:
        log(f"  WARN: could not update Roadmap doc — {e}")
        return False


def _replace_frontmatter_field(fm_block: str, key: str, new_lines: list[str]) -> str:
    """Replace (or append) a single top-level key's lines inside a YAML
    frontmatter block's raw text (the text between the `---` markers,
    exclusive). new_lines is the full replacement, e.g. ["blockers: []"]
    or ["next_action: |", "  line one", "  line two"]. Every other key is
    passed through untouched, byte-for-byte, so hand-written fields never
    get mangled by this round-trip."""
    lines = fm_block.splitlines()
    out: list[str] = []
    i = 0
    replaced = False
    while i < len(lines):
        line = lines[i]
        match = re.match(r'^([\w][\w_-]*):', line)
        if match and match.group(1) == key:
            out.extend(new_lines)
            replaced = True
            i += 1
            while i < len(lines) and (lines[i].startswith("  ") or lines[i].strip() == ""):
                i += 1
            continue
        out.append(line)
        i += 1
    if not replaced:
        out.extend(new_lines)
    return "\n".join(out)


def _compute_next_action(issues: list[dict], m: dict) -> str:
    """One line per Todo-and-unblocked ticket, sourced directly from live
    Linear state (title + status) — mechanical, no hand-written narrative."""
    _issue_by_id = {i["id"]: i for i in issues}

    def _sort_key(key: str):
        prefix, _, num = key.rpartition("-")
        return (prefix, int(num) if num.isdigit() else 0)

    lines = []
    for key in sorted(m, key=_sort_key):
        lid = m[key]
        issue = _issue_by_id.get(lid)
        if not issue or issue.get("status") != "Todo":
            continue
        blockers = issue.get("blocked_by") or []
        if blockers and not all(_issue_by_id.get(b, {}).get("status") == "Done" for b in blockers):
            continue
        title = re.sub(r'^\[[\w-]+\]\s*', "", issue.get("title", "")).strip()
        lines.append(f"{key} ({lid}, {title}) — Todo, unblocked")
    if not lines:
        return "Nothing Todo+unblocked right now — check Backlog for what's gating the next ticket."
    return "\n".join(lines)


def _compute_blockers(state: dict) -> list[str]:
    """Any spawn currently escalated (awaiting a human reply) is a real,
    mechanical blocker signal — see _escalate()/check_escalated_replies()."""
    out = []
    for spawn_key, info in state.get("running", {}).items():
        if info.get("escalated_at"):
            ticket = info.get("ticket_key") or spawn_key
            out.append(
                f"{ticket} escalated — awaiting human reply "
                f"(see Linear comment on {info.get('linear_id', '?')})"
            )
    return out


def sync_roadmap_frontmatter(state: dict, issues: list[dict], m: dict) -> bool:
    """Keep the Roadmap doc's next_action / blockers / last_watcher_sync
    frontmatter fields in sync with live Linear state every cycle, so
    session-start.py never shows stale data regardless of whether an
    interactive session remembered to hand-update it.

    Deliberately does NOT touch active_phase / active_phase_label /
    active_substage / last_session_date, or any prose below the
    frontmatter — those carry hand-written narrative (session recaps,
    architecture decisions) that can't be mechanically derived without
    destroying real context; still hand-updated at session end. Only
    writes when the computed fields actually changed, to avoid doc churn
    every cycle."""
    content = fetch_document_content(ROADMAP_DOC_ID)
    if not content:
        return False
    match = _FRONTMATTER_RE.search(content)
    if not match:
        log("  WARN: Roadmap doc frontmatter block not found — skipping sync")
        return False
    fm_block = match.group(2)

    next_action = _compute_next_action(issues, m)
    blockers = _compute_blockers(state)
    sync_ts = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")

    na_lines = ["next_action: |"] + [f"  {line}" for line in next_action.splitlines()]
    bl_lines = (["blockers:"] + [f'  - "{b}"' for b in blockers]) if blockers else ["blockers: []"]
    sync_lines = [f'last_watcher_sync: "{sync_ts}"']

    new_fm = fm_block
    new_fm = _replace_frontmatter_field(new_fm, "next_action", na_lines)
    new_fm = _replace_frontmatter_field(new_fm, "blockers", bl_lines)
    new_fm = _replace_frontmatter_field(new_fm, "last_watcher_sync", sync_lines)

    # Compare ignoring the timestamp field — otherwise it always "changes"
    # and every cycle would write, defeating the churn guard.
    def _without_sync_ts(text: str) -> str:
        return re.sub(r'last_watcher_sync: ".*?"', "last_watcher_sync: TS", text)

    if _without_sync_ts(new_fm) == _without_sync_ts(fm_block):
        return False

    new_content = content[:match.start(2)] + new_fm + content[match.end(2):]
    if not update_document_content(ROADMAP_DOC_ID, new_content):
        return False
    log("  📋 Roadmap frontmatter synced (next_action/blockers/last_watcher_sync)")
    return True


# ── Main cycle ────────────────────────────────────────────────────────────────

def run_cycle():
    log("── Cycle start ──────────────────────────────")
    state = load_state()

    issues = fetch_issues()
    if not issues:
        log("── Cycle end: no issues fetched ────────────────────────────")
        return
    log(f"  Fetched {len(issues)} issues")

    m = build_map_from_issues(issues) or load_map()
    save_map(m)

    missing = _collect_referenced_keys(cfg) - set(m.keys())
    if missing:
        log(f"  ⚠️  config references {len(missing)} key(s) not found in any issue title: {sorted(missing)}")

    if DRY_RUN:
        log("  DRY RUN — not armed: no Linear writes, no spawns, no saved state")
    else:
        reap_stale_spawns(state, issues)
        check_escalated_replies(state)

    def st(key: str) -> str | None:
        lid = m.get(key)
        return get_status(lid, issues) if lid else None

    def is_done(key: str) -> bool:
        return st(key) == "Done"

    def is_todo(key: str) -> bool:
        return st(key) == "Todo"

    def was(key: str, target: str) -> bool:
        return state.get(key) == target

    def just_became(key: str, target: str) -> bool:
        return st(key) == target and not was(key, target)

    actions = 0

    # ── Merged PRs → Done ─────────────────────────────────────────────────────
    actions += propagate_merged_prs(issues, m)

    # ── Gate 0 cleared → spawn Design + TL + QA-setup ────────────────────────
    g0_keys = cfg["gate0_issues"]
    if all(is_done(k) for k in g0_keys):
        if not state.get("gate0_cleared"):
            log("  ✅ Gate 0 CLEARED")
            state["gate0_cleared"] = True
            actions += 1

        # Spawn ONE design agent at a time — gate blocks if any D-XX is In
        # Progress/In Review (avoid concurrent work), or if its DS-XX
        # blocker isn't Done yet (components-before-screen convention).
        _d_to_ds  = cfg.get("d_to_ds_map", {})
        _ds_lids  = cfg.get("ds_issues", {})
        _design_dev_map = cfg.get("design_dev_map", {})  # {"D-01": ["DEV-01", [...]], ...}
        _fe_issues = {k: v[0] for k, v in cfg.get("fe_issues", {}).items()}  # DEV-XX → linear_id
        _design_in_flight = [
            (d_key, st(d_key)) for d_key, _, _, _ in DESIGN_ISSUES
            if st(d_key) in ("In Progress", "In Review")
        ]

        def _feature_chain_done(dev_key: str | None) -> tuple[bool, str]:
            """dev_key's own DEV-XX Done, AND every Q-XX that lists dev_key
            among its deps also Done — not just the design-adjacent DEV-XX.
            A feature's dependency graph can span multiple DEV-XX (e.g.
            Cart = DEV-03 + DEV-06, gated together by Q-04) that
            design_dev_map's single D-XX→DEV-XX entry doesn't capture;
            checking the gating Q-XX(s) picks up the rest transitively,
            since QA can't be Done while its own deps aren't. Confirmed
            2026-07-18: DS-04 pre-emptively auto-spawned while Cart's
            DEV-03/DEV-06/Q-04 were still in flight — this closes that gap
            for both the DS-XX auto-spawn and the D-XX spawn loop below."""
            if not dev_key:
                return True, ""
            dev_lid = _fe_issues.get(dev_key)
            if not dev_lid:
                return True, ""
            if get_status(dev_lid, issues) != "Done":
                return False, f"{dev_key} not Done"
            for q_key, q_info in cfg.get("qa_triggers", {}).items():
                q_deps, q_lid, _label = q_info
                if dev_key in q_deps and get_status(q_lid, issues) != "Done":
                    return False, f"{q_key} (gates on {dev_key}) not Done"
            return True, ""

        # Also gate on DS-XX blockers: the next pending D-XX must wait
        # until its DS-XX is actually Done — confirmed 2026-07-17 that the
        # previous check (only blocking on In Progress/In Review) let a
        # D-XX spawn while its DS-XX was still untouched in Todo, since
        # that check only prevented *concurrent* work, not sequencing.
        _ds_blocking = []
        _ds_to_spawn = None  # (ds_key, ds_lid, spawn_key) — the blocking DS-XX itself, if it needs spawning
        _chain_gated = None  # (d_key, reason) — previous feature's full chain not shipped yet
        d_keys_ordered = [entry[0] for entry in DESIGN_ISSUES]
        for d_key, _, _, _ in DESIGN_ISSUES:
            if st(d_key) not in ("Done",):
                d_idx = d_keys_ordered.index(d_key)
                if d_idx > 0:
                    prev_d_key = d_keys_ordered[d_idx - 1]
                    prev_dev_key = _design_dev_map.get(prev_d_key, [None])[0]
                    chain_ok, reason = _feature_chain_done(prev_dev_key)
                    if not chain_ok:
                        _chain_gated = (d_key, f"{prev_d_key}'s chain not fully shipped — {reason}")
                        break
                ds_key = _d_to_ds.get(d_key)
                ds_lid = _ds_lids.get(ds_key) if ds_key else None
                if ds_lid:
                    ds_status = get_status(ds_lid, issues)
                    if ds_status != "Done":
                        _ds_blocking.append((ds_key, ds_status))
                        ds_spawn_key = f"gate0-design-{ds_key.lower()}"
                        if ds_status in ("Backlog", "Todo") and ds_spawn_key not in state.get("spawned", []):
                            _ds_to_spawn = (ds_key, ds_lid, ds_spawn_key)
                break  # only check the first pending D-XX

        # Revision-type DS-XX: a DS-XX that blocks an *already-Done* D-XX
        # (e.g. DS-16 blocking shipped D-16/D-17) is invisible to the loop
        # above — it only ever walks the first *pending* D-XX and stops
        # there, so a DS-XX gating nothing but shipped screens is never
        # reached. Confirmed 2026-07-22 (YOR-162): DS-16 sat unspawned and
        # had to be triggered by hand. Scan every DS-XX known to the
        # auto-generated map (not just cfg's ds_issues, which is only the
        # components-before-screen subset) for one whose blocks-relation
        # targets a Done D-XX — that's the signature of a revision, not a
        # components-before-screen gate.
        _issue_by_id = {issue["id"]: issue for issue in issues}
        _blocked_done_d_ids = {
            bid
            for d_key in m
            if d_key.startswith("D-") and st(d_key) == "Done"
            for bid in (_issue_by_id.get(m[d_key], {}).get("blocked_by") or [])
        }
        _revision_ds_to_spawn = None  # (ds_key, ds_lid, spawn_key, prior_status)
        for ds_key in sorted(k for k in m if k.startswith("DS-")):
            _rev_status = st(ds_key)
            if _rev_status == "Done":
                continue
            ds_lid = m[ds_key]
            if ds_lid not in _blocked_done_d_ids:
                continue
            ds_spawn_key = f"gate0-design-{ds_key.lower()}"
            if ds_spawn_key in state.get("spawned", []):
                continue
            _revision_ds_to_spawn = (ds_key, ds_lid, ds_spawn_key, _rev_status)
            break

        if _chain_gated:
            gated_key, reason = _chain_gated
            log(f"  ⏸️  {gated_key} gated — {reason}")
        elif _ds_to_spawn:
            # The gating DS-XX itself was never being driven forward — checking its
            # status here only ever blocked D-XX, nothing ever spawned DS-XX to
            # actually clear the block (confirmed 2026-07-18: DS-03 sat gated on
            # itself for 6+ hours across a live overnight run). Spawn it directly.
            ds_key, ds_lid, ds_spawn_key = _ds_to_spawn
            log(f"  🎨 Spawning design-agent for {ds_key} — unblocks {d_key} (components-before-screen)")
            set_status(ds_lid, ds_key, "In Progress", "design-agent spawned")
            spawn_agent("design-agent", ds_spawn_key, prompt_ds(ds_key, ds_lid), state, linear_id=ds_lid,
                        ticket_key=ds_key, prior_status=ds_status)
            actions += 1
        elif _design_in_flight or _ds_blocking:
            # Same one-at-a-time invariant as everywhere else in this queue
            # (see the Layer 2 relation-driven unlock note below — D-XX/DS-XX
            # is deliberately kept human-curated and sequential after the
            # D-03 near-incident, YOR-126). A revision DS-XX waits its turn
            # here too rather than spawning concurrently.
            for _key, _status in (_design_in_flight + _ds_blocking):
                log(f"  ⏸️  Design queue gated — {_key} is {_status}")
        elif _revision_ds_to_spawn:
            ds_key, ds_lid, ds_spawn_key, ds_prior_status = _revision_ds_to_spawn
            log(f"  🎨 Spawning design-agent for {ds_key} — revision to already-shipped screen(s)")
            set_status(ds_lid, ds_key, "In Progress", "design-agent spawned (revision-type DS-XX)")
            spawn_agent("design-agent", ds_spawn_key, prompt_ds(ds_key, ds_lid), state, linear_id=ds_lid,
                        ticket_key=ds_key, prior_status=ds_prior_status)
            actions += 1
        else:
            for d_key, d_lid, d_screen, d_detail in DESIGN_ISSUES:
                d_prior_status = st(d_key)
                if d_prior_status not in ("Backlog", "Todo"):
                    continue
                spawn_key = f"gate0-design-{d_key.lower()}"
                if spawn_key not in state.get("spawned", []):
                    set_status(d_lid, d_key, "In Progress", "design-agent spawned")
                    spawn_agent("design-agent", spawn_key,
                                prompt_design(d_key, d_lid, d_screen, d_detail), state,
                                linear_id=d_lid, ticket_key=d_key, prior_status=d_prior_status)
                    actions += 1
                    break  # one at a time — re-check next cycle
                # Initial spawn already used but the ticket never reached Done —
                # we only get this far in the if/elif chain when _chain_gated and
                # _ds_blocking are both clear for the first pending D-XX, so
                # whatever deferred the original spawn (components-before-screen,
                # a killed process, a session-limit failure) has since resolved.
                # Resume once, with a key tied to the unblock event itself (not a
                # timestamp) so this can never respawn the same D-XX indefinitely
                # — confirmed 2026-07-18: D-03 and D-04 both needed an ad hoc
                # manual resume-<key>-<timestamp> spawn for exactly this gap (I-43).
                resume_key = f"resume-{d_key.lower()}-after-ds-done"
                if resume_key not in state.get("spawned", []):
                    log(f"  🔁 {d_key} was spawned before its blocker cleared — resuming")
                    set_status(d_lid, d_key, "In Progress", "design-agent resumed")
                    spawn_agent("design-agent", resume_key,
                                prompt_design(d_key, d_lid, d_screen, d_detail), state,
                                linear_id=d_lid, ticket_key=d_key, prior_status=d_prior_status)
                    actions += 1
                break  # one at a time — re-check next cycle

    # ── Design feedback → re-queue design agent ──────────────────────────────
    # Triggered when a design issue is sent back from In Review → In Progress or Todo.
    # Three guards prevent false-positive redesign queuing on clean-reset transitions:
    #   (c) skip if the initial gate0-design task has never run or is still pending
    #   (b) skip if a spawn for this ticket already ran recently — the state
    #       snapshot here is up to one cycle stale, so our own earlier action
    #       (or another spawn's revert) can read as a fresh rejection (I-72)
    #   (a) skip if no explicit rejection signal exists in Linear comments
    for d_key, d_lid, d_screen, d_detail in DESIGN_ISSUES:
        prev = state.get(d_key)
        curr = st(d_key)
        if prev == "In Review" and curr in ("In Progress", "Todo"):
            initial_key = f"gate0-design-{d_key.lower()}"
            if initial_key not in state.get("spawned", []) or _is_pending_in_queue(initial_key):
                log(f"  ⏭️  {d_key} → {curr}: initial design not yet delivered — skipping redesign")
                continue
            if _recent_spawn_for_key(d_key, state):
                log(f"  ⏭️  {d_key} → {curr}: a spawn for this ticket already ran recently — treating as already-handled, not a new rejection")
                continue
            if not has_rejection_signal(d_lid):
                log(f"  ⏭️  {d_key} → {curr}: no rejection signal in comments — treating as clean reset")
                continue
            redesign_key = f"redesign-{d_key.lower()}-{datetime.now().strftime('%Y%m%d%H%M')}"
            log(f"  🔄 {d_key} sent back for rework ({prev} → {curr}) — queuing redesign")
            spawn_agent(
                "design-agent",
                redesign_key,
                prompt_design(d_key, d_lid, d_screen, d_detail),
                state,
                linear_id=d_lid,
            )
            actions += 1

    # ── Design approvals → move DEV to Todo ──────────────────────────────────
    # Loaded from gate-watcher-config.json: {"D-01": ["DEV-01", ["I-04"]], ...}
    design_dev_map = {
        k: (v[0], v[1]) for k, v in cfg.get("design_dev_map", {}).items()
    }

    # ── Slash commands for design issues in In Review (generic scan) ─────────
    # Was config-driven (DESIGN_ISSUES / d_to_ds_map / ds_issues) — a D-XX or
    # DS-XX outside that static config was invisible to slash-command
    # processing for its *entire* In-Review lifecycle, not just spawn.
    # Confirmed repeatedly the same night: DS-14, then DS-15 and D-16 right
    # after it (see YOR-142/I-55). `m` is already rebuilt from live issue
    # titles every cycle (not static config — see build_map_from_issues), so
    # scan it directly instead: any D-XX/DS-XX currently In Review gets its
    # slash commands processed, regardless of whether gate-watcher-config.json
    # knows about it. Initial auto-spawn stays deliberately config-driven —
    # that's a considered choice (YOR-109), not the bug here. Only
    # command-processing on an already-in-flight ticket is generalized.
    _title_by_id = {issue["id"]: issue.get("title", "") for issue in issues}
    _design_key_re = re.compile(r"^(D-\d+|DS-\d+)$")

    def _screen_name_for(key: str, lid: str) -> str:
        title = _title_by_id.get(lid, "")
        stripped = re.sub(r"^\[" + re.escape(key) + r"\]\s*", "", title)
        return stripped or key

    for key, lid in sorted(m.items()):
        if not _design_key_re.match(key) or st(key) != "In Review":
            continue
        cmd, args = get_latest_slash_command(lid)
        if not cmd:
            continue
        screen = _screen_name_for(key, lid)
        if cmd == "approve":
            log(f"  🎯 {key}: /approve detected")
            handle_slash_approve(key, lid, screen, state)
            actions += 1
        elif cmd == "promote":
            log(f"  🎯 {key}: /promote detected")
            handle_slash_promote(key, lid)
            actions += 1
        elif cmd == "redesign":
            log(f"  🎯 {key}: /redesign detected")
            handle_slash_redesign(key, lid, screen, "", args, state)
            actions += 1
        elif cmd == "refresh":
            log(f"  🎯 {key}: /refresh detected")
            handle_slash_refresh(key, lid, state)
            actions += 1

    for d_key, (dev_key, deps) in design_dev_map.items():
        if is_done(d_key) and st(dev_key) == "Backlog" and m.get(dev_key):
            if not all(is_done(dep) for dep in deps):
                pending = [d for d in deps if not is_done(d)]
                log(f"  ⏳ {d_key} done but {dev_key} waiting on: {pending}")
                continue
            approved, unchecked = check_review_approved(m[d_key])
            if not approved:
                log(f"  🚧 {d_key} done but review checklists block {dev_key}: {unchecked}")
                continue
            set_status(m[dev_key], dev_key, "Todo",
                       f"{d_key} approved + Accessibility & Manual review verified + deps met")
            actions += 1

    # ── Multi-dep unlocks → move to Todo ─────────────────────────────────────
    # Loaded from gate-watcher-config.json: [{"deps": ["DEV-04","DEV-05"], "unlocks": ["DEV-07","DEV-08"]}, ...]
    for rule in cfg.get("multi_dep_unlocks", []):
        if all(is_done(d) for d in rule["deps"]):
            for key in rule["unlocks"]:
                if st(key) == "Backlog" and m.get(key):
                    reason = " + ".join(rule["deps"]) + " done"
                    set_status(m[key], key, "Todo", reason)
                    actions += 1

    # ── Relation-driven unlock (Layer 2) → move DEV/Q/I Backlog issues to Todo ──
    # The static config above only ever covered Cycle 1 (D-01..D-05,
    # DEV-01..DEV-10, Q-02..Q-06). Everything since has real Linear
    # blockedBy relations instead (confirmed 2026-07-17) — use those for
    # any DEV-XX/Q-XX/I-XX key the static config doesn't already own, so
    # Cycle 1's proven path is untouched. Deliberately scoped to DEV-/Q-/I-
    # only — design-spawn territory (D-XX/DS-XX) stays untouched, same
    # caution as the D-03 near-incident; that queue is intentionally
    # human-curated and one-at-a-time, not relation-driven.
    # I- added 2026-07-20 (YOR-148): I-52/I-53 sat in Backlog with their
    # only real blocker (I-05) Done since June — nothing ever moved them to
    # Todo, and even once manually moved, nothing would have auto-spawned
    # tl-agent for them either (see the batch-spawn trigger right below).
    _static_owned_keys = (
        {v[0] for v in cfg.get("design_dev_map", {}).values()}
        | set(cfg.get("qa_triggers", {}).keys())
        | {k for rule in cfg.get("multi_dep_unlocks", []) for k in rule["unlocks"]}
    )
    _key_by_id = {lid: key for key, lid in m.items()}
    for issue in issues:
        key = _key_by_id.get(issue["id"])
        if not key or not (key.startswith("DEV-") or key.startswith("Q-") or key.startswith("I-")):
            continue
        if key in _static_owned_keys or issue["status"] != "Backlog":
            continue
        blockers = issue.get("blocked_by") or []
        if not blockers:
            continue
        if all(get_status(bid, issues) == "Done" for bid in blockers):
            reason = f"blockedBy {', '.join(blockers)} (all Done)"
            set_status(issue["id"], key, "Todo", reason)
            actions += 1

    # ── I-XX Todo → batch-spawn tl-agent ─────────────────────────────────────
    # tl-agent only ever auto-spawned in four fixed contexts (gate0
    # bootstrap, /apply-migration, staging→main promotion, release cutting)
    # — nothing watched for "an I-XX just became unblocked" the way the
    # fe_issues/qa_triggers Todo-spawn loops do for DEV-XX/Q-XX. Confirmed
    # live 2026-07-20: I-52/I-53 had their only blocker (I-05) Done since
    # June and never got picked up until moved to Todo and spawned by hand.
    #
    # tl-agent's own skill already says to query ALL Todo I-XX issues and
    # work through independent ones in parallel within one session (same
    # shape as the original gate0 spawn) — so this spawns ONE batch session
    # covering every I-XX currently in Todo, not one per ticket. Gated
    # one-at-a-time by checking for any currently-running tl-agent spawn
    # (mirrors the design queue's pre-flight gate) rather than a running
    # tl-agent doubling up on a ticket. The spawn_key fingerprint on top of
    # that only dedupes an *identical* Todo-set from re-spawning after it
    # already ran — the running-check is what actually prevents overlap.
    _todo_infra = sorted(
        key for key, lid in m.items()
        if key.startswith("I-") and st(key) == "Todo"
    )
    _tl_agent_running = any(
        info.get("skill_name") == "tl-agent"
        for info in state.get("running", {}).values()
    )
    if _todo_infra and not _tl_agent_running:
        _infra_fingerprint = "-".join(k.lower() for k in _todo_infra)
        infra_spawn_key = f"infra-batch-{_infra_fingerprint}"
        if infra_spawn_key not in state.get("spawned", []):
            infra_lines = "\n".join(f"- {k} ({m[k]})" for k in _todo_infra)
            spawn_agent(
                "tl-agent", infra_spawn_key,
                f"""
The following [I-XX] issues are in Todo — these are your infra tasks for this session:

{infra_lines}

Project root: {PROJECT_DIR}
PTS: {cfg["pts_url"]}

For each: read the full issue description in Linear for exact scope and acceptance
criteria. Independent issues (no unsatisfied deps) can be worked in parallel within
this session; issues with deps wait for those deps to be Done first.

Some of these may hit a credential wall — creating a third-party account (API
key signup, domain verification, etc.) may not be something you can do
yourself. If so, stop and clearly report exactly what's needed from a human
rather than guessing or fabricating a key; do whatever preparatory work you
can regardless (research, code scaffolding, env var wiring for when the key
arrives).

Move each issue to Done once its acceptance criteria are met, or to In
Review (per your skill's credential-wall convention) with a clear comment on
what's blocking it. Post a comment on each issue you touch reporting what
happened.

Never commit `.env.local` or any real API key to the repo. Never merge your own PRs.
{LINEAR_API_SNIPPET}
""".strip() + _worktree_note(infra_spawn_key),
                state,
                use_worktree=True,
            )
            log(f"  🏗️  I-XX batch spawn — tl-agent [{infra_spawn_key}] for: {', '.join(_todo_infra)}")
            actions += 1

    # ── I-XX In Review → /resume detected → re-spawn tl-agent ────────────────
    # Covers the credential-wall case: tl-agent moved an I-XX to In Review
    # (per tl-agent.md's convention) waiting on a human-supplied credential.
    # Nothing else watches for "the blocker just got resolved" — a human
    # posts /resume once they've added the key, this picks it up.
    for i_key, i_lid in m.items():
        if not i_key.startswith("I-") or st(i_key) != "In Review":
            continue
        cmd, _ = get_latest_slash_command(i_lid)
        if cmd == "resume":
            log(f"  🎯 {i_key}: /resume detected")
            handle_resume_infra(i_key, i_lid, state)
            actions += 1

    # ── DEV In Review → In Progress (/fix workflow) → re-spawn FE agent ─────
    fe_issues = {k: tuple(v) for k, v in cfg.get("fe_issues", {}).items()}

    for key, (lid, desc, deps) in fe_issues.items():
        if state.get(key) == "In Review" and st(key) == "In Progress":
            log(f"  🔧 {key}: In Review → In Progress detected — checking for /fix")
            handle_slash_fix(key, lid, desc, deps, state)
            actions += 1
        elif st(key) == "In Progress":
            # The In Review -> In Progress edge only fires once per transition —
            # a /fix spawn that dies (or a resume that itself dies) has no other
            # path back in, since check_escalated_replies() only clears the
            # dedup lock, it doesn't re-trigger the spawn. Resume once via a
            # fixed key, same "resume once" cap used elsewhere in this file.
            # Confirmed live 2026-07-20: DEV-24/YOR-140 needed this done by hand
            # twice (session rate limit, then a pending-migration blocker).
            #
            # Guarded on no live (non-escalated) fe-agent spawn already running
            # for this issue — otherwise this would also fire while a healthy
            # /fix spawn from the edge-trigger above is still mid-run, since
            # its timestamped key differs from resume_fix_key and neither
            # spawn_agent's dedup nor "In Progress" distinguishes "still
            # working" from "dead and stuck."
            resume_fix_key = f"resume-fix-{key.lower()}"
            already_running = any(
                info.get("linear_id") == lid
                and info.get("skill_name") == "fe-agent"
                and not info.get("escalated_at")
                for info in state.get("running", {}).values()
            )
            if resume_fix_key not in state.get("spawned", []) and not already_running:
                # handle_slash_fix() requires a /fix comment to build its
                # prompt and bails (no spawn) without one — but "In Progress
                # with no live spawn" also covers a ticket that died mid its
                # ORIGINAL Todo-triggered implementation (e.g. a session-limit
                # cutoff), which never had a /fix comment to begin with. That
                # bail happens before spawn_agent() runs, so resume_fix_key
                # never lands in state["spawned"] and this branch re-fires
                # every single cycle forever, doing nothing each time.
                # Confirmed live 2026-07-27 on DEV-32/YOR-210: retried on a
                # ~60s cadence for over 10 minutes with zero actual progress.
                # Fall back to the same initial-implementation prompt the
                # normal Todo->spawn path uses, so a died-mid-first-attempt
                # ticket actually resumes real work instead of looping.
                if get_latest_fix_prompt(lid):
                    log(f"  🔁 {key}: /fix spawn died before completing — resuming once")
                    handle_slash_fix(key, lid, desc, deps, state, spawn_key_override=resume_fix_key)
                else:
                    log(f"  🔁 {key}: died mid initial implementation (no /fix comment) — resuming once via original task")
                    spawn_agent("fe-agent", resume_fix_key, prompt_fe(key, lid, desc, deps) + _worktree_note(resume_fix_key),
                                state, linear_id=lid, use_worktree=True)
                actions += 1

    # ── DEV In Review/In Progress → migration marker detection + /apply-migration
    # fe-agent can't apply Supabase migrations itself (schema writes are TL's
    # job) — it flags one with a "🗄️ Migration pending: `path`" marker
    # comment instead. gate-watcher surfaces that as a notice (never
    # auto-spawns — a live DB write stays human-gated like every other risky
    # step here) and waits for a human /apply-migration before spawning
    # tl-agent to apply it. Checked in both In Review and In Progress — a
    # /fix round can leave the issue sitting In Progress (agent stopped to
    # ask a question rather than complete), and the marker is about a
    # specific artifact, not tied to which review stage the ticket is in.
    for key, (lid, desc, deps) in fe_issues.items():
        # Done is included alongside In Review/In Progress: a ticket can
        # close with its migration still unapplied (the pending-migration
        # notice doesn't block Done, by design — it's advisory) and a human
        # posting /apply-migration after the fact must still be able to
        # trigger the apply. Confirmed live 2026-07-27 on DEV-31/YOR-209
        # (I-54/YOR-212): the ticket had moved to Done, so this loop never
        # even looked at it — /apply-migration posted post-hoc was silently
        # invisible to gate-watcher, with no error or feedback of any kind.
        if st(key) not in ("In Review", "In Progress", "Done"):
            continue
        cmd, _ = get_latest_slash_command(lid)
        if cmd == "apply-migration":
            log(f"  🎯 {key}: /apply-migration detected")
            handle_apply_migration(key, lid, state)
            actions += 1
        elif st(key) != "Done" and notify_pending_migration(key, lid):
            actions += 1

    # ── DEV issues Todo → spawn FE agent ─────────────────────────────────────
    # Loaded from gate-watcher-config.json: {"DEV-01": ["YOR-18", "description", "deps"], ...}
    # Uses spawn_agent's built-in spawn_key guard instead of just_became to avoid
    # false negatives on watcher restart.
    for key, (lid, desc, deps) in fe_issues.items():
        if is_todo(key):
            set_status(lid, key, "In Progress", "fe-agent spawned")
            _dev_spawn_key = f"dev-{key.lower()}"
            spawn_agent("fe-agent", _dev_spawn_key, prompt_fe(key, lid, desc, deps) + _worktree_note(_dev_spawn_key),
                        state, linear_id=lid, ticket_key=key, prior_status="Todo", use_worktree=True)
            actions += 1

    # ── Dev done → trigger QA issues ─────────────────────────────────────────
    # Loaded from config: {"Q-02": [["DEV-01"], "YOR-27", "description"], ...}
    qa_triggers = {k: (v[0], v[1], v[2]) for k, v in cfg.get("qa_triggers", {}).items()}
    for q_key, (deps, lid, desc) in qa_triggers.items():
        if all(is_done(d) for d in deps) and st(q_key) == "Backlog" and m.get(q_key):
            set_status(m[q_key], q_key, "Todo", f"deps done: {deps}")
            actions += 1

    # ── QA issues Todo → spawn QA agent ──────────────────────────────────────
    # Loaded from config: {"Q-02": ["YOR-27", "description", "feature_issues"], ...}
    # Uses spawn_agent's built-in spawn_key guard instead of just_became to avoid
    # false negatives on watcher restart.
    qa_spawn = {k: tuple(v) for k, v in cfg.get("qa_spawn", {}).items()}
    for q_key, (lid, desc, feat) in qa_spawn.items():
        if not is_todo(q_key):
            continue
        initial_key = f"qa-{q_key.lower()}"
        if initial_key not in state.get("spawned", []):
            set_status(lid, q_key, "In Progress", "qa-agent spawned")
            spawn_agent("qa-agent", initial_key,
                        (prompt_qa_setup(lid) if q_key == "Q-01" else prompt_qa_test(q_key, lid, desc, feat)) + _worktree_note(initial_key), state, linear_id=lid,
                        ticket_key=q_key, prior_status="Todo", use_worktree=True)
            actions += 1
            continue
        # Initial spawn already used but the ticket is back in Todo (a dead
        # spawn reverts to prior_status via _finish_spawn) with no automated
        # way to retry — spawn_agent's own idempotency check on initial_key
        # would silently no-op forever otherwise. Same gap YOR-123 fixed for
        # D-XX (I-43); this is the QA-side equivalent (I-47). Resume once,
        # keyed off the initial spawn so this can't respawn indefinitely if
        # something else is actually wrong.
        resume_key = f"resume-{initial_key}"
        if resume_key not in state.get("spawned", []):
            log(f"  🔁 {q_key} was spawned before but never completed — resuming")
            set_status(lid, q_key, "In Progress", "qa-agent resumed")
            spawn_agent("qa-agent", resume_key,
                        (prompt_qa_setup(lid) if q_key == "Q-01" else prompt_qa_test(q_key, lid, desc, feat)) + _worktree_note(resume_key), state, linear_id=lid,
                        ticket_key=q_key, prior_status="Todo", use_worktree=True)
            actions += 1

    # ── All DEV done → trigger full regression ────────────────────────────────
    regression_key = cfg.get("regression_issue", "Q-07")
    all_dev_keys   = cfg.get("all_dev_keys", [])
    staging_key    = cfg.get("staging_issue", "DEV-14")
    regression_lid = cfg.get("regression_lid", "")
    staging_lid    = cfg.get("staging_lid", "")

    # Canceled counts as a satisfying terminal state here (not just Done) —
    # DEV-08 (WhatsApp via Twilio) was Canceled 2026-07-10 when WhatsApp
    # automation was ruled out entirely, and is_done() never returns true
    # for Canceled. Since all_dev_keys includes DEV-08 unconditionally,
    # this check was permanently unsatisfiable regardless of how many other
    # DEV-XX finished, silently blocking Gate 2 for 13 days (confirmed
    # 2026-07-23 — DEV-01/02/03/04/05/06/07/09/10 were all Done already).
    if all_dev_keys and all(st(k) in ("Done", "Canceled") for k in all_dev_keys) and st(regression_key) == "Backlog" and m.get(regression_key):
        set_status(m[regression_key], regression_key, "Todo", "All DEV issues done")
        actions += 1

    if is_todo(regression_key):
        _regression_initial_key = f"qa-{regression_key.lower()}"
        _regression_prompt = prompt_qa_test(
            regression_key, regression_lid,
            "Full regression suite — run all E2E tests against staging URL",
            ", ".join(all_dev_keys)
        )
        if _regression_initial_key not in state.get("spawned", []):
            set_status(regression_lid, regression_key, "In Progress", "qa-agent spawned")
            spawn_agent(
                "qa-agent", _regression_initial_key, _regression_prompt + _worktree_note(_regression_initial_key), state,
                linear_id=regression_lid, ticket_key=regression_key, prior_status="Todo", use_worktree=True,
            )
            actions += 1
        else:
            # Same resume gap as the per-screen qa_spawn loop above (I-47) —
            # a dead spawn reverts to Todo but the initial key's dedup would
            # otherwise block it from ever retrying.
            _regression_resume_key = f"resume-{_regression_initial_key}"
            if _regression_resume_key not in state.get("spawned", []):
                log(f"  🔁 {regression_key} was spawned before but never completed — resuming")
                set_status(regression_lid, regression_key, "In Progress", "qa-agent resumed")
                spawn_agent(
                    "qa-agent", _regression_resume_key, _regression_prompt + _worktree_note(_regression_resume_key), state,
                    linear_id=regression_lid, ticket_key=regression_key, prior_status="Todo", use_worktree=True,
                )
                actions += 1

    # ── Regression done → trigger staging deploy ──────────────────────────────
    if is_done(regression_key) and st(staging_key) == "Backlog" and m.get(staging_key):
        set_status(m[staging_key], staging_key, "Todo", f"{regression_key} full regression passed")
        actions += 1

    if is_todo(staging_key):
        set_status(staging_lid, staging_key, "In Progress", "tl-agent spawned")
        spawn_agent(
            "tl-agent", f"dev-{staging_key.lower()}",
            f"""
{staging_key} ({staging_lid}) has moved to Todo — {regression_key} full regression passed.

Your task: deploy the Dedun {cfg["sub_app"]} to Vercel staging.

Project root: {PROJECT_DIR}

Steps:
1. Ensure all feature PRs are merged to staging.
2. Open a PR from staging → main and get it reviewed and merged (do not self-merge).
3. Trigger a Vercel production deploy (or verify it was triggered by the merge).
4. Smoke-test the production URL manually (load the app, verify login works).
5. Move {staging_lid} to 'Done' in Linear.

This is Gate 2 — the final step before user acceptance.
""".strip(),
            state,
        )
        actions += 1

    # ── Q-XX Done → next cycle unlock ────────────────────────────────────────
    # When the Q issue for cycle N is Done, move the first DS issue of cycle N+1
    # from Backlog to Todo, unlocking the next cycle's design work.
    cycle_seq = cfg.get("cycle_sequence", [])
    for i, cycle_entry in enumerate(cycle_seq[:-1]):
        next_entry = cycle_seq[i + 1]
        curr_cycle_issues = fetch_cycle_issues(cycle_entry["cycle_id"])
        q_keys_curr = curr_cycle_issues.get("q_keys", [])
        if not q_keys_curr:
            continue
        q_key_curr = q_keys_curr[0]["identifier"]  # e.g. "Q-01"
        if not is_done(q_key_curr):
            continue
        next_cycle_issues = fetch_cycle_issues(next_entry["cycle_id"])
        for ds_issue in next_cycle_issues.get("ds_deps", []):
            ds_id = ds_issue["identifier"]
            if st(ds_id) == "Backlog" and m.get(ds_id):
                set_status(m[ds_id], ds_id, "Todo",
                           f"{q_key_curr} Done → unlocking {next_entry['label']}")
                actions += 1
                break

    # ── Q-XX Done → cut release (Linear I-XX + tag + PR + GitHub Release) ────
    for rel in cfg.get("releases", []):
        q_key     = rel["trigger_q"]
        version   = rel["version"]
        spawn_key = f"release-v{version}"
        if is_done(q_key) and spawn_key not in state.get("spawned", []):
            spawn_agent("tl-agent", spawn_key, prompt_release(q_key, rel) + _worktree_note(spawn_key), state, use_worktree=True)
            log(f"  🏷️  {q_key} Done → release v{version} triggered [{spawn_key}]")
            actions += 1

    # ── Persist current state ─────────────────────────────────────────────────
    new_state = {k: st(k) for k in m.keys()}
    new_state["gate0_cleared"] = state.get("gate0_cleared", False)
    new_state["spawned"]       = state.get("spawned", [])
    new_state["running"]       = state.get("running", {})
    save_state(new_state)

    if sync_roadmap_frontmatter(new_state, issues, m):
        actions += 1

    log(f"── Cycle end: {actions} action(s) ─────────────────────────────────")


POLL_INTERVAL = int(os.environ.get("POLL_INTERVAL", "300"))  # seconds, default 5 min

if __name__ == "__main__":
    import time
    if "--once" in sys.argv:
        run_cycle()
    else:
        while True:
            run_cycle()
            time.sleep(POLL_INTERVAL)
