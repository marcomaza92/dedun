import { describe, expect, it } from "vitest";
import {
  bestOffer,
  listsPerProduct,
  sections,
  type StoreRow,
} from "@/app/(shopping)/favorites/_lib/derive";
import type { FavoriteProduct } from "@/app/(shopping)/favorites/_lib/model";

const list = (...items: string[][]) => ({
  list_items: items.map((ids) => ({ item_matches: ids.map((product_id) => ({ product_id })) })),
});

describe("listsPerProduct", () => {
  it("counts lists, not items or stores", () => {
    const counts = listsPerProduct([
      // The same product in both stores, and again on a second line.
      list(["yerba", "yerba"], ["yerba"]),
      list(["yerba"], ["leche"]),
      list([]),
    ]);
    expect(counts.get("yerba")).toBe(2);
    expect(counts.get("leche")).toBe(1);
  });
});

const product = (
  productId: string,
  lists: number,
  state: FavoriteProduct["state"] = "none",
): FavoriteProduct => ({ productId, name: productId, offer: null, lists, state });

const ids = (products: FavoriteProduct[]) => products.map((p) => p.productId);

describe("sections", () => {
  it("makes a product a favorite from its second list", () => {
    const { frequent } = sections([product("once", 1), product("twice", 2), product("often", 5)]);
    expect(ids(frequent)).toEqual(["often", "twice"]);
  });

  it("shows a pinned product whatever its activity, and only once", () => {
    const { pinned, frequent } = sections([product("new", 0, "pinned"), product("old", 4, "pinned")]);
    expect(ids(pinned)).toEqual(["old", "new"]);
    expect(frequent).toEqual([]);
  });

  it("keeps a hidden product out, however often it is chosen", () => {
    const { pinned, frequent, hidden } = sections([product("soap", 9, "hidden")]);
    expect([...pinned, ...frequent]).toEqual([]);
    expect(ids(hidden)).toEqual(["soap"]);
  });
});

const row = (
  store: StoreRow["store"],
  price: number | null,
  extra: Partial<StoreRow["price_snapshots"][number]> = {},
  content: [number, "g" | "unit"] | null = [500, "g"],
): StoreRow => ({
  store,
  products: {
    name: "Café",
    content_amount: content?.[0] ?? null,
    content_unit: content?.[1] ?? null,
  },
  price_snapshots:
    price === null ? [] : [{ price, fetched_at: "2026-12-01T00:00:00Z", ...extra }],
});

describe("bestOffer", () => {
  it("takes the cheaper store and works out the price per kilo", () => {
    expect(bestOffer([row("dino", 8000), row("carrefour", 7890)])).toEqual({
      store: "carrefour",
      price: 7890,
      unitPrice: { price: 15780, per: "kg" },
    });
  });

  it("skips a store that is out of stock while another has it", () => {
    const out = row("dino", 100, { in_stock: false });
    expect(bestOffer([out, row("carrefour", 200)])?.store).toBe("carrefour");
    expect(bestOffer([out])?.store).toBe("dino");
  });

  it("uses the latest price of a store, even when an older code was cheaper", () => {
    const old = row("dino", 100, { fetched_at: "2026-01-01T00:00:00Z" });
    expect(bestOffer([old, row("dino", 300)])?.price).toBe(300);
  });

  it("does not guess a unit price without a size", () => {
    expect(bestOffer([row("dino", 100, {}, null)])?.unitPrice).toBeNull();
  });

  it("reads the price of something sold by weight as per kilo", () => {
    expect(bestOffer([row("dino", 900, { sold_by_weight: true })])?.unitPrice).toEqual({
      price: 900,
      per: "kg",
    });
  });

  it("is empty when no store ever showed a price", () => {
    expect(bestOffer([row("dino", null)])).toBeNull();
  });
});
