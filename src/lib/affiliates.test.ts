import { describe, expect, it } from "vitest";
import { applyAffiliatePrefix, gearLinksFor, gearSearchQuery, primaryGearLink, sanitizeProductUrl } from "./affiliates";

describe("affiliates", () => {
  it("accepts only https product URLs", () => {
    expect(sanitizeProductUrl("https://www.evo.com/skis/nordica-enforcer-100")).toBe("https://www.evo.com/skis/nordica-enforcer-100");
    expect(sanitizeProductUrl("http://example.com/ski")).toBeNull();
    expect(sanitizeProductUrl("javascript:alert(1)")).toBeNull();
    expect(sanitizeProductUrl("not a url")).toBeNull();
    expect(sanitizeProductUrl("")).toBeNull();
  });

  it("deduplicates brand prefix in search queries", () => {
    expect(gearSearchQuery({ brand: "Nordica", name: "Enforcer 100" })).toBe("Nordica Enforcer 100");
    expect(gearSearchQuery({ brand: "Nordica", name: "Nordica Enforcer 100" })).toBe("Nordica Enforcer 100");
    expect(gearSearchQuery({ brand: null, name: "Enforcer 100" })).toBe("Enforcer 100");
  });

  it("applies optional affiliate redirect prefixes with {url} or append mode", () => {
    const target = "https://www.evo.com/shop?text=Nordica%20Enforcer";
    expect(applyAffiliatePrefix(target, "")).toBe(target);
    expect(applyAffiliatePrefix(target, "https://aff.test/click?url={url}&tag=1")).toBe(
      `https://aff.test/click?url=${encodeURIComponent(target)}&tag=1`,
    );
    expect(applyAffiliatePrefix(target, "https://aff.test/go?to=")).toBe(`https://aff.test/go?to=${encodeURIComponent(target)}`);
  });

  it("puts custom productUrl first and returns all three retailers", () => {
    const links = gearLinksFor({ brand: "Nordica", name: "Enforcer 100", productUrl: "https://example.com/enforcer" }, {});
    expect(links.map((l) => l.id)).toEqual(["custom", "backcountry", "evo", "rei"]);
    expect(primaryGearLink({ name: "Enforcer 100" }, {}).id).toBe("backcountry");
  });
});
