import { describe, expect, it } from "vitest";
import { parseArchive } from "@/app/(shopping)/lists/_lib/archive";
import { parsePurchaseImport } from "@/app/(shopping)/lists/_lib/purchase";

const TODAY = "2026-12-10";

const row = (over: object = {}) => ({
  id: "r1",
  name: "Leche",
  category: "Lácteos",
  quantity: 2,
  unitPrice: 1500,
  distribution: {},
  ...over,
});

const session = (over: object = {}) => ({
  id: "s1",
  name: "Compra de octubre",
  savedAt: "2026-10-14T15:00:00.000Z",
  people: [],
  rows: [row()],
  ...over,
});

const parse = (value: unknown) => parseArchive(JSON.stringify(value), TODAY);

describe("parseArchive", () => {
  it("turns a session into a purchase, keeping its prices", () => {
    expect(parse([session()])).toEqual([
      {
        key: "s1",
        name: "Compra de octubre",
        date: "2026-10-14",
        lines: [{ name: "Leche", category: "Lácteos", quantity: 2, unitPrice: 1500 }],
      },
    ]);
  });

  it("dates a session by Córdoba's clock, not UTC", () => {
    expect(parse([session({ savedAt: "2026-10-15T01:30:00.000Z" })])![0].date).toBe("2026-10-14");
  });

  it("never dates a purchase in the future, and uses today when there is no date", () => {
    expect(parse([session({ savedAt: "2031-01-01T12:00:00Z" })])![0].date).toBe(TODAY);
    expect(parse([session({ savedAt: "ayer" })])![0].date).toBe(TODAY);
  });

  it("reads a price of 0 as unknown", () => {
    expect(parse([session({ rows: [row({ unitPrice: 0 })] })])![0].lines[0].unitPrice).toBeNull();
  });

  it("leaves out rows without a name or a quantity", () => {
    const rows = [row(), row({ name: "  " }), row({ quantity: 0 }), "basura"];
    expect(parse([session({ rows })])![0].lines).toHaveLength(1);
  });

  it("leaves out sessions with nothing to save", () => {
    expect(parse([session({ rows: [] }), null, { name: "x" }])).toEqual([]);
  });

  it("accepts a single exported session", () => {
    expect(parse(session())).toHaveLength(1);
  });

  it("lists the newest first and each session once", () => {
    const older = session({ id: "s0", savedAt: "2026-09-11T12:00:00Z" });
    expect(parse([older, session(), session()])!.map((s) => s.key)).toEqual(["s1", "s0"]);
  });

  it("gives a session without an id the same key every time", () => {
    const [first] = parse([session({ id: undefined })])!;
    const [again] = parseArchive(JSON.stringify([session({ id: undefined })]), "2027-01-01")!;
    const [other] = parse([session({ id: undefined, name: "Otra" })])!;
    expect(first.key).toBe(again.key);
    expect(first.key).not.toBe(other.key);
  });

  it("rejects what is not an archive", () => {
    expect(parseArchive("{not json", TODAY)).toBeNull();
    expect(parse({ hola: 1 })).toBeNull();
    expect(parse("texto")).toBeNull();
  });

  it("produces sessions the server accepts", () => {
    const rows = [row({ name: "x".repeat(300), category: "c".repeat(90), unitPrice: 0 })];
    const [purchase] = parse([session({ name: "n".repeat(300), rows })])!;
    expect(parsePurchaseImport(purchase, TODAY)).toEqual(purchase);
  });
});

describe("parsePurchaseImport", () => {
  const valid = parse([session()])![0];

  it.each([
    ["a future date", { date: "2026-12-11" }],
    ["a day that does not exist", { date: "2026-02-30" }],
    ["no key", { key: "" }],
    ["no name", { name: " " }],
    ["no lines", { lines: [] }],
    ["too many lines", { lines: Array(501).fill(valid.lines[0]) }],
    ["a bad line", { lines: [{ ...valid.lines[0], quantity: -1 }] }],
  ])("rejects %s", (_, change) => {
    expect(parsePurchaseImport({ ...valid, ...change }, TODAY)).toBeNull();
  });
});
