/**
 * The facts the legal pages need that only the owner can supply. While any is null the pages show a
 * marked gap in its place and a "draft" notice at the top. Fill them in here, then set EFFECTIVE_DATE.
 */
export const LEGAL: Record<"operator" | "contactEmail" | "jurisdiction" | "refunds" | "effectiveDate", string | null> = {
  /** Legal name of the person or company that runs Gapr. */
  operator: null,
  /** Public address for support, privacy requests and complaints. Shown on the site. */
  contactEmail: null,
  /** State and country whose law applies, e.g. "the State of …, USA". */
  jurisdiction: null,
  /** One sentence, e.g. "Ask within 14 days of paying and we'll refund you in full." */
  refunds: null,
  /** e.g. "January 5, 2027" */
  effectiveDate: null,
};

export const isDraft = Object.values(LEGAL).some((v) => !v);

/** Youngest age allowed to have an account. */
export const MINIMUM_AGE = 13;
