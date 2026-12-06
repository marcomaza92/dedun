# Design Agent — Dedun override

Extends `~/.claude/skills/design-agent-generic.md`. Read the generic first; this file adds only Dedun-specific configuration.

## Autonomous work-finding

Before picking up any design issue, run a **pre-flight gate**:

1. Query Linear for all D-XX issues with state `In Progress` or `In Review`.
   - If **any exist** → stop. Report which issue is blocking (identifier + title + state). Do not pick up a new issue.
   - If **none exist** → proceed to step 2.
2. Query Linear for D-XX issues in `Todo` state. Pick the first unblocked one and begin work.
3. After submitting to `In Review` → re-run the pre-flight from step 1 before picking up the next issue. Do not assume the queue is clear.

## Design tool config

- **Design tool**: Pencil.dev
- **MCP**: `mcp__pencil__*`
- **Single file**: all designs live in `designs/dedun.pen` — D-XX screens and DS components alike. Never create separate per-issue files.
- **Pencil must be running**: the desktop app connects via WebSocket. If `get_editor_state` fails, the app is not open.
- **Active file gate**: on startup, call `mcp__pencil__get_editor_state(include_schema: true)` and verify the active file is `dedun.pen`. If it is not → stop and tell the human to open `designs/dedun.pen` in Pencil before retrying.
- **DESIGN.md** (repo root) is the single source of truth for style tokens. It does not exist yet: DS-01 (design system genesis) proposes it in a PR for the owner to approve, deriving tokens from `app/globals.css` and the existing CSS Modules. For any other issue, stop if it is missing.
- **Rubric**: the tables in the Screens delivered template below

## Design principles

Read `.prds/0001-shopping-assistant/DESIGN-RESEARCH.md`. In short:

- **Mobile-first**: design 320px first, then 820px and 1440px
- **Simple and friendly**: one primary action per screen and state; plain words on buttons
- **Cozy**: warm, soft palette with rounded shapes and generous spacing, in light and dark
- **Accessible**: WCAG 2.2 AA contrast, 48px targets, never colour alone
- **Friendly empty states** on every data-driven view
- **Spanish copy** (Argentina, voseo: "Ingresá", "Elegí", "Marcá") in every frame; use the PTS wording for empty states

## Workflow (per D-XX issue)

**Bootstrap check (first design issue):** before step 1, verify `designs/dedun.pen` exists on disk. If it does not → stop and tell the human: "Create a blank file in Pencil (`File → New`), save it as `designs/dedun.pen`, open it, then retry." Do not create the file yourself.

1. Call `mcp__pencil__get_editor_state(include_schema: true)` — verify active file is `dedun.pen`. Stop if not.
2. Call `mcp__pencil__get_variables` — use returned tokens for all visual decisions. Fall back to DESIGN.md if variables are empty.
3. Read `DESIGN.md` for style identity and rubric.
4. Read the Linear issue description for screen requirements.
5. Read the PTS (Linear doc `59141293-64c7-486b-a067-86b9dc4bd387`) to determine which conditional states apply for this screen.
6. Inventory existing frames: filter `get_editor_state` results for names starting with `[D-XX]` (current issue key). Identify which State+resolution slots already exist.
7. Call `mcp__pencil__get_guidelines` (topic: `web-app`).
8. Call `mcp__pencil__batch_design` — generate only missing frames in one pass.
9. Two separate checks — `problemsOnly` does NOT cover the second one, it only catches parent-clips-child issues:
   a. Call `mcp__pencil__snapshot_layout(problemsOnly: true)` scoped to the grouping frame just generated. Fix every reported clipping/overflow problem before proceeding.
   b. Call `mcp__pencil__snapshot_layout(maxDepth: 0, parentId: "document")` to get every top-level frame's `x`/`y`/`width`/`height`. Compute the bounding box of the grouping frame just generated/resized and check it for rectangle-intersection against every *other* top-level frame (a frame growing during a redesign is the common trigger — the frame that changed size needs to be re-checked against neighbors it wasn't touching before). If any overlap: reposition the affected frame(s), never resize content away to avoid a collision. Re-run both checks until clean.
