# Dedun — design research and direction

Input for G-03 and DS-01. Not a design spec: `DESIGN.md` is proposed by the design agent and approved by the owner.

Read from public product pages and articles on 2026-12-06, not from hands-on use of the apps. Vendor pages describe themselves favourably.

## What each app does well

| App | Worth borrowing | Source |
|---|---|---|
| AnyList | Items group themselves by category; suggestions as you type; optional photo per item | [anylist.com](https://www.anylist.com/) |
| Bring! | Visual, group-friendly lists; weekly recipes and flyer offers that add to the list in one tap | [getbring.com](https://www.getbring.com/) · [review roundup](https://hackceleration.com/labs/use-case/shared-grocery-list-app) |
| OurGroceries | Plain and quick; works on every device | [roundup](https://www.nerdwallet.com/article/finance/best-grocery-list-apps) |
| PrecioYa (Argentina) | Every result shows the chain logo and price per kg or litre, sorted by that unit price; the list says which chain is cheapest per item and compares "split between stores" with "all in one"; bank benefits kept apart from totals | [article](https://infonegocios.info/plus/precioya-la-app-que-compara-precios-de-supermercados-en-tiempo-real-con-diferencias-de-hasta-81-por-el-mismo-producto) |
| Precios Claros, Pricely, Mirá | Compare a whole basket across chains; barcode search (Pricely) | [overview](https://www.naranjax.com/blog/herramientas-gratis-para-comparar-precios-en-argentina-y-obtener-reintegros) |
| Baymard grocery research | Show "buy again" where shoppers already look, not in a long order history; show substitutions inside the cart and let people pick their own; swap "Add" for a quantity stepper once added | [Baymard](https://baymard.com/blog/online-grocery-ecommerce-ux-2026) |

## What Dedun borrows

1. **Quick add with suggestions from the user's own history** (AnyList). Feeds the remembered matches in PTS section 7.
2. **Items grouped by category**, sections collapsible (AnyList).
3. **Unit price next to every price, ranked by it** (PrecioYa). This is the "top 5 cheapest" list.
4. **Store logo and a photo on each candidate** (PrecioYa, AnyList).
5. **Cheapest store per item, plus split versus single-store totals** (PrecioYa). Feeds "cheaper next time".
6. **Buy again on the lists screen itself**: favorites and the suggested list at the top (Baymard).
7. **A quantity stepper replaces the add button** once an item is on the list (Baymard).
8. **Let the user search again and choose their own alternative** (Baymard).
9. **Checking items off in the shop** with a large tap target.

Left out: ads, recipes, flyers, bank-benefit tracking, voice input and shared real-time lists. Lists are private by decision. Flyers and benefits could return later.

## Direction

- **Mobile-first.** Design 320 px first, then 820 and 1440. One column on mobile; the main action sits in thumb reach at the bottom.
- **Simple.** One primary action per screen and state, a clearly secondary style for the rest, and plain words on every button ("Price this list", "Mark as purchased").
- **Cozy.** Warm cream background, warm brown text instead of black, one terracotta accent for the main action, sage green for savings, honey for highlights. Rounded corners, generous spacing, soft shadows. A warm dark theme, not inverted colours.
- **Accessible.** Contrast meets WCAG 2.2 AA, targets are at least 48 px, and price changes use an arrow or label as well as colour.
- **Friendly empty states** on every data-driven view (PTS section 13).

The exact palette, type and components are for DS-01 to propose.
