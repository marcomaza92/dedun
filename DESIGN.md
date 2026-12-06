# DESIGN.md — Dedun

Single source of truth for style tokens and base components. Proposed by the design agent in DS-01 (DED-16); changes need design-agent generation and owner approval. Never edit by hand.

Direction comes from `.prds/0001-shopping-assistant/DESIGN-RESEARCH.md`. Visual frames live in `designs/dedun.pen`, group `[DS-01]`.

## Principles

- **Mobile-first.** Design 320 px first, then 820 and 1440. One column on mobile; the main action sits in thumb reach at the bottom.
- **Simple.** One primary action per screen and state. Plain words on buttons.
- **Cozy.** Warm cream surfaces, warm brown text (never pure black), one terracotta accent for the main action, sage for savings, honey for highlights. Rounded shapes, generous spacing, soft shadows. The dark theme is warm, not inverted.
- **Accessible.** WCAG 2.2 AA, targets at least 48 px, state is never shown by colour alone.
- **Friendly empty states** on every data-driven view (PTS section 13).
- **Spanish (Argentina, voseo)** for all interface copy: "Ingresá", "Elegí", "Marcá". Prices in ARS, es-AR format: `$ 1.250,00`.

## Color tokens

Names match the Pencil variables. Light is the default; dark applies with `prefers-color-scheme: dark` (and a profile override later). In CSS they become custom properties (`--background`, `--primary`, ...).

| Token | Light | Dark | Use |
|---|---|---|---|
| `--background` | `#FBF5EA` | `#1E1713` | Page |
| `--foreground` | `#3B2A20` | `#F4EADB` | Body text |
| `--card` / `--popover` | `#FFFDF8` | `#2A211B` | Cards, fields, sheets |
| `--card-foreground` | `#3B2A20` | `#F4EADB` | Text on cards |
| `--primary` | `#B8472B` | `#E07A57` | The one main action, links, focus |
| `--primary-foreground` | `#FFFFFF` | `#1E1713` | Text on primary |
| `--secondary` | `#F1E4CF` | `#3A2E26` | Soft secondary buttons, table header |
| `--secondary-foreground` | `#3B2A20` | `#F4EADB` | Text on secondary |
| `--muted` | `#F4EBDB` | `#2A211B` | Quiet areas, category rows, disabled |
| `--muted-foreground` | `#6E5B4D` | `#C7B6A2` | Secondary text, placeholders |
| `--accent` | `#F7DFA0` | `#5A4520` | Honey highlights ("Más barato") |
| `--accent-foreground` | `#3B2A20` | `#F7DFA0` | Text on accent |
| `--destructive` | `#A12B3A` | `#F08A93` | Errors, remove |
| `--border` | `#E6D9C5` | `#4A3C32` | Dividers, card outlines (decorative) |
| `--input` | `#8F7A66` | `#9C8774` | Field outline (needs 3:1) |
| `--ring` | `#B8472B` | `#E07A57` | Focus ring |
| `--color-success` / `-foreground` | `#E1EBDA` / `#2F5A36` | `#243024` / `#B9DDB4` | Savings, price went down |
| `--color-warning` / `-foreground` | `#F9E7B5` / `#6B4A00` | `#3A2E12` / `#F5CF73` | Notices |
| `--color-error` / `-foreground` | `#F6DCDC` / `#8A1F2D` | `#3D1E22` / `#F5A9B0` | Error banners |
| `--color-info` / `-foreground` | `#E1E8F0` / `#234466` | `#1F2A38` / `#A9C5E8` | Neutral info |

### Contrast (WCAG 2.2 AA, computed)

All text pairs are at least 4.5:1 and the field outline at least 3:1.

| Pair | Light | Dark |
|---|---|---|
| `foreground` on `background` | 12.6 | 14.9 |
| `muted-foreground` on `background` | 5.9 | 9.0 |
| `primary-foreground` on `primary` | 5.3 | 6.0 |
| `primary` on `background` (links) | 4.9 | 6.0 |
| `accent-foreground` on `accent` | 10.4 | 6.9 |
| `success` / `warning` / `error` / `info` foreground on its fill | 6.5 / 6.6 / 7.0 / 8.1 | 9.2 / 8.9 / 8.0 / 8.2 |
| `input` outline on `card` | 4.0 | 4.6 |

## Typography

One family: **Nunito** (rounded, friendly, free). Fallback `system-ui, sans-serif`. Tokens `--font-primary` and `--font-secondary` both resolve to it. Minimum text size 14 px; body 16 px.

