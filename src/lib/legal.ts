/**
 * The facts the legal pages need that only the owner can supply. While any is null the pages show a
 * marked gap in its place and a "draft" notice at the top. Change `updated` whenever the wording changes.
 */
export const LEGAL: Record<"operator" | "contactEmail" | "jurisdiction" | "refunds" | "updated", string | null> = {
  /** The person or company that runs Gapr. */
  operator: "Pierson John Gruild, an individual based in Utah, USA",
  /** Public address for support, privacy requests and complaints. Shown on the site. */
  contactEmail: "gruidlp@gmail.com",
  /** State and country whose law applies. */
  jurisdiction: "the State of Utah, USA",
  /** Follows the sentence about how passes are paid for. */
  refunds: "If you change your mind, email us within 14 days of paying and we'll refund you in full. After that, we only refund where the law requires it.",
  /** When the policies last changed. */
  updated: "December 23, 2026",
};

export const isDraft = Object.values(LEGAL).some((v) => !v);

/** Youngest age allowed to have an account. */
export const MINIMUM_AGE = 13;
