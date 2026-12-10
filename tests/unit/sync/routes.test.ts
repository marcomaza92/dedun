import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/sync/queue/route";
import { POST } from "@/app/api/sync/results/route";
import { createCatalogClient } from "@/lib/catalog/save";
import { readQueue, saveResults } from "@/lib/sync/repository";
import { dinoProduct } from "./helpers";

vi.mock("@/lib/catalog/save", () => ({ createCatalogClient: vi.fn(() => ({})) }));
vi.mock("@/lib/sync/repository", () => ({ readQueue: vi.fn(), saveResults: vi.fn() }));

const body = JSON.stringify({
  results: [{ kind: "name", term: "yerba", products: [dinoProduct()] }],
});

const get = (authorization?: string) =>
  GET(new Request("https://app.example/api/sync/queue", { headers: authorization ? { authorization } : {} }));

const post = (authorization?: string, text = body) =>
  POST(
    new Request("https://app.example/api/sync/results", {
      method: "POST",
      headers: authorization ? { authorization } : {},
      body: text,
    }),
  );

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("SYNC_TOKEN", "secret");
  vi.mocked(readQueue).mockResolvedValue({ names: ["yerba"], barcodes: [] });
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("the sync endpoints without the right token", () => {
  it.each([undefined, "", "secret", "Bearer wrong", "Bearer secret2", "bearer secret"])(
    "answer 401 to %s and touch nothing",
    async (authorization) => {
      expect((await get(authorization)).status).toBe(401);
      expect((await post(authorization)).status).toBe(401);
      expect(createCatalogClient).not.toHaveBeenCalled();
      expect(saveResults).not.toHaveBeenCalled();
    },
  );

  it.each(["Bearer ", "Bearer undefined", "Bearer secret"])(
    "refuse everyone (%s) when SYNC_TOKEN is not set",
    async (authorization) => {
      vi.stubEnv("SYNC_TOKEN", "");
      expect((await get(authorization)).status).toBe(401);
      expect((await post(authorization)).status).toBe(401);
      expect(createCatalogClient).not.toHaveBeenCalled();
    },
  );
});

describe("the sync endpoints with the token", () => {
  it("give the queue and nothing else", async () => {
    const response = await get("Bearer secret");
    expect(await response.json()).toEqual({ names: ["yerba"], barcodes: [] });
  });

  it("save a valid batch", async () => {
    const response = await post("Bearer secret");
    expect(await response.json()).toEqual({ saved: 1 });
    expect(saveResults).toHaveBeenCalledOnce();
  });

  it.each([
    ["not JSON", "{", 400],
    ["an invalid batch", JSON.stringify({ results: [] }), 400],
    ["a huge body", " ".repeat(1_000_001), 413],
  ])("write nothing for %s", async (_, text, status) => {
    expect((await post("Bearer secret", text)).status).toBe(status);
    expect(saveResults).not.toHaveBeenCalled();
  });

  it("answer 500 when saving fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(saveResults).mockRejectedValueOnce(new Error("down"));
    expect((await post("Bearer secret")).status).toBe(500);
  });
});
