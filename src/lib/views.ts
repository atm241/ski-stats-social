import "server-only";
import type { User } from "@/generated/prisma/client";
import { dayComments } from "./comments";
import { dayDetail, WITH_TRACK } from "./dayRecord";
import { totals } from "./days";
import { prisma } from "./db";
import { loadMountain, mountainSlugForResort } from "./mountain/registry";
import { currentSeasonKey } from "./season";
import { followCounts, followingIds, isFollowing, skiedWithSummary } from "./social";
import { effectiveTier, entitlementsFor } from "./plans";
import { canSeeDay, dayFilter, trackFor, visibleDays } from "./privacy";
import { hiddenUserIds } from "./safety";
import { activeShareCodeForDay } from "./shareLinks";
import { mountainCompletions } from "./stats";
import { labelSegments } from "./trails";
import { userTrips } from "./trips";

/**
 * What the day, profile and feed screens show. The web pages and the JSON API (the mobile app) both
 * read from here, so the two clients can't drift apart; each only decides how to present it.
 */

/** Photos, kudos and how many comments `me` can read, for days `me` is already allowed to see. */
export async function daySocial(days: { id: string; userId: string }[], me: { id: string } | null) {
  const hidden = await hiddenUserIds(me?.id);
  const rows = await prisma.skiDay.findMany({
    where: { id: { in: days.map((d) => d.id) } },
    select: {
      id: true,
      userId: true,
      photos: { orderBy: { createdAt: "asc" }, select: { id: true, width: true, height: true } },
      dayLikes: { where: { userId: me?.id ?? "" }, select: { userId: true } },
      _count: { select: { dayLikes: true, comments: { where: { userId: { notIn: [...hidden] } } } } },
    },
  });
  return new Map(
    rows.map((r) => [
      r.id,
      { photos: r.photos, kudos: { count: r._count.dayLikes, liked: r.dayLikes.length > 0, canLike: !!me && me.id !== r.userId }, commentCount: r._count.comments },
    ]),
  );
}

/** A day with its track, trail labels, friends who skied it, comments and per-run likes. */
export async function loadDay(id: string, me: User | null) {
  const day = await prisma.skiDay.findUnique({
    where: { id },
    include: { user: true, gear: { select: { id: true, name: true, kind: true, brand: true, productUrl: true } } },
    omit: WITH_TRACK,
  });
  if (!day || !(await canSeeDay(day, me))) return null; // a day you can't see looks like one that doesn't exist
  const { track, segments, flagReasons } = dayDetail(day);
  const slug = await mountainSlugForResort(day.resortName);
  const labels = slug ? labelSegments(track, segments, await loadMountain(slug)) : segments.map(() => null);
  const isMine = me?.id === day.userId;
  const [companions, comments, runs, shareCode, social] = await Promise.all([
    skiedWithSummary(day, await visibleDays(me)),
    dayComments(day.id, me),
    prisma.run.findMany({ where: { dayId: day.id }, include: { likes: me ? { where: { userId: me.id }, select: { userId: true } } : false } }),
    isMine ? activeShareCodeForDay(me!.id, day.id) : Promise.resolve(null),
    daySocial([day], me),
  ]);
  const { photos, kudos } = social.get(day.id)!;
  return {
    day,
    photos,
    kudos,
    maxPhotos: entitlementsFor(effectiveTier(day.user)).maxPhotosPerDay,
    /** what `me` may see: the owner gets the whole track, others may not see its ends */
    track: trackFor(track, day.user, me),
    segments,
    flagReasons,
    slug,
    labels,
    isMine,
    shareCode,
    companions,
    canComment: !!me,
    comments: comments.map((c) => ({ ...c, canDelete: !!me && (me.id === c.userId || isMine) })),
    /** by segment index */
    runs: new Map(runs.map((r) => [r.index, { id: r.id, likes: r.likeCount, liked: !!r.likes?.length, canLike: !!me && !isMine, mountain: r.mountain, trail: r.trail }])),
  };
}

export type DayView = NonNullable<Awaited<ReturnType<typeof loadDay>>>;

/**
 * Someone's profile for one season: `season` if they skied it, else the current season if they have
 * days in it, else their latest. Flagged days are listed but not counted.
 */
export async function loadProfile(username: string, me: User | null, season?: string) {
  const user = await prisma.user.findUnique({ where: { username }, include: { days: { orderBy: [{ localDate: "desc" }, { startedAt: "desc" }] } } });
  if (!user || (user.id !== me?.id && (await hiddenUserIds(me?.id)).has(user.id))) return null;
  const seasons = [...new Set(user.days.map((d) => d.seasonKey))];
  const key = season && seasons.includes(season) ? season : seasons.includes(currentSeasonKey()) ? currentSeasonKey() : (seasons[0] ?? currentSeasonKey());
  const [canSee, visible] = await Promise.all([dayFilter(me), visibleDays(me)]);
  const inSeason = user.days.filter((d) => d.seasonKey === key);
  /** every unflagged day, private ones too: totals count them */
  const counted = inSeason.filter((d) => !d.flagged);
  const [counts, following, completions, trips] = await Promise.all([
    followCounts(user.id),
    me && me.id !== user.id ? isFollowing(me.id, user.id) : false,
    mountainCompletions(user.id, undefined, visible), // all seasons, visible days only
    userTrips(user.id, me),
  ]);
  return {
    user,
    isMe: me?.id === user.id,
    canFollow: !!me && me.id !== user.id,
    seasons,
    season: key,
    /** this season's days `me` may see, newest first */
    days: inSeason.filter(canSee),
    /** all seasons' days `me` may see, newest first */
    allDays: user.days.filter(canSee),
    counted,
    totals: totals(counted),
    lifetime: totals(user.days.filter((d) => !d.flagged)),
    followers: counts.followers,
    followingCount: counts.following,
    following,
    completions,
    trips,
  };
}

/** Latest days from you and the people you follow; everyone's when signed out or following nobody. */
export async function feedDays(me: User | null, take: number) {
  const [following, visible] = await Promise.all([me ? followingIds(me.id) : [], visibleDays(me)]);
  const days = await prisma.skiDay.findMany({
    where: { AND: [visible, following.length ? { userId: { in: [me!.id, ...following] } } : {}] },
    orderBy: [{ localDate: "desc" }, { startedAt: "desc" }],
    take,
    include: { user: true },
  });
  return { days, everyone: !following.length };
}
