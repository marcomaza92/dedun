import { describe, expect, it } from "vitest";
import { DEFAULT_REDIRECT, isPublicPath, safeNextPath } from "@/lib/auth/paths";

describe("isPublicPath", () => {
  it.each(["/login", "/auth/callback", "/api/cron/price-snapshots", "/api/sync/queue", "/api/sync/results"])(
    "allows %s without a session",
    (path) => {
      expect(isPublicPath(path)).toBe(true);
    },
  );

  it.each(["/", "/lists", "/lists/42", "/dashboard", "/loginx", "/authors", "/api/stores/health", "/api/cronx", "/api/syncx"])(
    "protects %s",
    (path) => {
      expect(isPublicPath(path)).toBe(false);
    },
  );
});

describe("safeNextPath", () => {
  it("keeps same-origin paths, with query", () => {
    expect(safeNextPath("/lists/42?tab=2")).toBe("/lists/42?tab=2");
  });

  it.each([
    null,
    undefined,
    "",
    "lists",
    "//evil.example",
    "https://evil.example",
    "/\\evil.example",
    "/login",
    "/auth/callback?code=1",
  ])("falls back to the default for %s", (value) => {
    expect(safeNextPath(value)).toBe(DEFAULT_REDIRECT);
  });
});
