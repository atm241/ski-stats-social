/**
 * Resolves a user's profile-photo URL. Pure (no server imports) so client components, API shapers
 * and tests can share it. The `?v=<ms>` version makes the response immutable-cacheable.
 */
export function avatarUrlFor(user: { username?: string | null; avatarUpdatedAt?: Date | string | null; avatarUrl?: string | null }): string | null {
  if (user.avatarUrl) return user.avatarUrl;
  if (!user.username || !user.avatarUpdatedAt) return null;
  const v = user.avatarUpdatedAt instanceof Date ? user.avatarUpdatedAt.getTime() : Date.parse(user.avatarUpdatedAt);
  if (!Number.isFinite(v)) return null;
  return `/api/avatars/${encodeURIComponent(user.username)}?v=${v}`;
}
