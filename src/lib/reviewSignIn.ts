import "server-only";
import { createApiToken } from "./auth";
import { findOrCreateUser } from "./magicLink";
import { isModerator } from "./moderation";
import { hashToken, safeEqual } from "./tokens";

/**
 * Apple's reviewers have to get into the app but can't open the emailed link. When REVIEW_EMAIL and
 * REVIEW_CODE are both set, that one account signs in to the app with the code instead. Off otherwise.
 */
const MIN_CODE_LENGTH = 12;

function review() {
  const email = process.env.REVIEW_EMAIL?.trim().toLowerCase();
  const code = process.env.REVIEW_CODE?.trim();
  // never a way into an account that handles reports
  return email && code && code.length >= MIN_CODE_LENGTH && !isModerator({ email }) ? { email, code } : null;
}

export const isReviewEmail = (email: string) => review()?.email === email;

/** An API token for the review account, or null if the code is wrong or this is off. */
export async function reviewSignIn(email: string, code: string): Promise<string | null> {
  const r = review();
  if (!r || r.email !== email || !safeEqual(hashToken(code.trim()), hashToken(r.code))) return null;
  const { user } = await findOrCreateUser(r.email);
  return user.suspendedAt ? null : createApiToken(user.id, "App review");
}
