import { describe, expect, it } from "vitest";
import { incompleteMessage } from "@/app/(shopping)/lists/_lib/pricing-copy";

describe("incompleteMessage", () => {
  it("blames a store only for the products it failed on", () => {
    expect(incompleteMessage({ failed: 1, pending: 0 })).toBe(
      "Falta el precio de 1 producto: una tienda no respondió.",
    );
  });

  it("does not mention a store for products never searched", () => {
    expect(incompleteMessage({ failed: 0, pending: 2 })).toBe("Todavía no buscamos 2 productos.");
  });

  it("counts each kind on its own when there are both", () => {
    expect(incompleteMessage({ failed: 2, pending: 1 })).toBe(
      "Faltan los precios de 2 productos: una tienda no respondió. Todavía no buscamos 1 producto.",
    );
  });
});
