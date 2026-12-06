# Dedun — Shopping assistant: analysis and plan

Status: draft, awaiting approval · 2026-12-05

## 1. Goal

Each user keeps their own shopping lists, prices them against Dino and Carrefour in Córdoba Capital, records what they bought, and uses that history to spend less.

Expected peak: 2 users × 2 lists × 200 items.

## 2. Decided

| Topic | Decision |
|---|---|
| Users | Separate accounts; lists and all personal data are private to each user |
| Registration | Open sign-up on its own page, asking for as little as possible |
| Hosting | Vercel with Supabase |
| Top five | The products the user interacts with, selects or buys most |
| Empty data | Every data-driven view has a friendly empty state |
| Backend | Supabase for auth, database and storage, accessed from the server |
| Location | Postcode 5000, or any Córdoba Capital branch |
| Quantity | Number of purchase units. One "x3 soap pack" is quantity 1 |
| Measures | Users can define their own (maple, package, …) |
| Lists | Editable any number of times; full history per user |
| AI | Not needed for the first releases. GitHub Copilot Pro if added later |
| Language | Interface in Spanish (Argentina, voseo) for now. Code, commits and docs stay in English. Internationalisation comes later |

## 3. Findings so far

Tested from a local machine on 2026-12-05. Samples were small.

| Finding | Consequence |
|---|---|
| Dino returns JSON (`format=json`) with price, barcode, brand and pack size | No HTML scraping |
| Carrefour has a public product search API with price, barcode and brand | Same |
| Neither sends CORS headers | Searches run on the server |
| Barcode lookup works on both; Carrefour accepted 5 barcodes in one request, Dino combined lookup returned nothing | Carrefour refresh is cheap; Dino is one request per product |
| Carrefour prices changed with a postcode-5000 region cookie (`vtex_segment`): Amanda 1 kg went from $5,069 to $4,000 | The region must always be set. **Check against the website before trusting it**; the region's seller list also names non-Córdoba stores |
| A Carrefour search for "huevos" returns toys and Easter items before or among eggs | Matching must filter by category |
| Carrefour's best-seller sort returned the same order as the default for one query | "Popular" ranking is unproven |
| 24 searches, 4 at a time, took 3.2 s | About 1 minute to price a new 200-item list |
| `dinoonline.com.ar` is branded "Super MaMi" with a Dino tag, and `supermami.com.ar` returned a byte-identical response (278,658 bytes) for the same search | Probably one storefront; confirm before building two adapters |

Dino branch selection has not been investigated.

## 4. Architecture

```
Browser ── TanStack Query + IndexedDB (candidates, unsaved edits)
   │
Next.js App Router (server components, server actions, route handlers)
   ├── Supabase: Auth · Postgres with row-level security · Storage (avatars)
   ├── Store adapters: dino, carrefour  → one common Product/Price shape
   └── Scheduled job: weekly price snapshot
```

- Session handling with `@supabase/ssr`. `cremilo` already has a client/server/middleware setup to borrow from.
- Row-level security on every user table, even though access goes through the server.
- The product catalog and prices are shared: signed-in users read, only the server writes.
- Pricing runs in batches of 20 items, saved as they arrive, with one request limit per store shared by all users.

### Routes

