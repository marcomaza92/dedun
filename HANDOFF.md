# HANDOFF — resume the v0.0.1 run on another computer

Snapshot taken 2026-12-06 (end of the first session). The source of truth is Linear (team `DED`) and GitHub (`staging`); this file only says how to pick the run back up.

## Where things stand

- **Merged to `staging` (14 PRs):** design system, Spanish translation, Supabase/Vercel/Google setup, test setup, accounts + lists schemas, measures and size parsing, store adapters (plus a late fix: refusal-page reporting and a São Paulo health check), weekly price snapshots, batch pricing, login design, Google sign-in, sign-in tests.
- **Production (`main`)** still has only the first promotion (patched Next.js + the calculator). Everything since is on `staging`. The final `staging` → `main` PR is not open yet.
- **Linear:** 22 Done, 24 Backlog, none In Progress. `D-02` (profile design, `DED-18`) is in Backlog after two failed spawns. Both failed because the Claude usage limit was hit, not because of a bug.
- **Database:** four migrations applied to the Supabase project, in `supabase/migrations/`. All four RLS tests passed.
- **Decisions and assumptions:** `DECISIONS.md`. Owner grants (approve everything, merge to `staging` and `main` for v0.0.1) are at the top of that file.

## Resume on the new computer

1. Clone and install: `git clone https://github.com/marcomaza92/dedun && cd dedun && git switch staging && pnpm install`.
2. Create `.env` from `.env.example` and fill every name (values are not in the repo): Linear key, Supabase URL / anon key / service role key / project ref / DB password / access token, Google client id and secret, `NEXT_PUBLIC_APP_URL=https://dedun-ebon.vercel.app`, `CRON_SECRET` (the same value as in Vercel production; copy it from the old computer or generate a new one and update Vercel with `vercel env add CRON_SECRET production --sensitive --force`).
3. `vercel login` then `vercel link` (project `marco-mazas-projects/dedun`).
4. Install and open the Pencil desktop app (`/Applications/Pen.app`) with `designs/dedun.pen` open. The design agent needs it.
5. Optional: restore the watcher's runtime state: `cp .docs/handoff/gate-watcher-state.json .docs/handoff/gate-watcher-map.json .docs/`. The watcher rebuilds both from Linear if you skip this.
6. Make sure `claude` is installed and logged in (the watcher spawns agents with `claude -p`).
7. Un-stick `D-02`: in Linear, post any comment on `DED-18` (the escalation comment says a reply retries it), or move it to Todo.
8. Start the watcher: `POLL_INTERVAL=120 python3 .docs/gate-watcher.py` (or `--once` for a single cycle; `--dry-run` shows what it would do).

## Owner-session loop (what the first session did by hand)

The agents open PRs; the owner session reviews and merges them. Helpers in `.docs/tools/`:

- `.docs/tools/shipPR.sh <pr>`: rebases the PR on `staging` (auto-resolves `DECISIONS.md` conflicts, which every agent appends to), waits for CI, rebase-merges. Stops on any other conflict or a failing check.
- `.docs/tools/sql.py <file.sql>`: applies a migration or an RLS test through the Supabase Management API. After a migration PR merges, apply it, run its test, then post `✅ Migration applied: <path>` on the Linear issue.
- `.docs/tools/design_step.py <D-XX> promote|approve`: posts `/promote`, then ticks the review checklist and posts `/approve`.
- `.docs/handoff/linear-ids.json`: Linear ids that the helpers read.

## Things learned the hard way

- Agents each pick a migration timestamp; two picked the same one. Keep versions unique (`supabase/migrations/`).
- CI e2e needs placeholder `NEXT_PUBLIC_SUPABASE_*` values (already in `.github/workflows/tests.yml`).
- `DECISIONS.md` conflicts on every parallel PR. Keep both sides.
- An agent may keep pushing to its branch after its PR merged (it happened on `feat/store-adapters`). Check `git cherry origin/staging <branch>` before deleting branches.
- Do not fast-forward the main checkout while Pencil has unsaved edits in `designs/dedun.pen`.
- The store adapters are only proven against saved fixtures. Run `/api/stores/health` on a deployed preview or production while signed in to see whether Dino and Carrefour answer from Vercel.
- Real Google sign-in has not been tried by a person yet.

## Still to do

Phases 2 to 5: profile (`D-02`, `DEV-02`, `Q-03`), lists and history, product choice, favorites, dashboard and suggested list, regression (`Q-09`), then the release PR `staging` → `main`.
