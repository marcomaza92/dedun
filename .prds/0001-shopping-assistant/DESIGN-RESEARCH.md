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

## Argentine stores on a phone

Screenshots of each home page at 390 px wide, taken 2026-12-06 with a headless browser.

| Site | What it does | Take |
|---|---|---|
| Dino / Super MaMi ([dinoonline.com.ar](https://www.dinoonline.com.ar/super/home)) | Yellow header with menu, logo and search icon. Two-column product grid: large price, "x un.", price without national taxes, struck-through old price, name cut at two lines, a cart button with only an icon. The unit price is printed raw ("$ 3900.0 x Kilogramo1"). A floating help bubble and a promo pop-up cover content | The two-column grid with a big price and a struck old price scans fast. Avoid covering overlays, icon-only add buttons, cut names and raw unit prices |
| Carrefour ([carrefour.com.ar](https://www.carrefour.com.ar/)) | A large search field ("¿Qué estás buscando hoy?") with a microphone; header icons for menu, express delivery, favorites (heart), account and cart with a count; category chips that scroll sideways | Search first. A heart for favorites. Chips as shortcuts |
| Jumbo ([jumbo.com.ar](https://www.jumbo.com.ar/)) | Search sits in the header on one row between the logo and the cart count | One compact header row |
| Coto ([cotodigital.com.ar](https://www.cotodigital.com.ar/)) | Large search ("¿Qué querés comprar hoy?", in voseo), one red button, big icon cards for Descuentos and Ofertas, a weekly strip with prices per kg | Voseo copy suits the audience. Large shortcut cards |
| Uber Eats ([ubereats.com/ar](https://www.ubereats.com/ar)) | Only the first screen was reachable: a bottom sheet with one dark primary button, one light secondary button and one text link, with very round corners | Three levels of button emphasis; bottom sheets for choices |
| PedidosYa | Blocked automated access ("Acceso ha sido denegado"); not worked around | Not assessed. No reliable source found for its reorder or list features |
| Mercado Libre supermarket | The URL I tried returned "page doesn't exist" | Not assessed |

Uber says shoppers can choose how unavailable items are replaced ([newsroom](https://www.uber.com/us/en/newsroom/grocery-product/)), and Baymard found 76% of users had at least some difficulty choosing substitutions ([Baymard](https://baymard.com/blog/grocery-substitutions)). Dedun's "pick from five" screen should stay simple for that reason.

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

10. **Search first**: a large search field at the top, with a plain prompt (Carrefour, Coto).
11. **One compact header row**: menu, logo, search, list count (Jumbo, Carrefour).
12. **Three levels of button emphasis**: one primary, one soft secondary, one text link (Uber Eats).
13. **Sideways category chips** as shortcuts (Carrefour, Coto).
14. **Plain Argentine Spanish in voseo** if the interface is in Spanish (Coto). The language is an open question.

Avoid: banners above the content, floating overlays, icon-only add buttons, cut-off names, raw unit prices, long capitalised legal text.

Left out: ads, recipes, flyers, bank-benefit tracking, voice input and shared real-time lists. Lists are private by decision. Flyers and benefits could return later.

## Direction

- **Mobile-first.** Design 320 px first, then 820 and 1440. One column on mobile; the main action sits in thumb reach at the bottom.
- **Simple.** One primary action per screen and state, a clearly secondary style for the rest, and plain words on every button ("Price this list", "Mark as purchased").
- **Cozy.** Warm cream background, warm brown text instead of black, one terracotta accent for the main action, sage green for savings, honey for highlights. Rounded corners, generous spacing, soft shadows. A warm dark theme, not inverted colours.
- **Accessible.** Contrast meets WCAG 2.2 AA, targets are at least 48 px, and price changes use an arrow or label as well as colour.
- **Friendly empty states** on every data-driven view (PTS section 13).

The exact palette, type and components are for DS-01 to propose.