| Route | Content |
|---|---|
| `/sign-up`, `/login`, `/reset-password`, `/update-password` | Auth |
| `/lists`, `/lists/[id]` | History and list editor (today's calculator) |
| `/suggested` | Next month's suggested list |
| `/favorites` | Favorite products |
| `/dashboard` | Statistics |
| `/profile` | Avatar, name, email, password, theme |

## 5. Data model

| Table | Key fields |
|---|---|
| `profiles` | user id, name, avatar path, theme (light / dark / system) |
| `measures` | owner (empty = built-in), name, kind (fixed / container), amount, base unit |
| `products` | barcode, name, brand, category, content amount and unit, pack count |
| `store_products` | product, store, store id, link |
| `price_snapshots` | store product, price, list price, region, fetched at |
| `lists` | owner, name, status, version |
| `list_items` | list, typed name, category, quantity, measure, match status, version |
| `item_matches` | item, store, product, chosen by (user / auto) |
| `aliases` | owner, normalized typed name, measure, store, product |
| `people`, `allocations` | existing per-person split |
| `product_events` | owner, product, kind (added, selected, purchased), date |
| `purchases`, `purchase_lines` | owner, source list, store, date; product, name, category, quantity, price paid |
| `favorites` | owner, product, pinned, hidden |
| `season_rules` | owner (empty = default), category, month, factor |

**Lists and purchases are different things.** A list stays editable. "Mark as purchased" copies it into a purchase that keeps its prices and date. Statistics and suggestions read purchases only, so editing a list never rewrites history.

## 6. Units and measures

A quantity counts purchase units. The measure says what one unit is.

| Kind | Example | One unit means |
|---|---|---|
| Fixed | maple = 30 eggs | exactly that content |
| Container | package, bottle, pack | whatever the chosen product contains |

- Content comes from structured fields where a store has them (Dino) and is otherwise read from the name: `x 500 Grs`, `1.5l`, `30 uni`, `x3`, `4 x 30 mts`.
- A "x3 soap pack" has pack count 3. Quantity 1 costs one pack; price per soap is shown for comparison.
- Base units: g, ml, unit, m. Comparisons use price per kg, litre, unit or metre.
- If a store has no matching size (no 30-egg maple), show the nearest sizes and let the user choose. Never convert silently.
- Unreadable content is marked "size unknown" and left out of per-unit rankings.

## 7. Matching and choosing

Item states: matched, needs a choice, not found, skipped.

For each item needing a choice, show two lists across both stores:

- **Top 5 popular brands.** Source to be proven (see findings). Fallback: the user's own purchase history, then the store's default order, labelled as such.
- **Top 5 cheapest.** By price per base unit, among the right category and compatible sizes.

Also: search with other words; after a choice in one store, look up the same barcode in the other; remember "typed name + measure → product" for later lists. Auto-accept only a remembered or exact barcode match.

## 8. Favorites

A product becomes a favorite after being chosen in 2 or more lists. Users can pin or hide any product.

## 9. Suggested list for next month

Rules, no AI. Every suggestion shows its reason.

1. For products bought at least twice, take the median days between purchases.
2. Include the product if its next expected date falls within next month.
3. Quantity is the median of the last 3 purchases, multiplied by the season factor, rounded to whole units.
4. With too little history, offer favorites and the latest list.

Season factors start as editable defaults by category and month for Argentina (summer, December to March: less flour and rice, for example). These are assumptions to tune. Learning them from a user's own data needs about 12 months of purchases.

## 10. Dashboard

| Statistic | Definition |
|---|---|
| Price change of top five | The 5 top-scoring products (below): latest price this month against the last price of the previous month, same store |
| Most expensive | Top products and categories by total spend, and separately by unit price |
| Cheaper next time | Cheaper store per product; cheaper brand per kg in the same category; larger size with a lower unit price; saving from splitting between stores |

**Top five score** over the last 90 days: 3 points per purchase, 2 per time chosen for a list item, 1 per time added to a list. The weights are a starting point to tune.

Price comparisons need snapshots from two different months, so snapshots start in phase 4, before the dashboard. Imported old sessions can seed purchase history if the user confirms their dates.

Store categories differ, so dedun needs its own category list and a mapping from each store.

## 11. Sign-up and profile

**Sign-up** asks for email and password only. Name and avatar are optional and added later in the profile. The email must be confirmed before first use.

Because anyone can register, rely on email confirmation and Supabase's auth rate limits, and add a per-user limit on store searches. No CAPTCHA for now; add one if abuse appears.

**Profile**

- Avatar upload to Supabase Storage, limited by type and size.
- Name, email (change confirmed by email), password reset, theme.
- **Email: Resend, as in Yorokobu, connected to Supabase Auth as its custom SMTP sender** (host `smtp.resend.com`, user `resend`, the API key as password). Sign-up confirmation and password reset need it: Supabase's built-in sender only delivers to project team members and is limited to 2 emails an hour ([SMTP docs](https://supabase.com/docs/guides/auth/auth-smtp)). Resend delivers to other people only once a sending domain is verified.

## 12. AI with Copilot Pro (optional, last)

- 1,500 credits a month. Estimated, not measured: about 3 credits per 200-item list on Claude Haiku 5.5, about 120 on Claude Opus 5.5, before runtime overhead.
- Use only to pre-select among candidates; prices always come from the stores.
- Before building: check GitHub's terms for other users (sign-up is open) on a personal plan, and whether the Copilot SDK runtime fits the hosting.
- Keep it behind one `matchProducts()` function.

## 13. Empty states

One shared `EmptyState` component: a short title, one friendly sentence and, where possible, the next action. Each block on a page decides for itself, so the dashboard can show some statistics while others are still waiting.

| View | Shown when | Message | Action |
|---|---|---|---|
| List history | No lists | "Todavía no hay listas. Tu historial de compras va a aparecer acá." | Crear una lista |
| Favorites | No product chosen in 2 lists and none pinned | "Todavía no hay favoritos. Los productos que elijas seguido van a aparecer acá." | Ir a mis listas |
| Suggested list | No purchases | "Todavía no hay información suficiente para sugerirte una lista. Marcá una lista como comprada para empezar." | Ir a mis listas |
| Dashboard, top five price change | No product has prices in both months | "Todavía no hay información suficiente para comparar precios. Volvé el mes que viene." | ninguna |
| Dashboard, most expensive | No purchases | "Todavía no hay información suficiente para mostrar esto." | Ir a mis listas |
| Dashboard, cheaper next time | No priced purchases, or no cheaper option found | "Todavía no hay consejos de ahorro. Poné precio a una lista y marcala como comprada." / "No encontramos nada más barato esta vez." | Ir a mis listas |
| Popular brands, cheapest options | No candidates | "No encontramos suficientes opciones para este producto." | Buscar con otras palabras |

Loading and errors are separate states: a failed request never shows as "not enough information". The suggested list falls back to favorites and the latest list once at least one purchase exists.

## 14. AI usage

The app uses no AI today, and phases 0 to 8 add none: matching, suggestions and savings tips are rules. The only planned use is phase 9, optional pre-selection of products with Copilot.

## 15. Phases

Each phase is one or more PRs, with a Linear issue created before each.

| # | Phase | Size | Done when |
|---|---|---|---|
| 0 | Groundwork: merge the calculator; upgrade Next.js; add Vitest and Playwright; set up Vercel and Supabase | S | Build and tests pass on the upgraded version |
| 1 | Sign-up, auth and profile | M | A new user can sign up and confirm; two users can sign in, reset a password and edit their profile; neither can read the other's data (tested) |
| 2 | Lists in the database, history, purchases, shared empty state, import of the old archive | M | A list survives a change of device; concurrent edits don't silently overwrite |
| 3 | Measures and size parsing | M | Parser tests pass on real names from both stores; maple and x3 pack behave as in section 6 |
| 4 | Store adapters, region, batch pricing, weekly snapshots | L | A 200-item list prices with progress and resumes after a failure; prices match both websites for a 20-item spot check |
| 5 | Choice screen, top-5 lists, remembered matches, totals per store | L | Repricing a known list asks for no choices |
| 6 | Favorites | S | Derived automatically; pin and hide work |
| 7 | Dashboard | M | Figures match a hand calculation on test data |
| 8 | Suggested list | M | Suggestions show reasons; season factors are editable |
| 9 | Copilot pre-selection (only if choosing by hand is tedious) | M | Fewer manual choices at an acceptable credit cost |

**Upgrade Next.js first.** The project is on 15.2.2, which is affected by a middleware authorization bypass (CVE-2025-29927, fixed in 15.2.3). Move to the latest patched release before adding auth.

## 16. Risks

| Risk | Mitigation |
|---|---|
| Stores change or block their endpoints | Isolated adapters, tests with saved responses, clear "price unavailable" state |
| Store terms may not allow this | Read them before phase 4; keep request volume low; cache prices |
| Cloud hosting gets blocked | Test from the chosen host early in phase 4 |
| Wrong region or promotions | Spot checks; call totals estimates; store list price and offer price separately |
| Open sign-up is abused | Email confirmation, auth rate limits, per-user search limit; CAPTCHA if needed |
| Wrong automatic matches | Auto-accept only remembered or barcode matches |

## 17. Design direction

Mobile-first, simple and friendly, a cozy warm palette, one clear primary action per screen. Research and the patterns borrowed from public grocery apps: `DESIGN-RESEARCH.md`.

## 18. Open questions

(Sign-in method without password reset: see `AUTH-OPTIONS.md`.)

| Question | Default |
|---|---|
| Which email provider? | Resend, as in Yorokobu; needs a verified sending domain |
