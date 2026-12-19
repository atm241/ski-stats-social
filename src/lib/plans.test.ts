import { describe, expect, it } from "vitest";
import { effectiveTier, entitlementsFor, FREE_PHOTOS_PER_DAY, nextSeasonExpiry, PRO_PHOTOS_PER_DAY } from "./plans";

describe("plans and entitlements", () => {
  const now = new Date("2026-12-19T12:00:00Z");

  it("treats missing or expired winter passes as free", () => {
    expect(effectiveTier(null, now)).toBe("free");
    expect(effectiveTier({ planTier: "free" }, now)).toBe("free");
    expect(effectiveTier({ planTier: "winter", planExpiresAt: "2026-09-01T00:00:00Z" }, now)).toBe("free");
    expect(effectiveTier({ planTier: "winter", planExpiresAt: "2027-09-01T00:00:00Z" }, now)).toBe("winter");
  });

  it("never expires founder passes", () => {
    expect(effectiveTier({ planTier: "founder", planExpiresAt: "2020-01-01T00:00:00Z" }, now)).toBe("founder");
    expect(entitlementsFor("founder").maxPhotosPerDay).toBe(PRO_PHOTOS_PER_DAY);
    expect(entitlementsFor("free").maxPhotosPerDay).toBe(FREE_PHOTOS_PER_DAY);
    expect(entitlementsFor("winter").watermarkFreeExports).toBe(true);
    expect(entitlementsFor("free").watermarkFreeExports).toBe(false);
  });

  it("sets nextSeasonExpiry to upcoming Sept 1 UTC with July early-buyer rollover", () => {
    expect(nextSeasonExpiry(new Date("2026-01-15T00:00:00Z")).toISOString()).toBe("2026-09-01T00:00:00.000Z");
    expect(nextSeasonExpiry(new Date("2026-06-30T00:00:00Z")).toISOString()).toBe("2026-09-01T00:00:00.000Z");
    expect(nextSeasonExpiry(new Date("2026-07-01T00:00:00Z")).toISOString()).toBe("2027-09-01T00:00:00.000Z");
    expect(nextSeasonExpiry(new Date("2026-12-19T00:00:00Z")).toISOString()).toBe("2027-09-01T00:00:00.000Z");
  });
});
