import "server-only";
import type { Prisma, User } from "@/generated/prisma/client";
import type { StoredTrack } from "./analysis/process";
import type { Segment } from "./analysis/types";
import { type Day, dayDetail, WITH_TRACK } from "./dayRecord";
import { prisma } from "./db";
import { type Together, togetherness } from "./together";

/** Ids of the people `userId` follows. */
export async function followingIds(userId: string): Promise<string[]> {
  return (await prisma.follow.findMany({ where: { followerId: userId }, select: { followingId: true } })).map((f) => f.followingId);
}

export async function isFollowing(followerId: string, followingId: string) {
  return !!(await prisma.follow.findUnique({ where: { followerId_followingId: { followerId, followingId } } }));
}

export async function followCounts(userId: string) {
  const [followers, following] = await Promise.all([prisma.follow.count({ where: { followingId: userId } }), prisma.follow.count({ where: { followerId: userId } })]);
  return { followers, following };
}

/** Ids of people who follow `userId` and whom `userId` follows back. */
export async function friendIds(userId: string): Promise<string[]> {
  const [out, inc] = await Promise.all([
    prisma.follow.findMany({ where: { followerId: userId }, select: { followingId: true } }),
    prisma.follow.findMany({ where: { followingId: userId }, select: { followerId: true } }),
  ]);
  const back = new Set(inc.map((f) => f.followerId));
  return out.map((f) => f.followingId).filter((id) => back.has(id));
}

export type CompanionSummary = { user: User; day: Day } & Together;
export type Companion = CompanionSummary & { track: StoredTrack; segments: Segment[] };

/** Upserts symmetric DayCompanion rows between two days if they rode lifts or runs together. */
async function matchDayPair(
  a: { id: string; userId: string; track: StoredTrack; segments: Segment[] },
  b: { id: string; userId: string; track: StoredTrack; segments: Segment[] },
) {
  const ab = togetherness({ track: a.track, segments: a.segments }, b.track);
  const ba = togetherness({ track: b.track, segments: b.segments }, a.track);
  if (ab.lifts + ab.runs === 0 && ba.lifts + ba.runs === 0) return;
  await prisma.$transaction([
    ...(ab.lifts + ab.runs > 0
      ? [
          prisma.dayCompanion.upsert({
            where: { dayId_companionDayId: { dayId: a.id, companionDayId: b.id } },
            create: { dayId: a.id, companionDayId: b.id, companionUserId: b.userId, lifts: ab.lifts, runs: ab.runs, sharedS: ab.sharedS },
            update: { lifts: ab.lifts, runs: ab.runs, sharedS: ab.sharedS },
          }),
        ]
      : []),
    ...(ba.lifts + ba.runs > 0
      ? [
          prisma.dayCompanion.upsert({
            where: { dayId_companionDayId: { dayId: b.id, companionDayId: a.id } },
            create: { dayId: b.id, companionDayId: a.id, companionUserId: a.userId, lifts: ba.lifts, runs: ba.runs, sharedS: ba.sharedS },
            update: { lifts: ba.lifts, runs: ba.runs, sharedS: ba.sharedS },
          }),
        ]
      : []),
  ]);
}

/** Precomputes DayCompanion edges for a newly saved day against existing mutual friends' days at the same resort and date. */
export async function syncDayCompanions(day: Pick<Day, "id" | "userId" | "resortName" | "localDate">, mine: { track: StoredTrack; segments: Segment[] }) {
  if (!day.resortName) return;
  const friends = await friendIds(day.userId);
  if (!friends.length) return;
  const others = await prisma.skiDay.findMany({
    where: { localDate: day.localDate, resortName: day.resortName, userId: { in: friends }, id: { not: day.id } },
    omit: WITH_TRACK,
  });
  for (const o of others) {
    const { track, segments } = dayDetail(o);
    await matchDayPair({ id: day.id, userId: day.userId, ...mine }, { id: o.id, userId: o.userId, track, segments });
  }
}

/** Precomputes DayCompanion edges across all shared (resort, date) days when two skiers become mutual friends. */
export async function syncFriendshipCompanions(userA: string, userB: string) {
  if (userA === userB) return;
  const [daysA, daysB] = await Promise.all([
    prisma.skiDay.findMany({ where: { userId: userA, resortName: { not: null } }, select: { id: true, localDate: true, resortName: true } }),
    prisma.skiDay.findMany({ where: { userId: userB, resortName: { not: null } }, select: { id: true, localDate: true, resortName: true } }),
  ]);
  const byKey = new Map<string, string[]>();
  for (const d of daysB) {
    const k = `${d.localDate}|${d.resortName}`;
    byKey.set(k, [...(byKey.get(k) ?? []), d.id]);
  }
  const pairs: [string, string][] = [];
  for (const d of daysA) {
    const matches = byKey.get(`${d.localDate}|${d.resortName}`);
    if (matches) for (const bId of matches) pairs.push([d.id, bId]);
  }
  if (!pairs.length) return;
  const needed = [...new Set(pairs.flat())];
  const full = new Map((await prisma.skiDay.findMany({ where: { id: { in: needed } }, omit: WITH_TRACK })).map((d) => [d.id, d]));
  for (const [aId, bId] of pairs) {
    const a = full.get(aId);
    const b = full.get(bId);
    if (!a || !b) continue;
    const da = dayDetail(a);
    const db = dayDetail(b);
    await matchDayPair({ id: a.id, userId: a.userId, ...da }, { id: b.id, userId: b.userId, ...db });
  }
}

/**
 * Friends who skied with the day's owner (summary only, no companion tracks loaded).
 * Always filtered by current mutual friends AND `visible` (so unfollowing or marking a day private hides it immediately).
 */
export async function skiedWithSummary(day: Pick<Day, "id" | "userId" | "resortName">, visible: Prisma.SkiDayWhereInput): Promise<CompanionSummary[]> {
  if (!day.resortName) return [];
  const friends = await friendIds(day.userId);
  if (!friends.length) return [];
  const rows = await prisma.dayCompanion.findMany({
    where: { dayId: day.id, companionUserId: { in: friends }, companionDay: visible },
    include: { companionDay: { include: { user: true } } },
    orderBy: { sharedS: "desc" },
  });
  return rows.map(({ companionDay: { user, ...cDay }, lifts, runs, sharedS }) => ({ user, day: cDay, lifts, runs, sharedS }));
}

/**
 * Friends who skied with the day's owner, including their GPS tracks for 3D replays.
 * Reads precomputed DayCompanion edges and loads tracks only for matched visible friends.
 */
export async function skiedWith(day: Pick<Day, "id" | "userId" | "resortName">, _mine: { track: StoredTrack; segments: Segment[] }, visible: Prisma.SkiDayWhereInput): Promise<Companion[]> {
  if (!day.resortName) return [];
  const friends = await friendIds(day.userId);
  if (!friends.length) return [];
  const rows = await prisma.dayCompanion.findMany({
    where: { dayId: day.id, companionUserId: { in: friends }, companionDay: visible },
    include: { companionDay: { include: { user: true }, omit: WITH_TRACK } },
    orderBy: { sharedS: "desc" },
  });
  return rows.map(({ companionDay: { track: t, segments: s, user, ...cDay }, lifts, runs, sharedS }) => {
    const { track, segments } = dayDetail({ track: t, segments: s, flagReasons: null });
    return { user, day: cDay, track, segments, lifts, runs, sharedS };
  });
}
