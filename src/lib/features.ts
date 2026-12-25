/**
 * Finished parts of the site that are hidden for now. Their code and saved data stay.
 * Set one to true to bring it back; the `claude/all-features-on` branch has them all on.
 */
export const FEATURES: Record<"passes" | "keepsakes" | "fieldNotes" | "liftQueues", boolean> = {
  /** Winter and Founder passes: the Pricing page, its links, and checkout. */
  passes: false,
  /** Posters and 3D-printed plaques of a ski day. */
  keepsakes: false,
  /** Snow reports and lines that people post on a mountain. Needs a crowd. */
  fieldNotes: false,
  /** Lift wait times worked out from everyone's days. Needs a crowd. */
  liftQueues: false,
};
