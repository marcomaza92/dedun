# Dedun — Linear issues

Created 2026-12-06 in the [Dedun project](https://linear.app/dedun/project/dedun-f0e564f809f3). Linear is the source of truth; this is a snapshot of the initial breakdown.

| Key | Linear | Title | Blocked by |
|---|---|---|---|
| G-01 | DED-5 | Approve product scope and plan | — |
| G-02 | DED-6 | Approve architecture, hosting and data model | — |
| G-03 | DED-7 | Approve design direction and rubric | — |
| G-04 | DED-8 | Approve QA strategy | — |
| I-01 | DED-9 | Set up the agentic pipeline | — |
| I-02 | DED-10 | Ship the migrated grocery calculator | — |
| I-03 | DED-11 | Upgrade Next.js to the latest patched release | G-02, I-02 |
| I-04 | DED-12 | Set up Vercel, Supabase and Google sign-in | G-02, I-03 |
| I-05 | DED-13 | Create the accounts schema, row-level security and avatar storage | I-04 |
| I-06 | DED-14 | Create the lists and purchases schema with row-level security | I-05 |
| Q-01 | DED-15 | Set up Vitest, Playwright and CI | G-04, I-03 |
| DS-01 | DED-16 | Design system genesis | G-03 |
| D-01 | DED-17 | Design the login screen | DS-01 |
| D-02 | DED-18 | Design the profile page | DS-01 |
| D-03 | DED-19 | Design list history, list editor and empty states | DS-01 |
| D-04 | DED-20 | Design the product choice screen | DS-01 |
| D-05 | DED-21 | Design the favorites page | DS-01 |
| D-06 | DED-22 | Design the dashboard | DS-01 |
| D-07 | DED-23 | Design the suggested list | DS-01 |
| DEV-01 | DED-24 | Add sign-in with Google | D-01, I-05, Q-01 |
| DEV-02 | DED-25 | Add the profile page | D-02, DEV-01 |
| DEV-03 | DED-26 | Store private lists and list history | D-03, I-06, DEV-01 |
| DEV-04 | DED-27 | Build the shared empty state | D-03, DEV-01 |
| DEV-05 | DED-28 | Record purchases and import the old session archive | DEV-03 |
| DEV-06 | DED-29 | Add user-defined measures and size parsing | Q-01 |
| DEV-07 | DED-30 | Add Dino and Carrefour adapters for Córdoba | Q-01 |
| I-07 | DED-31 | Save weekly price snapshots | DEV-07 |
| DEV-08 | DED-32 | Price lists in batches | DEV-06, DEV-07 |
| DEV-09 | DED-33 | Build the product choice screen | D-04, DEV-08 |
| DEV-10 | DED-34 | Remember matches and compare totals per store | DEV-09 |
| DEV-11 | DED-35 | Add favorites and product activity | D-05, DEV-04, DEV-10 |
| DEV-12 | DED-36 | Build the dashboard | D-06, DEV-05, DEV-04, I-07, DEV-11 |
| DEV-13 | DED-37 | Build the suggested list for next month | D-07, DEV-05, DEV-04, DEV-11 |
| Q-02 | DED-38 | Test sign-in with Google | DEV-01, Q-01 |
| Q-03 | DED-39 | Test the profile page | DEV-02, Q-01 |
| Q-04 | DED-40 | Test lists, history, purchases and empty states | DEV-03, DEV-04, DEV-05, Q-01 |
| Q-05 | DED-41 | Test measures, pricing and product choice | DEV-06, DEV-07, DEV-08, DEV-09, DEV-10, Q-01 |
| Q-06 | DED-42 | Test favorites | DEV-11, Q-01 |
| Q-07 | DED-43 | Test the dashboard | DEV-12, Q-01 |
| Q-08 | DED-44 | Test the suggested list | DEV-13, Q-01 |
| Q-09 | DED-45 | Run the full regression | Q-02, Q-03, Q-04, Q-05, Q-06, Q-07, Q-08 |
| DEV-14 | DED-46 | Release to production | Q-09 |
| DEV-15 | DED-47 | Evaluate Copilot pre-selection | DEV-10 |
| DEV-16 | DED-48 | Translate the interface to Spanish | I-02 |
| I-08 | DED-49 | Record Google-only sign-in and Spanish interface in the plan | — |
