import { describe, expect, it } from "vitest";
import { avatarUrlFor } from "./avatarUrl";

describe("avatarUrlFor", () => {
  it("returns null without a photo", () => {
    expect(avatarUrlFor({})).toBeNull();
    expect(avatarUrlFor({ username: "dana", avatarUpdatedAt: null })).toBeNull();
    expect(avatarUrlFor({ avatarUpdatedAt: new Date() })).toBeNull();
    expect(avatarUrlFor({ username: "dana", avatarUpdatedAt: "not a date" })).toBeNull();
  });

  it("prefers an explicit avatarUrl", () => {
    expect(avatarUrlFor({ username: "dana", avatarUpdatedAt: new Date(5), avatarUrl: "/api/avatars/x?v=1" })).toBe("/api/avatars/x?v=1");
  });

  it("versions the URL with a Date timestamp", () => {
    expect(avatarUrlFor({ username: "dana", avatarUpdatedAt: new Date(1_700_000_000_000) })).toBe("/api/avatars/dana?v=1700000000000");
  });

  it("accepts an ISO string timestamp", () => {
    const iso = "2026-12-10T16:00:00.000Z";
    expect(avatarUrlFor({ username: "dana", avatarUpdatedAt: iso })).toBe(`/api/avatars/dana?v=${Date.parse(iso)}`);
  });

  it("encodes the username", () => {
    expect(avatarUrlFor({ username: "a b/ü", avatarUpdatedAt: new Date(1) })).toBe("/api/avatars/a%20b%2F%C3%BC?v=1");
  });
});
