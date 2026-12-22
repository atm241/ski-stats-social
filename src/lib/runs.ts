import "server-only";
import type { Prisma, User } from "@/generated/prisma/client";
import type { StoredTrack } from "./analysis/process";
import type { Segment } from "./analysis/types";
import { prisma } from "./db";
import { canSeeDay } from "./privacy";
import { type Day, dayDetail, WITH_TRACK } from "./dayRecord";
import { loadMountain, mountainSlugForResort } from "./mountain/registry";
import type { MountainData } from "./mountain/types";
import { dayTypeFor, type LiftRow, liftRows, type RunRow, runRows } from "./runRows";
import { hiddenUserIds } from "./safety";
import { friendIds } from "./social";
import { labelSegments } from "./trails";

/**
 * Per-run records for trail leaderboards: Local Legends (most laps per skier), most-liked runs,
 * and private friend-only best runs (for crew comparison & ghost racing). Public top-speed boards
 * are intentionally omitted so crowded groomers never incentivize reckless speed.
 */

/** Re-analysis can shift where a run starts by a few seconds, never by as long as a lap. */
const SAME_RUN_MS = 2 * 60_000;

export interface PreparedRunIndex {
  slug: string;
  rows: RunRow[];
  lifts: LiftRow[];
  dayType: string;
}

/** Loads the mountain map and computes named run/lift rows outside any DB transaction. */
export async function prepareRunIndex(resortName: string | null, localDate: string, track: StoredTrack, segments: Segment[]): Promise<PreparedRunIndex | null> {
  const slug = await mountainSlugForResort(resortName);
  if (!slug) return null;
  const data = await loadMountain(slug);
  const labels = labelSegments(track, segments, data);
  return { slug, rows: runRows(track, segments, data, labels), lifts: liftRows(segments, labels), dayType: dayTypeFor(localDate) };
}

/** Writes precomputed run, run-trail, and lift-ride rows inside a transaction. Likes on existing runs survive. */
export async function writeRunIndex(tx: Prisma.TransactionClient, day: Pick<Day, "id" | "userId" | "flagged">, prepared: PreparedRunIndex) {
  const { slug, rows, lifts, dayType } = prepared;
  await tx.run.deleteMany({ where: { dayId: day.id, index: { notIn: rows.map((r) => r.index) } } });
  for (const r of rows) {
    const data = {
      userId: day.userId,
      mountain: slug,
      trail: r.trail,
      trails: JSON.stringify(r.trails),
      difficulty: r.difficulty,
      startedAt: r.startedAt,
      durationS: r.durationS,
      verticalM: r.verticalM,
      maxSpeedMps: r.maxSpeedMps,
      flagged: day.flagged,
    };
    const run = await tx.run.upsert({ where: { dayId_index: { dayId: day.id, index: r.index } }, create: { dayId: day.id, index: r.index, ...data }, update: data });
    await tx.runTrail.deleteMany({ where: { runId: run.id } });
    await tx.runTrail.createMany({ data: r.onTrails.map((o) => ({ runId: run.id, mountain: slug, trail: o.trail, maxSpeedMps: o.maxSpeedMps, share: o.share, userId: day.userId, flagged: day.flagged })) });
  }
  await tx.liftRide.deleteMany({ where: { dayId: day.id } });
  await tx.liftRide.createMany({
    data: lifts.map((l) => ({ dayId: day.id, userId: day.userId, index: l.index, mountain: slug, lift: l.lift, startedAt: l.startedAt, flagged: day.flagged, waitS: l.waitS, dayType })),
  });
  return rows.length;
}

/**
 * Replaces a day's runs and lift rides after its track changed (merged, or replaced by a fuller upload).
 * Runs are renumbered, so likes follow each run by start time instead of index.
 * @param previousRuns runs with their likes, read before the change; may come from a day being merged in
 */
export async function rewriteRunIndex(
  tx: Prisma.TransactionClient,
  day: Pick<Day, "id" | "userId" | "flagged">,
  prepared: PreparedRunIndex | null,
  previousRuns: { startedAt: Date; likes: { userId: string; createdAt: Date }[] }[],
) {
  await tx.run.deleteMany({ where: { dayId: day.id } });
  await tx.liftRide.deleteMany({ where: { dayId: day.id } });
  if (!prepared) return;
  await writeRunIndex(tx, day, prepared);

  const liked = previousRuns.filter((r) => r.likes.length);
  if (!liked.length) return;
  const runs = await tx.run.findMany({ where: { dayId: day.id }, select: { id: true, startedAt: true } });
  if (!runs.length) return;
  const gap = (r: { startedAt: Date }, to: Date) => Math.abs(r.startedAt.getTime() - to.getTime());
  for (const old of liked) {
    const run = runs.reduce((best, r) => (gap(r, old.startedAt) < gap(best, old.startedAt) ? r : best));
    if (gap(run, old.startedAt) > SAME_RUN_MS) continue;
    await tx.runLike.createMany({ data: old.likes.map((l) => ({ ...l, runId: run.id })), skipDuplicates: true });
    await tx.run.update({ where: { id: run.id }, data: { likeCount: await tx.runLike.count({ where: { runId: run.id } }) } });
  }
}

