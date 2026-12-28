/** Activity from other people and snow at your favorite mountains, and the kinds of it. Dependency-free: the phone app imports it as `@shared/activityShared`. */
export const ACTIVITY_KINDS = ["day", "comment", "kudos", "follow", "powder", "opening"] as const;
export type ActivityKind = (typeof ACTIVITY_KINDS)[number];

export const ACTIVITY_LABEL: Record<ActivityKind, string> = { day: "Friends' ski days", comment: "Comments", kudos: "Kudos", follow: "New followers", powder: "Powder alerts", opening: "Rope drops" };
export const ACTIVITY_HINT: Record<ActivityKind, string> = {
  day: "When someone you're friends with adds a day",
  comment: "When someone comments on your day",
  kudos: "When someone gives your day kudos",
  follow: "When someone follows you",
  powder: "When a favorite mountain is due 8″ or more in 3 days",
  opening: "When a favorite mountain opens runs with 3″ or more of new snow. Copper and Snowbird for now.",
};

export const isActivityKind = (v: unknown): v is ActivityKind => typeof v === "string" && (ACTIVITY_KINDS as readonly string[]).includes(v);

/** "now", "5m", "3h", "2d", then the date. */
export function shortAgo(t: number, now = Date.now()): string {
  const min = Math.floor((now - t) / 60_000);
  if (min < 1) return "now";
  if (min < 60) return `${min}m`;
  if (min < 24 * 60) return `${Math.floor(min / 60)}h`;
  if (min < 7 * 24 * 60) return `${Math.floor(min / (24 * 60))}d`;
  return new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

/** The unread count as a badge shows it. */
export const badgeText = (n: number) => (n > 9 ? "9+" : String(n));