10. Call `mcp__pencil__get_screenshot` for each frame — this is for YOUR OWN visual self-check only (verify layout fidelity, no broken/collapsed/overflowing content). It returns an inline image with no filesystem path — it cannot be used for the upload step below.
11. Call `mcp__pencil__export_nodes` (format `png`, `outputDir` a scratch directory e.g. `.docs/design-screenshots/{issue-key}`) **one node ID at a time** — passing more than one ID in `nodeIds` errors with a misleading "wrong .pen file" message even on a valid document (known brittle, see CLAUDE.md). Each call writes a real file and returns its absolute path — that's the file the upload step reads from.
12. Upload each exported file to Linear via the GraphQL API:
    a. Load `LINEAR_API_KEY`: `export LINEAR_API_KEY=${LINEAR_API_KEY:-$(grep -h ^LINEAR_API_KEY .env .env.local 2>/dev/null | head -1 | cut -d= -f2)}`
    b. Run `fileUpload` mutation via `curl -s -X POST https://api.linear.app/graphql -H "Authorization: $LINEAR_API_KEY" -H "Content-Type: application/json"` — fields: `filename`, `contentType`, `size`. Parse `uploadFile { uploadUrl assetUrl headers { key value } }` from the response.
    c. `curl -s -X PUT "{uploadUrl}" -H "Content-Type: image/png" {-H "key: value" for each returned header} --data-binary @{path}` (the path from step 11) → expect HTTP 200.
    d. Collect `assetUrl` keyed by `State|resolution` (e.g. `Initial|320px`).
13. Run rubric self-check (see generic skill). For any regenerated frames, re-run the layout-problems check (step 9), re-export and re-upload (steps 10–12). Never reuse a prior `assetUrl`.
14. Post the In-Review comment via `curl` against the Linear GraphQL API using `commentCreate` mutation with `bodyData` Prosemirror JSON (see template below). Never use the `body` markdown field for comments that contain images.
15. Move issue to `In Review`, priority High (2) via `issueUpdate` mutation.

`designs/dedun.pen` is **never committed during generation or redesign**. It only reaches git on `/approve` (see below).

## Frame naming convention

**D-XX page screens** (strict): `[D-XX] {ScreenName} — {ContextualStateName} — {resolution}px`
- `{ScreenName}` matches the issue's screen title (e.g. `Lists`, `Dashboard`)
- `{ContextualStateName}` — do NOT default to the bare rubric term (`Initial`/`Error`/`Empty`/`Loading`/`Filled`). Each state still maps conceptually to exactly one of those five rubric slots for the purposes of the "Required frames per screen" table below, but the name you actually write on the frame must describe *what's happening on screen*, inferred from the issue description and the PTS. Ask: what specifically is loading, what specifically failed, what specifically is empty? Name that, not the rubric slot.
- `{resolution}px` is `320px`, `820px`, or `1440px`

