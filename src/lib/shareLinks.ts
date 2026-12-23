import "server-only";
import { dayDetail, WITH_TRACK } from "./dayRecord";
import { prisma } from "./db";
import { mountainSlugForResort } from "./mountain/registry";
import { trackFor } from "./privacy";
import { parseSkierKit } from "./skierKit";
import { skiedWith } from "./social";
import { newShareCode } from "./tokens";
import { loadTrip } from "./trips";

/**
 * Revocable unguessable share links (/s/<code>) for interactive 3D day replays and Trip Chapters.
 * Lets a skier share a friends-only day or trip via text/IG without making it public on feeds or boards.
 * Shared views ALWAYS apply track-end privacy trimming and only include companions whose own day is public.
 */

export async function activeShareCodeForDay(ownerId: string, dayId: string): Promise<string | null> {
  const row = await prisma.shareLink.findFirst({
    where: { ownerId, dayId, revokedAt: null },
    orderBy: { createdAt: "desc" },
    select: { code: true },
  });
  return row?.code ?? null;
}

/** Mints a share link for the owner's day (or returns the existing active one). Returns null if not owned. */
export async function getOrCreateDayShareLink(ownerId: string, dayId: string): Promise<{ code: string } | null> {
  const day = await prisma.skiDay.findUnique({ where: { id: dayId }, select: { id: true, userId: true } });
  if (!day || day.userId !== ownerId) return null;
  const existing = await activeShareCodeForDay(ownerId, dayId);
  if (existing) return { code: existing };
  const created = await prisma.shareLink.create({ data: { code: newShareCode(), ownerId, dayId }, select: { code: true } });
  return { code: created.code };
}

/** Revokes every active share link for the owner's day. Returns false if the day isn't theirs. */
export async function revokeDayShareLinks(ownerId: string, dayId: string): Promise<boolean> {
  const day = await prisma.skiDay.findUnique({ where: { id: dayId }, select: { userId: true } });
  if (!day || day.userId !== ownerId) return false;
  await prisma.shareLink.updateMany({ where: { ownerId, dayId, revokedAt: null }, data: { revokedAt: new Date() } });
  return true;
}

export async function activeShareCodeForTrip(ownerId: string, tripId: string): Promise<string | null> {
  const row = await prisma.shareLink.findFirst({
    where: { ownerId, tripId, revokedAt: null },
    orderBy: { createdAt: "desc" },
    select: { code: true },
  });
  return row?.code ?? null;
}

/** Mints a share link for the owner's trip (or returns the existing active one). Returns null if not owned. */
export async function getOrCreateTripShareLink(ownerId: string, tripId: string): Promise<{ code: string } | null> {
  const trip = await prisma.trip.findUnique({ where: { id: tripId }, select: { id: true, userId: true } });
  if (!trip || trip.userId !== ownerId) return null;
  const existing = await activeShareCodeForTrip(ownerId, tripId);
  if (existing) return { code: existing };
  const created = await prisma.shareLink.create({ data: { code: newShareCode(), ownerId, tripId }, select: { code: true } });
  return { code: created.code };
}

/** Revokes every active share link for the owner's trip. Returns false if the trip isn't theirs. */
export async function revokeTripShareLinks(ownerId: string, tripId: string): Promise<boolean> {
  const trip = await prisma.trip.findUnique({ where: { id: tripId }, select: { userId: true } });
  if (!trip || trip.userId !== ownerId) return false;
  await prisma.shareLink.updateMany({ where: { ownerId, tripId, revokedAt: null }, data: { revokedAt: new Date() } });
  return true;
}

/** Resolves an active /s/<code> share link to a Day Replay or Trip Chapter, or null if invalid/revoked. */
export async function resolveShareLink(code: string) {
  if (!/^[A-Za-z0-9_-]{8,32}$/.test(code)) return null;
  const link = await prisma.shareLink.findUnique({
    where: { code },
    include: { owner: { select: { suspendedAt: true } }, day: { include: { user: true }, omit: WITH_TRACK } },
  });
  if (!link || link.revokedAt || link.owner.suspendedAt) return null;

  if (link.day) {
    const day = link.day;
    const slug = await mountainSlugForResort(day.resortName);
    const { track: fullTrack, segments } = dayDetail(day);
    // Treat share-link viewers as non-owners so start/end home locations remain trimmed.
    const track = trackFor(fullTrack, day.user, null);
    // Only include companions whose own day is public (never expose a friend's friends-only day via a public link).
    const companions = slug ? await skiedWith(day, { track: fullTrack, segments }, { visibility: "public" }) : [];
    return {
      kind: "day" as const,
      code: link.code,
      day,
      slug,
      track,
      segments,
      companions: companions.map((c) => ({
        track: trackFor(c.track, c.user, null),
        segments: c.segments,
        rider: { avatar: c.user.avatar, displayName: c.user.displayName, kit: parseSkierKit(c.user.kit) },
        runs: c.runs,
        lifts: c.lifts,
      })),
    };
  }

  if (link.tripId) {
    const tripView = await loadTrip(link.tripId, null, { shared: true });
    if (!tripView) return null;
    return { kind: "trip" as const, code: link.code, tripView };
  }

  return null;
}
