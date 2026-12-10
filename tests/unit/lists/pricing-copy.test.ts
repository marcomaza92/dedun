import { describe, expect, it } from "vitest";
import { dinoPriceAge, incompleteMessage } from "@/app/(shopping)/lists/_lib/pricing-copy";

describe("dinoPriceAge", () => {
  const now = new Date("2026-12-10T15:00:00Z");

  it("counts calendar days in Córdoba", () => {
    expect(dinoPriceAge("2026-12-10T04:00:00Z", now).label).toBe("Precio de Dino de hoy");
    // 23:00 on the 9th in Córdoba.
    expect(dinoPriceAge("2026-12-10T02:00:00Z", now).label).toBe("Precio de Dino de ayer");
    expect(dinoPriceAge("2026-12-08T15:00:00Z", now).label).toBe("Precio de Dino de hace 2 días");
  });

  it("marks a price as old after 7 days", () => {
    expect(dinoPriceAge("2026-12-03T15:00:00Z", now)).toEqual({
      label: "Precio de Dino de hace 7 días",
      old: false,
    });
    expect(dinoPriceAge("2026-12-02T15:00:00Z", now)).toEqual({
      label: "Precio de Dino de hace 8 días (viejo)",
      old: true,
    });
  });
});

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
