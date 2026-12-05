import { describe, expect, it } from "vitest";
import { DEFAULT_SKIER_KIT, normalizeHex, parseSkierKit } from "./skierKit";

describe("SkierKit hex customization", () => {
  it("normalizes 6-digit, 3-digit, and bare hex strings and rejects invalid values", () => {
    expect(normalizeHex("#FF33AA", "#000000")).toBe("#ff33aa");
    expect(normalizeHex("00ff88", "#000000")).toBe("#00ff88");
    expect(normalizeHex("#f0a", "#000000")).toBe("#ff00aa");
    expect(normalizeHex("not-a-color", "#123456")).toBe("#123456");
  });

  it("parses JSON strings and partial objects cleanly with safe defaults", () => {
    const kit = parseSkierKit(
      JSON.stringify({ style: "snowboard", stance: "goofy", headgear: "beanie", hasPack: false, jacket: "#e11d48", goggles: "#38bdf8" }),
    );
    expect(kit.style).toBe("snowboard");
    expect(kit.stance).toBe("goofy");
    expect(kit.headgear).toBe("beanie");
    expect(kit.hasPack).toBe(false);
    expect(kit.jacket).toBe("#e11d48");
    expect(kit.goggles).toBe("#38bdf8");
    expect(kit.pants).toBe(DEFAULT_SKIER_KIT.pants);
  });
});
