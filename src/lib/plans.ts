/** Pure plan tiers, entitlements, and shared pricing metadata (client + server safe). */

export type PlanTier = "free" | "winter" | "founder";
export type PaidPassKind = "founder" | "winter";
export type InterestKind = "founder" | "winter" | "poster" | "plaque";

export const FOUNDER_CAP = 500;
export const FOUNDER_PRICE_USD = 35;
export const WINTER_PRICE_USD = 15;
export const FREE_PHOTOS_PER_DAY = 3;
export const PRO_PHOTOS_PER_DAY = 12;

export const isPaidPassKind = (v: unknown): v is PaidPassKind => v === "founder" || v === "winter";
export const isInterestKind = (v: unknown): v is InterestKind =>
  v === "founder" || v === "winter" || v === "poster" || v === "plaque";

export interface PlanEntitlements {
  tier: PlanTier;
  isSupporter: boolean;
  maxPhotosPerDay: number;
  watermarkFreeExports: boolean;
  highResExports: boolean;
  badgeLabel: string;
}

/** Resolves a user's active tier, automatically treating expired Winter Passes as Free. */
export function effectiveTier(
  user: { planTier?: string | null; planExpiresAt?: Date | string | null } | null | undefined,
  now = new Date(),
): PlanTier {
  if (!user) return "free";
  if (user.planTier === "founder") return "founder";
  if (user.planTier === "winter") {
    if (!user.planExpiresAt) return "winter";
    const expires = user.planExpiresAt instanceof Date ? user.planExpiresAt : new Date(user.planExpiresAt);
    if (!Number.isNaN(expires.getTime()) && expires.getTime() > now.getTime()) return "winter";
  }
  return "free";
}

export function entitlementsFor(tier: PlanTier): PlanEntitlements {
  if (tier === "founder") {
    return {
      tier: "founder",
      isSupporter: true,
      maxPhotosPerDay: PRO_PHOTOS_PER_DAY,
      watermarkFreeExports: true,
      highResExports: true,
      badgeLabel: "Founder",
    };
  }
  if (tier === "winter") {
    return {
      tier: "winter",
      isSupporter: true,
      maxPhotosPerDay: PRO_PHOTOS_PER_DAY,
      watermarkFreeExports: true,
      highResExports: true,
      badgeLabel: "Winter Pass",
    };
  }
  return {
    tier: "free",
    isSupporter: false,
    maxPhotosPerDay: FREE_PHOTOS_PER_DAY,
    watermarkFreeExports: false,
    highResExports: false,
    badgeLabel: "Gapr Free",
  };
}

/**
 * Returns Sept 1 UTC marking the end of the upcoming ski season.
 * Purchases from July onward cover through Sept 1 of the *following* year so early buyers get the full winter.
 */
export function nextSeasonExpiry(now = new Date()): Date {
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth(); // 0 = Jan, 6 = Jul, 8 = Sep
  const expiryYear = month >= 6 ? year + 1 : year;
  return new Date(Date.UTC(expiryYear, 8, 1, 0, 0, 0, 0));
}

export const PASS_FEATURES = {
  free: [
    "Unlimited GPS, Watch & GPX/FIT/Slopes tracking",
    "All 54 3D Niehues dioramas & 3D replays",
    "X-Ray Slope Angle, Aspect & avalanche forecasts",
    "Social feed, Crew Radar & run leaderboards",
    `Up to ${FREE_PHOTOS_PER_DAY} photos per ski day`,
    "Free Topo Poster previews & 3D .STL downloads",
    "1-click full GPX + JSON data export vault",
  ],
  winter: [
    "Everything in Gapr Free — never auto-renews",
    `Up to ${PRO_PHOTOS_PER_DAY} photos per ski day`,
    "Watermark-free 4K poster & replay exports",
    "Offline multi-resort 3D packs (rolling out)",
    "Custom Powcast storm push alerts (rolling out)",
    "Priority printing queue for keepsakes",
  ],
  founder: [
    "Lifetime Winter Pass perks (zero renewals ever)",
    `Sequential Founder badge (capped at ${FOUNDER_CAP})`,
    `Up to ${PRO_PHOTOS_PER_DAY} photos per ski day`,
    "Watermark-free 4K poster & replay exports",
    "Early access to new 3D mountains & camera kits",
    "Directly funds Gapr's ad-free free tier",
  ],
} as const;

export const FREE_PLEDGE = [
  {
    title: "Safety & avalanche data",
    body: "Official avalanche ratings, slope angle shading, and aspect overlays stay free for every skier — never behind a paywall.",
  },
  {
    title: "Core recording & sync",
    body: "Tracking on iPhone, Apple Watch, and importing from Slopes, Garmin, Ski Tracks, or Strava zips stays unlimited.",
  },
  {
    title: "Your tracks belong to you",
    body: "Zero ads, zero tracking pixels, and a permanent 1-click GPX + JSON export vault with zero lock-in.",
  },
] as const;
