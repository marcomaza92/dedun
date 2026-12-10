import { describe, expect, it, vi } from "vitest";
import {
  lookUp,
  type LiveAnswer,
  type SavedProduct,
  type Sources,
} from "@/app/(shopping)/lists/[id]/scan/_lib/lookup";

const NOW = new Date("2026-12-10T15:00:00Z");
const TODAY = "2026-12-10T12:00:00.000Z";
const LAST_WEEK = "2026-12-03T12:00:00.000Z";
const CODE = "7790742034502";

function sources(saved: Partial<SavedProduct> = {}, live: LiveAnswer = { status: "not-sold" }) {
  return {
    saved: vi.fn<Sources["saved"]>(async () => ({ name: null, prices: {}, ...saved })),
    askCarrefour: vi.fn<Sources["askCarrefour"]>(async () => live),
    wantDinoPrice: vi.fn<Sources["wantDinoPrice"]>(async () => {}),
  };
}

const found: LiveAnswer = { status: "found", name: "Leche 1 L", price: 3000, seenAt: TODAY };

describe("lookUp", () => {
  it("answers from saved prices without asking a store", async () => {
    const from = sources({ name: "Leche", prices: { dino: { price: 2480, seenAt: LAST_WEEK } } });
    expect(await lookUp(from, CODE, "dino", NOW)).toEqual({
      status: "found",
      name: "Leche",
      prices: { dino: { price: 2480, seenAt: LAST_WEEK } },
    });
    expect(from.askCarrefour).not.toHaveBeenCalled();
    expect(from.wantDinoPrice).not.toHaveBeenCalled();
  });

  it("asks Carrefour when nothing is saved, and queues the barcode for Dino", async () => {
    const from = sources({}, found);
    expect(await lookUp(from, CODE, "dino", NOW)).toEqual({
      status: "found",
      name: "Leche 1 L",
      prices: { carrefour: { price: 3000, seenAt: TODAY } },
    });
    expect(from.wantDinoPrice).toHaveBeenCalledWith(CODE);
  });

  it("refreshes an old Carrefour price when the user is there", async () => {
    const from = sources(
      { name: "Leche", prices: { carrefour: { price: 2000, seenAt: LAST_WEEK } } },
      found,
    );
    const result = await lookUp(from, CODE, "carrefour", NOW);
    expect(result).toMatchObject({ prices: { carrefour: { price: 3000 } } });
  });

  it("keeps the old price when Carrefour cannot be asked", async () => {
    const from = sources(
      { name: "Leche", prices: { carrefour: { price: 2000, seenAt: LAST_WEEK } } },
      { status: "failed" },
    );
    const result = await lookUp(from, CODE, "carrefour", NOW);
    expect(result).toMatchObject({ status: "found", prices: { carrefour: { price: 2000 } } });
  });

  it("does not ask again for a price seen today", async () => {
    const from = sources({
      name: "Leche",
      prices: { carrefour: { price: 2000, seenAt: TODAY } },
    });
    await lookUp(from, CODE, "carrefour", NOW);
    expect(from.askCarrefour).not.toHaveBeenCalled();
  });

  it("says not found only when everyone answered", async () => {
    const from = sources();
    expect(await lookUp(from, CODE, "dino", NOW)).toEqual({ status: "not-found" });
    expect(from.wantDinoPrice).toHaveBeenCalledWith(CODE);
  });

  it("says it failed when Carrefour did not answer", async () => {
    const from = sources({}, { status: "failed" });
    expect(await lookUp(from, CODE, "dino", NOW)).toEqual({ status: "failed" });
  });

  it("says it failed when the saved prices could not be read", async () => {
    const from = sources();
    from.saved.mockRejectedValue(new Error("down"));
    expect(await lookUp(from, CODE, "dino", NOW)).toEqual({ status: "failed" });
  });

  it("still answers when the barcode cannot be queued", async () => {
    const from = sources({}, found);
    from.wantDinoPrice.mockRejectedValue(new Error("down"));
    expect(await lookUp(from, CODE, "dino", NOW)).toMatchObject({ status: "found" });
  });
});