/** Reads what `rewriteRunIndex` needs to carry likes over. */
export const runsWithLikes = (tx: Prisma.TransactionClient, dayIds: string[]) =>
  tx.run.findMany({ where: { dayId: { in: dayIds } }, select: { startedAt: true, likes: { select: { userId: true, createdAt: true } } } });

/**
 * (Re)builds a saved day's runs and lift rides. Safe to run twice: existing likes on a run survive a
 * rebuild. Rebuild after a mountain's trail map changes (`npm run runs:reindex`).
 */
export async function indexRuns(day: Day, track: StoredTrack, segments: Segment[]) {
  const prepared = await prepareRunIndex(day.resortName, day.localDate, track, segments);
  if (!prepared) return 0;
  return prisma.$transaction((tx) => writeRunIndex(tx, day, prepared));
}

/** Re-labels saved days (all of them, or those at one mountain) after trail maps are rebuilt. */
export async function reindexDays(mountain?: string) {
  const m = mountain ? await loadMountain(mountain) : null;
  const resorts = m ? (m.resorts ?? [m.name]) : undefined;
  const ids = await prisma.skiDay.findMany({ where: resorts ? { resortName: { in: resorts } } : { resortName: { not: null } }, select: { id: true } });
  let runs = 0;
  for (const { id } of ids) {
    const day = await prisma.skiDay.findUniqueOrThrow({ where: { id }, omit: WITH_TRACK });
    const { track, segments } = dayDetail(day);
    runs += await indexRuns(day, track, segments);
  }
  return { days: ids.length, runs };
}

/** Like or unlike a run; returns the new state and count. Race-free and never allows liking your own run. */
export async function setRunLike(userId: string, runId: string, like: boolean) {
  const run = await prisma.run.findUnique({ where: { id: runId }, select: { userId: true, day: { select: { userId: true, visibility: true } } } });
  if (!run || run.userId === userId || !(await canSeeDay(run.day, { id: userId }))) return null;
  const likeCount = await prisma.$transaction(async (tx) => {
    if (like) {
      const inserted = await tx.runLike.createMany({ data: [{ userId, runId }], skipDuplicates: true });
      if (inserted.count === 1) return (await tx.run.update({ where: { id: runId }, data: { likeCount: { increment: 1 } }, select: { likeCount: true } })).likeCount;
    } else {
      const removed = await tx.runLike.deleteMany({ where: { userId, runId } });
      if (removed.count === 1) return (await tx.run.update({ where: { id: runId }, data: { likeCount: { decrement: 1 } }, select: { likeCount: true } })).likeCount;
    }
    return (await tx.run.findUniqueOrThrow({ where: { id: runId }, select: { likeCount: true } })).likeCount;
  });
  return { liked: like, likeCount };
}

const BOARD_SIZE = 25;

/**
 * Leaderboards for one trail:
 * - `legends`: public skiers with the most laps down this trail (public, unflagged days only)
 * - `liked`: most-liked individual public runs down this trail
 * - `friends`: signed-in skier + mutual friends' best runs down this trail (visible, unflagged days; private to your crew)
 */
