# Dedun

Dedun is a shopping assistant for Córdoba, Argentina. You keep your shopping lists, Dedun prices them at Dino and Carrefour, and your purchase history helps you spend less.

The interface is in Spanish (Argentina). Code, commits and docs are in English.

## What it does

- **Sign in with Google.** Each person has their own account; lists and history are private to them.
- **Lists.** Write a list as plain product names and edit it as often as you like.
- **Prices.** Looks each product up at Dino and Carrefour, lets you choose the match you want, and shows what the list costs in each store and split between both.
- **Shopping mode.** Scan a barcode with the phone camera (or type it), correct the shelf price, and watch the running total while you shop.
- **History.** Record what you bought, with the measure you bought it in, and import past purchases.
- **Favorites, suggested list and dashboard.** The products you buy most, a suggested list built from your history, and a summary of your spending.
- **Saved Dino prices.** Dino does not answer the servers the app runs on, so its prices are read from your own computer. See [Sync Dino prices](#sync-dino-prices).

## Stack

Next.js 15 (App Router) · React 19 · TypeScript · CSS Modules · TanStack Query · Supabase (auth, Postgres with row-level security, storage) · Vitest · Playwright · pnpm.

No Tailwind, no inline styles.

## Run it locally

You need Node 20.12 or newer, [pnpm](https://pnpm.io) and a Supabase project with Google sign-in turned on.

```bash
pnpm install
cp .env.example .env
```

Fill in `.env`. Every name is explained in [.env.example](.env.example); the app needs the Supabase ones to start. Apply the files in `supabase/migrations/` to your database in order, then:

```bash
pnpm dev
```

and open [http://localhost:3000](http://localhost:3000).

## Scripts

| Command | What it does |
|---|---|
| `pnpm dev` | Development server |
| `pnpm build` / `pnpm start` | Production build and server |
| `pnpm lint` | ESLint |
| `pnpm test` | Unit and component tests (Vitest) |
| `pnpm test:e2e` | End-to-end tests (Playwright). They build the app and run it against a fake Supabase and fake stores, so they need no keys |
| `pnpm test:live` | Checks against the real stores. Not part of CI |
| `pnpm sync:prices` | Reads Dino prices from this computer |

Database tests are the SQL files in `supabase/tests/`.

## Sync Dino prices

Setup, running and troubleshooting are in [docs/sync-prices.md](docs/sync-prices.md). The two values it needs are listed in [.env.sample](.env.sample).

## Project layout

```
app/                  Routes. A route's own code sits beside it in _components/ and _lib/
lib/                  Shared code: auth, stores (Dino, Carrefour), pricing, sync
supabase/migrations/  Database schema
supabase/tests/       SQL tests for the schema and row-level security
tests/                Unit, end-to-end and live tests
designs/              Design file (Pencil), described by DESIGN.md
docs/                 Guides
.prds/                Product plan and analysis
```

## How changes are made

- Every change goes through a pull request. Nobody commits directly to `main` or `staging`.
- Branches start from `staging`, are named `<type>/<short-action>`, and use [conventional commits](https://www.conventionalcommits.org).
- Flow: branch → pull request into `staging` → check the preview → pull request into `main`. Pull requests are rebase-merged.
- Choices made along the way are logged in [DECISIONS.md](DECISIONS.md).

## More

- [DESIGN.md](DESIGN.md): design system and rules
- [.prds/0001-shopping-assistant/PLAN.md](.prds/0001-shopping-assistant/PLAN.md): analysis and plan
- [DECISIONS.md](DECISIONS.md): assumptions and how to undo them

## Prices and store data

Prices come from the stores' public search endpoints and are only as fresh as the last lookup; the app shows how old a saved price is. Dedun is for personal, low-volume use, and the sync command asks Dino for at most one product per second. Ask the stores before using it more widely.
