# DECISIONS.md — assumptions made during the v0.0.1 run

During the v0.0.1 run nobody answers questions. When something is unclear, **assume, record it here, and keep going**. Append one row per decision at the end of the table. If two branches conflict on this file, keep both rows.

Row format: `| date | issue | decision | why | how to undo |`

## Standing grants from the owner (2026-12-06)

- All designs, Linear issues and GitHub PRs are pre-approved, and merging to `staging` and `main` is pre-approved, for the v0.0.1 run only. The order still applies: DS → D → DEV → Q → deploy to production.
- The owner's Claude Code session ticks the review checklists, posts `/approve`, merges PRs and applies migrations. Spawned agents still do not merge their own PRs or approve their own work.
- The standing rules that still hold: never commit secrets (the repo is public), priority never above High, never edit `DESIGN.md` by hand, tests must pass before a PR is ready.

## Decisions

| Date | Issue | Decision | Why | How to undo |
|---|---|---|---|---|
| 2026-12-06 | — | Sign-in is Google only; no passwords, no email sending | Needs no email sender; the owner chose it | Add an email-code issue later; see `.prds/0001-shopping-assistant/AUTH-OPTIONS.md` |
| 2026-12-06 | — | Interface in Spanish (Argentina, voseo); i18n later | Owner decision | `DED-48` translates the existing screens |
| 2026-12-06 | — | Production address is `https://dedun-ebon.vercel.app`; no custom domain | The owner has no domain for this app | Change `NEXT_PUBLIC_APP_URL` and the Supabase redirect URLs |
| 2026-12-06 | — | Vercel previews and production share one Supabase project (no separate staging database) | One project exists; the app has no real users yet | Create a second Supabase project and split the keys per environment |
| 2026-12-06 | — | Google consent screen stays in Testing mode with the owner and a second user as test users | Publishing needs Google review; v0.0.1 is for two people | Publish the app in Google Cloud |
| 2026-12-06 | — | If a store blocks requests from Vercel or the data cannot be read, the price search degrades to manual price entry instead of failing the release | The plan lists this as the largest risk | Replace the adapter when a working source exists |
| 2026-12-06 | — | Design review checklists are ticked by the owner's session without a human visual review | The owner asked to approve everything for v0.0.1 | Redo the design review before a public launch |
| 2026-12-06 | DED-48 | CSV column headers (`name`, `unit price`, ` qty` suffix) stay in English; only the hint text around them is translated | They are a file format, not interface copy; translating would break existing CSVs | Accept both header sets in `parseCsv` and switch `toCsv` |
| 2026-12-06 | DED-48 | Nav links `/dashboard` and `/about` keep their paths; only labels are translated (`Panel`, `Acerca de`) | Routes do not exist yet; renaming paths is out of scope | Rename paths when the pages are built |
| 2026-12-06 | DED-12 | Supabase redirect URLs allow `http://localhost:3000/**`, production `/**` and `https://dedun-*-marco-mazas-projects.vercel.app/**`; `NEXT_PUBLIC_APP_URL` is set for Production only, so code on previews must use the request origin | Preview URLs change per deployment; the wildcard covers hash and branch URLs | Edit the list in Supabase → Authentication → URL Configuration |
| 2026-12-06 | DED-12 | `.mcp.json` points the Supabase MCP at the project without `read_only` | `/apply-migration` needs write access; the server asks for OAuth, so no token is stored | Add `&read_only=true` to the URL |
| 2026-12-06 | DED-13 | `profiles` keeps both `avatar_url` (Google photo, copied by the trigger) and `avatar_path` (uploaded file in the private `avatars` bucket, `<user id>/...`); clients may update only `name`, `avatar_path` and `theme`; avatars are limited to 2 MiB of jpeg/png/webp and served by signed URL | The PTS lists only "avatar path" but first sign-in must show the Google photo; private bucket keeps personal data private | New migration: make the bucket public or add columns |
| 2026-12-06 | DED-29 | Size is read from the product name first; Dino's `contenidoTotal` + `rangocapacidad` are only a fallback when the name has no readable size (e.g. `X200`) | `contenidoTotal` is rounded to 2 decimals (a 125 g soap is `0.13`) and wrong on some multipacks (`JABON PROTEX ALOE X3 90 GR` is `0.9`); the plan preferred structured fields | Swap the order in `resolveProductSize` |
| 2026-12-06 | DED-29 | `xN <size>` / `N x <size>` is read as N items of that size each (`x3 90 grs` = 3 × 90 g). Two different sizes, or `x6 8 uni`, are "size unknown" (ambiguous), never guessed | Matches PTS section 6 (`4 x 30 mts`). Some stores may mean the total (e.g. `Chorizo x4 440 grs`), so per-unit prices for those can be off by the pack count | Add per-store or per-category overrides |
| 2026-12-06 | DED-29 | A bare `X400` (no unit) stays unknown; a bare `xN` is a pack count only up to 60. `x kg` is 1 kg sold by weight. A name with `maple` and no other size is 30 units | `X400` cannot be told from a pack count; an Argentine maple is 30 eggs | Edit the constants in `lib/measures/parse-size.ts` |
| 2026-12-06 | DED-29 | Size and measure logic is pure TypeScript in `lib/measures/`; no database table or UI yet. Built-in measures: maple, docena (fixed), paquete, botella, pack (container) | DEV-06 has no schema or design dependency; the `measures` table and measure form come with the pricing and list screens | Move to a route `_lib/` if only one route ends up using it |
| 2026-12-06 | DED-14 | `products` and `store_products` are created in I-06 (minimal, read-only for clients); `price_snapshots` stay with I-07 (DED-31) | Matches, aliases, events and favorites need a product to point at; snapshots need the adapters | I-07 adds columns or tables in its own migration |
| 2026-12-06 | DED-14 | Lists use `version` for optimistic concurrency: a trigger bumps it on every update, clients write `where id = $1 and version = $2` and treat 0 rows as a conflict; `version` and owner ids are not writable by clients | "Concurrent edits don't silently overwrite" (PTS phase 2) without a locking service | Drop the trigger and column grants |
| 2026-12-06 | DED-14 | `list_items.unit_price` (nullable, manual price) is added although the PTS table lists no price column; `purchase_lines.unit_price` is the price paid per purchase unit | The calculator rows already carry a unit price, and manual entry is the fallback when store prices fail | New migration dropping the column |
| 2026-12-06 | DED-14 | Built-in measures seeded: Unidad, Docena, Maple (30), plus containers Paquete, Botella, Pack; list statuses are `active`, `purchased`, `archived`; stores are `dino` and `carrefour` | The PTS names examples only; Spanish names match the interface | Edit or delete the rows; relax the check constraints |
| 2026-12-06 | DED-14 | `purchase_lines` and `product_events` allow insert and delete (events: insert only), no update; season-rule defaults are not seeded | History is never edited in place; defaults need dedun's own category list (DEV-13) | Add an update policy/grant in a new migration |