export async function trailBoards(mountain: string, trail: string, me: Pick<User, "id"> | null = null) {
  const [friendUserIds, hidden] = await Promise.all([me ? friendIds(me.id) : [], hiddenUserIds(me?.id).then((ids) => [...ids])]);

  const [legendRows, liked, totalRuns, friendRows, mountainData] = await Promise.all([
    prisma.$queryRaw<{ userId: string; laps: number; dayId: string; localDate: string }[]>`
      SELECT rt."userId",
             COUNT(*)::int AS "laps",
             (ARRAY_AGG(r."dayId" ORDER BY d."localDate" DESC, r."startedAt" DESC))[1] AS "dayId",
             MAX(d."localDate") AS "localDate"
      FROM "RunTrail" rt
      JOIN "Run" r ON r."id" = rt."runId"
      JOIN "SkiDay" d ON d."id" = r."dayId"
      WHERE rt."mountain" = ${mountain}
        AND rt."trail" = ${trail}
        AND rt."flagged" = false
        AND d."flagged" = false
        AND d."visibility" = 'public'
        AND d."userId" <> ALL(${hidden}::text[])
      GROUP BY rt."userId"
      ORDER BY "laps" DESC, MAX(r."startedAt") DESC
      LIMIT ${BOARD_SIZE}
    `,
    prisma.run.findMany({
      where: { mountain, flagged: false, onTrails: { some: { trail, flagged: false } }, likeCount: { gt: 0 }, userId: { notIn: hidden }, day: { visibility: "public", flagged: false } },
      include: { user: true, day: { select: { localDate: true } } },
      orderBy: [{ likeCount: "desc" }, { startedAt: "asc" }],
      take: BOARD_SIZE,
    }),
    prisma.runTrail.count({ where: { mountain, trail, flagged: false, run: { day: { visibility: "public", flagged: false } } } }),
    me
      ? prisma.$queryRaw<{ runId: string; dayId: string; segmentIndex: number; userId: string; localDate: string; maxSpeedMps: number; durationS: number; verticalM: number }[]>`
          SELECT * FROM (
            SELECT DISTINCT ON (rt."userId")
                   r."id" AS "runId",
                   r."dayId",
                   r."index" AS "segmentIndex",
                   rt."userId",
                   d."localDate",
                   rt."maxSpeedMps",
                   r."durationS",
                   r."verticalM"
            FROM "RunTrail" rt
            JOIN "Run" r ON r."id" = rt."runId"
            JOIN "SkiDay" d ON d."id" = r."dayId"
            WHERE rt."mountain" = ${mountain}
              AND rt."trail" = ${trail}
              AND rt."flagged" = false
              AND d."flagged" = false
              AND rt."maxSpeedMps" > 0
              AND (d."userId" = ${me.id} OR (d."userId" = ANY(${friendUserIds}::text[]) AND d."visibility" IN ('public', 'friends')))
            ORDER BY rt."userId", rt."maxSpeedMps" DESC, r."startedAt" DESC
          ) sub
          ORDER BY sub."maxSpeedMps" DESC
          LIMIT ${BOARD_SIZE}
        `
      : Promise.resolve([]),
    loadMountain(mountain),
  ]);

  const userIds = [...new Set([...legendRows.map((r) => r.userId), ...friendRows.map((r) => r.userId)])];
  const users = userIds.length ? new Map((await prisma.user.findMany({ where: { id: { in: userIds } } })).map((u) => [u.id, u])) : new Map<string, User>();

  const legends = legendRows.flatMap((r) => {
    const user = users.get(r.userId);
    return user ? [{ dayId: r.dayId, localDate: r.localDate, laps: r.laps, user }] : [];
  });
  const friends = friendRows.flatMap((r) => {
    const user = users.get(r.userId);
    return user ? [{ runId: r.runId, dayId: r.dayId, segmentIndex: r.segmentIndex, localDate: r.localDate, maxSpeedMps: r.maxSpeedMps, durationS: r.durationS, verticalM: r.verticalM, user }] : [];
  });

  return { legends, liked, friends, totalRuns, difficulty: trailDifficulty(mountainData, trail) };
}

/** Public trails at a mountain with the most clean public runs down them, for the mountain page's leaderboards list. */
export async function busiestTrails(mountain: string, take = 12) {
  const pubWhere: Prisma.RunTrailWhereInput = { mountain, flagged: false, run: { flagged: false, day: { visibility: "public", flagged: false } } };
  const groups = await prisma.runTrail.groupBy({
    by: ["trail"],
    where: pubWhere,
    _count: { _all: true },
    orderBy: { _count: { trail: "desc" } },
    take,
  });
  if (!groups.length) return [];
  const liked = await prisma.runTrail.findMany({
    where: { ...pubWhere, trail: { in: groups.map((g) => g.trail) }, run: { flagged: false, likeCount: { gt: 0 }, day: { visibility: "public", flagged: false } } },
    select: { trail: true, run: { select: { likeCount: true } } },
  });
  const topLikes = new Map<string, number>();
  for (const l of liked) topLikes.set(l.trail, Math.max(topLikes.get(l.trail) ?? 0, l.run.likeCount));
  const data = await loadMountain(mountain);
  return groups.map((g) => ({ trail: g.trail, difficulty: trailDifficulty(data, g.trail), runs: g._count._all, topLikes: topLikes.get(g.trail) ?? 0 }));
}

/** A trail's rating from the map (its longest mapped piece; OSM often splits a trail). */
export function trailDifficulty(data: MountainData, trail: string): string | null {
  let best: { len: number; d: string | null } | null = null;
  for (const r of data.runs) if (r.name === trail && (!best || r.coords.length > best.len)) best = { len: r.coords.length, d: r.difficulty };
  return best?.d ?? null;
}
