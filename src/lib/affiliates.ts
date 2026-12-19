/** Pure, transparent Digital Quiver retailer & optional affiliate link builder (client + server safe). */

export type RetailerId = "backcountry" | "evo" | "rei";

export interface GearLink {
  id: string;
  label: string;
  href: string;
  isCustom?: boolean;
}

export interface GearLinkInput {
  name: string;
  brand?: string | null;
  kind?: string | null;
  productUrl?: string | null;
}

const RETAILERS: { id: RetailerId; label: string; searchBase: string }[] = [
  { id: "backcountry", label: "Backcountry", searchBase: "https://www.backcountry.com/Store/catalog/search.jsp?q=" },
  { id: "evo", label: "evo", searchBase: "https://www.evo.com/shop?text=" },
  { id: "rei", label: "REI", searchBase: "https://www.rei.com/search?q=" },
];

/** Accepts only valid https:// product URLs (prevents javascript: or malformed links). */
export function sanitizeProductUrl(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 300) return null;
  try {
    const u = new URL(trimmed);
    if (u.protocol !== "https:") return null;
    return u.toString();
  } catch {
    return null;
  }
}

/** Builds a clean search query combining brand (when not already inside name) and model name. */
export function gearSearchQuery(item: { brand?: string | null; name: string; kind?: string | null }): string {
  const name = item.name.trim();
  const brand = item.brand?.trim();
  if (!brand) return name;
  if (name.toLowerCase().startsWith(brand.toLowerCase())) return name;
  return `${brand} ${name}`;
}

/** Wraps a target retailer URL with an optional AvantLink/Impact redirect prefix template. */
export function applyAffiliatePrefix(targetUrl: string, prefixTemplate?: string | null): string {
  const prefix = prefixTemplate?.trim();
  if (!prefix) return targetUrl;
  const encoded = encodeURIComponent(targetUrl);
  if (prefix.includes("{url}")) return prefix.replaceAll("{url}", encoded);
  return `${prefix}${encoded}`;
}

function defaultEnvPrefixes(): Partial<Record<RetailerId, string>> {
  return {
    backcountry: process.env.NEXT_PUBLIC_AFFILIATE_BACKCOUNTRY_PREFIX,
    evo: process.env.NEXT_PUBLIC_AFFILIATE_EVO_PREFIX,
    rei: process.env.NEXT_PUBLIC_AFFILIATE_REI_PREFIX,
  };
}

/** Returns optional custom product URL first, followed by Backcountry, evo, and REI search links. */
export function gearLinksFor(item: GearLinkInput, env: Partial<Record<RetailerId, string>> = defaultEnvPrefixes()): GearLink[] {
  const links: GearLink[] = [];
  const custom = sanitizeProductUrl(item.productUrl);
  if (custom) {
    links.push({ id: "custom", label: "Product page", href: custom, isCustom: true });
  }
  const q = encodeURIComponent(gearSearchQuery(item));
  for (const r of RETAILERS) {
    const raw = `${r.searchBase}${q}`;
    links.push({
      id: r.id,
      label: r.label,
      href: applyAffiliatePrefix(raw, env[r.id]),
    });
  }
  return links;
}

/** Primary external link for compact chips and profile cards. */
export function primaryGearLink(item: GearLinkInput, env?: Partial<Record<RetailerId, string>>): GearLink {
  return gearLinksFor(item, env)[0];
}
