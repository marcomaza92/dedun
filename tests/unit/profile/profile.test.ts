import { describe, expect, it } from "vitest";
import {
  AVATAR_MAX_BYTES,
  checkAvatarFile,
  sniffAvatarType,
} from "@/app/(account)/profile/_lib/avatar";
import { initials, NAME_MAX_LENGTH, normalizeName } from "@/app/(account)/profile/_lib/profile";
import { isTheme, themeAttribute } from "@/lib/theme";

describe("normalizeName", () => {
  it("trims and turns an empty name into null", () => {
    expect(normalizeName("  Ana Gómez ")).toBe("Ana Gómez");
    expect(normalizeName("   ")).toBeNull();
  });

  it("cuts to the database limit without splitting an emoji", () => {
    const long = "a".repeat(NAME_MAX_LENGTH - 1) + "🛒🛒";
    expect(normalizeName(long)).toBe("a".repeat(NAME_MAX_LENGTH - 1) + "🛒");
  });
});

describe("initials", () => {
  it.each([
    ["Ana Gómez", "AG"],
    ["ana maría de los ángeles", "AÁ"],
    ["Beto", "B"],
    ["  ", ""],
  ])("%j → %j", (name, expected) => {
    expect(initials(name)).toBe(expected);
  });
});

describe("checkAvatarFile", () => {
  it("accepts the bucket's types up to 2 MiB", () => {
    for (const type of ["image/jpeg", "image/png", "image/webp"]) {
      expect(checkAvatarFile({ type, size: AVATAR_MAX_BYTES })).toBeNull();
    }
  });

  it("rejects a bigger file", () => {
    expect(checkAvatarFile({ type: "image/png", size: AVATAR_MAX_BYTES + 1 })).toBe("too-big");
  });

  it("rejects other types, including SVG", () => {
    expect(checkAvatarFile({ type: "image/svg+xml", size: 10 })).toBe("wrong-type");
    expect(checkAvatarFile({ type: "", size: 10 })).toBe("wrong-type");
  });
});

describe("sniffAvatarType", () => {
  const bytes = (...values: number[]) => new Uint8Array(values);

  it("recognises JPEG, PNG and WebP", () => {
    expect(sniffAvatarType(bytes(0xff, 0xd8, 0xff, 0xe0))).toBe("image/jpeg");
    expect(sniffAvatarType(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a))).toBe("image/png");
    expect(sniffAvatarType(new TextEncoder().encode("RIFF0000WEBPVP8 "))).toBe("image/webp");
  });

  it("rejects anything else, whatever it claims to be", () => {
    expect(sniffAvatarType(new TextEncoder().encode("<svg onload=alert(1)>"))).toBeNull();
    expect(sniffAvatarType(new TextEncoder().encode("RIFF0000WAVE"))).toBeNull();
    expect(sniffAvatarType(bytes())).toBeNull();
  });
});

describe("theme", () => {
  it("accepts only the stored values", () => {
    expect(["light", "dark", "system"].every(isTheme)).toBe(true);
    expect(isTheme("blue")).toBe(false);
    expect(isTheme(undefined)).toBe(false);
  });

  it("sets no attribute when the device decides", () => {
    expect(themeAttribute("dark")).toBe("dark");
    expect(themeAttribute("light")).toBe("light");
    expect(themeAttribute("system")).toBeUndefined();
    expect(themeAttribute('"><script>')).toBeUndefined();
  });
});