| Role | Size / weight |
|---|---|
| Price (hero) | 28 / 800 |
| Title | 20–22 / 800 |
| Product name | 18 / 700 |
| Body, buttons, field value | 16–17 / 400, 700 for buttons |
| Label | 15 / 700 |
| Helper, unit price, badge | 14–15 / 400–800 |

Numbers in tables and prices use tabular figures. Unit price is always printed next to the price in words ("$ 2.480,00 por litro"), never raw.

## Shape, space, elevation

| Token | Value | Use |
|---|---|---|
| `--radius-s` | 12 | Swatches, small chips |
| `--radius-m` | 16 | Fields, tables |
| `--radius-l` | 24 | Cards, empty states |
| `--radius-pill` | 999 | Buttons, badges |
| `--target-min` | 48 | Minimum touch target |
| `space-1`, `-2`, `-3`, `-4`, `-6`, `-8`, `-12`, `-16`, `-24` | 4, 8, 12, 16, 24, 32, 48, 64, 96 | Gaps and padding |

Elevation is one soft shadow for cards: `0 4px 16px` in `#3B2A20` at 8 % opacity (light), none needed in dark (use `--border`).

## Components

Frames are named `[DS-01] {Component} — {Variant}` in `designs/dedun.pen`.

### Button

Height 52 (text link 48), horizontal padding 28 (link 16), pill radius, label 17 / 700. Three levels of emphasis: one primary per screen and state, a soft secondary, a text link.

| Variant | Fill | Text |
|---|---|---|
| Primary | `--primary` | `--primary-foreground` |
| Secondary | `--secondary` | `--secondary-foreground` |
| Text Link | none | `--primary`, underlined |
| Disabled | `--muted` + `--border` outline | `--muted-foreground` |

Plain words: "Poner precio a la lista", "Marcar como comprada". No icon-only buttons for primary actions.

### Field

Vertical: label (15 / 700), input (height 52, radius `--radius-m`, fill `--card`, 16 px side padding), helper (14). Width fills the container; 320 on mobile.

| Variant | Outline | Extra |
|---|---|---|
| Default | `--input` 1.5 | Placeholder in `--muted-foreground` |
| Focused | `--ring` 3 | — |
| Error | `--destructive` 2 | Alert icon in the field and a bold message in `--destructive`: colour is never the only signal |

### Table

Radius `--radius-m`, outline `--border`, clipped. Header row 44 on `--secondary` (14 / 800), optional category row 36 on `--muted`, data rows 56 with a bottom `--border`, total row 56 on `--secondary` (800). Columns: name (fills, wraps), quantity (44, centered), price (100, right-aligned, es-AR). On mobile it stays three columns; wider layouts add columns, never smaller text.

### Card

Radius `--radius-l`, fill `--card`, 1 px `--border`, the card shadow, padding 20, gap 8–12.

- **Default**: title + one muted line.
- **Product**: store logo + name, optional "Más barato" badge (`--accent`, icon + words), product name (18 / 700, never cut), large price with unit price below, and a price-change chip. The chip pairs an arrow with a label ("Bajó 4 % este mes") on `--color-success`; a rise uses an up arrow with `--color-warning`.

### Empty State

One shared component for every data-driven view. Radius `--radius-l`, fill `--background`, padding 32, centered: 96 px honey circle with a 44 px line icon, title (22 / 800), one friendly sentence (16, muted), and an optional primary button. Copy comes from PTS section 13.

| Variant | When |
|---|---|
| With Action | There is a next step ("Crear una lista", "Ir a mis listas") |
| Without Action | Nothing to do but wait ("Volvé el mes que viene.") |

## Accessibility checklist

- Targets at least 48 × 48 px; spacing keeps neighbours apart.
- Visible focus ring (`--ring`, 3 px) on every interactive element.
- Price changes and field errors use an icon or label as well as colour.
- Every icon-only control has an `aria-label` in Spanish.
- Respect `prefers-reduced-motion`; micro motion 150 ms, transitions 350 ms.

## Implementation notes

- No Tailwind, no inline styles: tokens become CSS custom properties in `app/globals.css`, components use CSS Modules.
- The current calculator styles (`--ink`, `--paper`, `--line`) are replaced by these tokens when the first feature screen lands; this PR does not touch app code.
- `designs/dedun.pen` still holds leftover Yorokobu variables (`color-primary`, `font-display`, ...). They are unused and can be removed in a later cleanup.
