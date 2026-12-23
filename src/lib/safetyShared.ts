/** Reporting vocabulary. Dependency-free: the phone app imports it as `@shared/safetyShared`. */

export const REPORT_TARGETS = ["user", "day", "comment", "pin", "pulse", "line", "tour", "trip", "challenge", "poll"] as const;
export type ReportTargetType = (typeof REPORT_TARGETS)[number];

/** "Report this …" */
export const REPORT_TARGET_LABEL: Record<ReportTargetType, string> = {
  user: "account",
  day: "ski day",
  comment: "comment",
  pin: "map note",
  pulse: "snow report",
  line: "line",
  tour: "tour",
  trip: "trip",
  challenge: "challenge",
  poll: "trip plan",
};

export const REPORT_REASONS = ["harassment", "inappropriate", "spam", "fake_stats", "unsafe", "other"] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];

export const REPORT_REASON_LABEL: Record<ReportReason, string> = {
  harassment: "Harassment or hate",
  inappropriate: "Nudity, violence or other offensive content",
  spam: "Spam or impersonation",
  fake_stats: "Fake stats",
  unsafe: "Dangerous or false safety information",
  other: "Something else",
};

export const MAX_REPORT_DETAILS = 500;

export const isReportTarget = (v: unknown): v is ReportTargetType => (REPORT_TARGETS as readonly unknown[]).includes(v);
export const isReportReason = (v: unknown): v is ReportReason => (REPORT_REASONS as readonly unknown[]).includes(v);

/** What a moderator can do about a report; stored as its resolution. */
export const MODERATION_ACTIONS = ["dismiss", "remove", "unrank", "suspend"] as const;
export type ModerationAction = (typeof MODERATION_ACTIONS)[number];
export const isModerationAction = (v: unknown): v is ModerationAction => (MODERATION_ACTIONS as readonly unknown[]).includes(v);