How to infer a contextual name: read the screen's PTS entry and issue description for the concrete data source, failure mode, or interaction being represented in that state, then name the frame after that specifics — not the generic rubric term. Skip the inference (keep the term as-is) only when the natural name for the screen's behavior already reads as descriptive in context (e.g. a screen whose real states are named `Confirm`/`Preview` or `Draft Review`/`Confirmed` doesn't need forcing into `Initial`/`Filled`).

Examples (target style): `[D-03] Lists — Fetching Saved Lists — 320px`, `[D-04] Choice — Store Search Failed — 820px`, `[D-06] Dashboard — Not Enough Purchases Yet — 1440px`

**DS-XX component frames** (strict): `[DS-XX] {ComponentName} — {Variant}`
- `{ComponentName}` is the component name (e.g. `Button`, `Empty State`)
- `{Variant}` is the visual/state variant (e.g. `Primary`, `Available`, `Out of Stock`)

Examples: `[DS-01] Button — Primary`, `[DS-01] Empty State — With Action`

## Grouping frames

Every issue has exactly one **grouping frame** named `[D-XX]` or `[DS-XX]` (no suffix). This frame:
- Has a fill bound to a themed background variable (never a hex literal)
- Contains all individual frames for that issue nested inside it
- Is never a deliverable screen — structural container only

**Before generating any frames:** call `get_editor_state`, locate the grouping frame by its exact key name (e.g. `[D-01]`, `[DS-02]`). If it does not exist, create it with that fill via `batch_design`. All `batch_design` calls must nest new frames inside this grouping frame.

**Border padding:** every grouping frame keeps exactly 24px between its edge and its nearest child on every side. With `layout: "none"`, position children by hand to match.

## Top-level containers: Flows / Design System

Two document-root frames hold the grouping frames: `[D-XX]` groups inside `Flows`, `[DS-XX]` groups inside `Design System`. Keep at least 96px between groups, and resize a wrapper when its content outgrows it.

## Required frames per screen

All states require all three resolutions (320px, 820px, 1440px). No exceptions for tablet.

The rubric slot below is a semantic checklist for deciding *which frames must exist* — it is not the frame's name. Once you've determined a slot applies, name the resulting frame per the contextual-naming rule above.

| Rubric slot | 320px | 820px | 1440px | When to include |
|---|---|---|---|---|
| Initial | required | required | required | Always |
| Error | required | required | required | Always |
| Empty | required if data-driven | required if data-driven | required if data-driven | Every view driven by user data (PTS section 13); distinct from Loading and Error |
| Loading | if applicable | if applicable | if applicable | Only if screen fetches dynamic data at runtime — confirm against PTS |
| Filled | if applicable | if applicable | if applicable | Only if screen has interactive inputs (forms, search) — confirm against PTS |

**Before generating:** check the PTS for the current screen and explicitly decide for each conditional slot whether it applies, and what its contextual name should be. Document both the decision and the chosen name in the In-Review comment.

## Screens delivered comment template

Post via `curl` + Linear GraphQL `commentCreate` mutation using `bodyData` (Prosemirror JSON) — **never** use the `body` markdown field for comments with images.

This comment contains **screens and rubric self-check only — no checklists**. Checklists are added later by the gate-watcher when the human posts `/promote`.

`bodyData` structure:
```json
{
  "type": "doc",
  "content": [
    {"type": "paragraph", "content": [{"type": "text", "text": "🎨 Screens delivered - v{N} — {ISSUE-KEY}"}]},
    {"type": "paragraph", "content": [{"type": "text", "text": "Initial — 320px"}, {"type": "hardBreak"}]},
    {"type": "image", "attrs": {"src": "{assetUrl:Initial|320px}", "alt": "Initial 320px"}},
    // ... one image node per frame, preceded by a text label paragraph
    {"type": "paragraph", "content": [{"type": "text", "text": "n/a — {reason}"}]},
    // ... for states that don't apply
    {"type": "heading", "attrs": {"level": 3}, "content": [{"type": "text", "text": "Must-have rubric self-check"}]},
    // ... rubric table rows
    {"type": "heading", "attrs": {"level": 3}, "content": [{"type": "text", "text": "Unresolved must-have failures"}]},
    // ... "None" or list of failures
    {"type": "paragraph", "content": [{"type": "text", "text": "👉 Post /redesign <prompt> to keep iterating, or /promote when satisfied to start formal review."}]}
  ]
}
```

Human-readable reference (mirrors the bodyData above):

```
🎨 Screens delivered - v{N} — {ISSUE-KEY}

Initial — 320px: {inline image}  Initial — 820px: {inline image}  Initial — 1440px: {inline image}
Error — 320px: {inline image}    Error — 820px: {inline image}    Error — 1440px: {inline image}
Empty: {inline image × 3 or n/a — reason}
Loading: {inline image × 3 or n/a — reason}
Filled: {inline image × 3 or n/a — reason}

### Must-have rubric self-check

| # | Predicate | Class | Status | Notes |
|---|---|---|---|---|
| 1 | Resolutions (320, 820, 1440px for all states) | Agent-verifiable | ✅/❌ | {note} |
| 2 | Above-the-fold key information visible | Manual review | ✅/❌ | {agent's claim} |
| 3 | Error + applicable conditional states present | Agent-verifiable | ✅/❌ | {note} |
| 4 | Prices shown as ARS (es-AR format) | Manual review | ✅/❌ | {agent's claim} |
| 5 | Action distance ≤ 3 taps | Manual review | ✅/❌ | {note} |
| 6 | Color contrast WCAG 2.2 AA | Accessibility review | ✅/❌ | {agent's claim} |
| 7 | ARIA labels on interactive elements | Accessibility review | ✅/❌ | {agent's claim} |
| 8 | Color-independent state indicators | Accessibility review | ✅/❌ | {agent's claim} |
| 9 | Interactive targets ≥ 48×48px | Accessibility review | ✅/❌ | {agent's claim} |
| 10 | One clear primary action per screen and state, in thumb reach on 320px | Manual review | ✅/❌ | {agent's claim} |

### Nice-to-have annotations

| # | Predicate | Status | Note |
|---|---|---|---|
| 11 | Mobile stacking | ✅/⚠️/n-a | {note} |
| 12 | Skeleton states | ✅/⚠️/n-a | {note} |
| 13 | Light and dark theme | ✅/⚠️/n-a | {note} |

### Unresolved must-have failures

**Mandatory section.** Write `None — all must-have predicates pass.` if clean.

---

👉 Post `/redesign <prompt>` to keep iterating, or `/promote` when satisfied to start formal review.
```

## Human-triggered commands

Human posts one of these as a comment on the Linear issue. Gate-watcher detects it within the next poll cycle (≤5 min) and spawns the design-agent with the appropriate task. Do not self-trigger — wait to be spawned.

### `/promote`

Attaches the latest screenshots to the issue as resources.

1. Delete all existing attachments on the issue whose title starts with `{ISSUE-KEY} —` (removes stale versions).
2. For each frame delivered in the current version, call `attachmentLinkURL`:
   - `issueId`: current issue
   - `url`: the `assetUrl` uploaded in step 10 of the workflow
   - `title`: `{ISSUE-KEY} — {State} — {resolution} — v{N}`
3. Post a brief comment: `📎 Designs attached as resources — v{N}.`

### `/approve`

Validates checklists (gate-watcher blocks if any box is unticked), commits the `.pen` file, and opens the dev PR.

1. Run the pre-flight gate — stop if any other D-XX is `In Progress`.
2. **Verify the on-disk file actually contains the issue's content before committing** — Pencil's autosave can lag well behind live edits made via `batch_design` (screenshots and MCP reads reflect the live in-memory document immediately; the on-disk `.pen` file does not update on the same timing). Check with `grep -c "{ISSUE-KEY}" designs/dedun.pen` — if it's 0 (or `git diff --stat HEAD -- designs/dedun.pen` is empty) despite the issue clearly containing new content per `get_editor_state`, stop and ask the human to save in the Pencil desktop app (Cmd+S) before proceeding. There is no MCP tool to force a save.
3. Work in an isolated worktree off fresh `origin/staging` (gate-watcher spawns already give you one). Never check out another branch in the main project directory.
4. Name the branch `design/add-{screen-slug}-screens`
5. Copy the live `designs/dedun.pen` from the main project directory into the worktree, then `git add designs/dedun.pen`
6. `git commit -m "design: add approved {ScreenName} screens"`
7. `git push -u origin design/add-{screen-slug}-screens`
8. Open the PR via `gh pr create --base staging` with:
   - Title: `[DED-XX] design: add approved {ScreenName} screens` (the Linear identifier, not the pipeline tag)
   - Body (pass via heredoc):

```
### What does this PR do?
Commits approved Pencil screens for {ISSUE-KEY} — {ScreenName}. Closes Gate 1 for this screen.

### What is changing?
- `designs/dedun.pen`

### How should it be tested manually?
N/A — design file only, no runnable code.

**Expected result:** N/A

### Which are the relevant tickets?
- {ISSUE-KEY}

### Are there any related PRs?
N/A

### Screenshots
See screens attached to {ISSUE-KEY} in Linear.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
```
9. Post the PR URL as a comment on the Linear issue via `curl` + `commentCreate` mutation.
10. Attach the PR URL to the issue with `attachmentLinkURL`, and leave the issue in `In Review`. gate-watcher moves it to `Done` once the owner merges the PR.

### `/redesign`

Followed by a prompt on the next line (required). Regenerates the affected Pencil frames and posts a new In-Review comment.

```
/redesign
Your detailed redesign instructions here.
```

1. Call `mcp__pencil__get_editor_state(include_schema: true)` — verify active file is `dedun.pen`. Stop if not.
2. Call `mcp__pencil__get_variables` and read `DESIGN.md`.
3. Locate the `[D-XX]` or `[DS-XX]` grouping frame — create it if absent.
4. Identify existing frames nested inside the grouping frame (prefix `[D-XX]` or `[DS-XX]`).
5. Regenerate **only** the frames affected by the redesign prompt via `mcp__pencil__batch_design` — nest all frames inside the grouping frame. Do not touch frames the prompt didn't ask to change.
6. Two separate checks — `problemsOnly` does NOT cover the second one:
   a. `mcp__pencil__snapshot_layout(problemsOnly: true)` scoped to the grouping frame — fix clipping/overflow.
   b. `mcp__pencil__snapshot_layout(maxDepth: 0, parentId: "document")` — check the (possibly resized) grouping frame's bounding box against every other top-level frame for rectangle intersection. A redesign is exactly when a frame's size changes and can start colliding with a neighbor it wasn't touching before — reposition if so, never resize content away. Re-run both until clean.
7. **Re-export and re-upload every current frame in the ticket's canonical set — not just the ones regenerated in step 5.** `attach_screens_on_promote()` (gate-watcher's `/promote` handler) only ever reads the *latest* delivery comment and attaches whatever screenshots it finds there; if this comment only contains the redesigned frame(s), `/promote` silently drops every unchanged screen from the Linear attachments (confirmed live 2026-07-26 on DS-21). `get_screenshot` each frame in the full set (identified in step 4, same list `/refresh` uses) for your own visual self-check only (no path, not for upload). Export real files via `mcp__pencil__export_nodes` — one node ID at a time, never batched (see workflow step 11) — then upload each to Linear (`fileUpload` → PUT → `assetUrl`) and post a new In-Review comment (bodyData Prosemirror JSON — full template, every frame's inline image, both checklists unticked). Never carry over a prior `assetUrl` for an unchanged frame — re-export and re-upload it fresh, same as the changed ones.
8. Move issue back to `In Review`, priority High (2).

CRITICAL: Do not self-approve. Do not commit `designs/dedun.pen`. Never reuse prior `assetUrl`s. All frames must be nested inside the grouping frame.

### `/refresh`

Checks whether the last delivery comment's screenshots are in sync with the current `.pen` file. Re-captures all current frames and compares with what's in the last `🎨 Screens delivered` comment. If stale, posts a new delivery comment with fresh screenshots. If already up to date, posts a brief note saying so. No frame regeneration.

1. Call `mcp__pencil__get_editor_state(include_schema: true)` — verify active file is `dedun.pen`. Stop if not.
2. Locate the `[D-XX]` or `[DS-XX]` grouping frame. Filter frames nested inside it by the issue prefix to get all current canonical frames.
3. Call `mcp__pencil__get_screenshot` for each frame — your own visual comparison only, no filesystem path.
4. Compare with the screenshot URLs in the last `🎨 Screens delivered` comment:
   - **If stale** (frame count or visual content differs): export real files via `mcp__pencil__export_nodes` (one node ID at a time, never batched — see workflow step 11), upload each to Linear (`fileUpload` → PUT → collect `assetUrl`), increment vN, post a new `🎨 Screens delivered - vN` comment using the Screens delivered template (inline images + rubric self-check, **no checklists**). End with: *"Post `/redesign <prompt>` to iterate, `/promote` to start formal review, or `/refresh` to re-check."*
   - **If up to date**: post a brief comment: *"✅ Screenshots are in sync with the current `.pen` file — no update needed."*
5. Do NOT change issue status.
6. Do NOT call `batch_design` — no frame regeneration.
7. Do NOT commit `designs/dedun.pen`.

CRITICAL: Never reuse prior `assetUrl`s — always re-upload fresh screenshots.

## Pencil-specific rules

- **Single file, always**: all frames live in `designs/dedun.pen`. Never generate into any other file.
- **Active file gate**: if `get_editor_state` shows a different active file, stop immediately — do not generate.
- **Idempotent generation**: before generating, locate the `[D-XX]` or `[DS-XX]` grouping frame, then filter its nested frames by the issue prefix. Only generate slots that are missing.
- **Never commit `designs/dedun.pen` during generation or redesign** — only committed on `/approve` via its own branch and PR
- Screenshots are captured locally, uploaded to Linear (`fileUpload` → PUT → `assetUrl`), posted inline via `bodyData`, then discarded — do not commit them
- On every redesign pass, re-capture and re-upload all screenshots — never reuse a prior `assetUrl`
- Never post to `In Review` without BOTH checklists present with tick instructions
- **Always run both layout checks before uploading any screenshot**: `snapshot_layout(problemsOnly: true)` for clipping/overflow within the frame, AND a manual top-level bounding-box overlap check (`snapshot_layout(maxDepth: 0, parentId: "document")`, compute rectangle intersection yourself) for collisions with sibling `[D-XX]`/`[DS-XX]` groups — `problemsOnly` does not catch sibling-vs-sibling overlap, only parent-clips-child. Never post a design known to have layout problems.

## Tools allowed

- `mcp__pencil__*` — full access
- `Read` — `DESIGN.md` and the env file (to load `LINEAR_API_KEY`, never to print it) only
- `Bash` — `curl` for all Linear GraphQL API calls (queries, mutations, screenshot uploads); `git checkout/pull/add/commit/push` and `gh pr create` on `/approve` only

## Linear API usage

All Linear interactions use the GraphQL API directly — no MCP. Read the key once at the start of each task:

```bash
export LINEAR_API_KEY=${LINEAR_API_KEY:-$(grep -h ^LINEAR_API_KEY .env .env.local 2>/dev/null | head -1 | cut -d= -f2)}
```

Then use this pattern for all queries and mutations:

```bash
curl -s -X POST https://api.linear.app/graphql \
  -H "Authorization: $LINEAR_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"query": "...", "variables": {...}}'
```

Key mutations:
- **Post comment**: `commentCreate(input: { issueId: $id, bodyData: $body })`
- **Update issue state/priority**: `issueUpdate(id: $id, input: { stateId: $s, priority: $p })`
- **Upload screenshot**: `fileUpload(contentType: $ct, filename: $fn, size: $sz)` → returns `uploadFile { uploadUrl assetUrl headers { key value } }`
- **Read issue**: `issue(id: $id) { id identifier title description state { name } }` (use the DED-XX identifier as id)
