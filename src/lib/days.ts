import type { Prisma, User } from "@/generated/prisma/client";
import type { ProcessedDay, StoredTrack } from "./analysis/process";
import type { DayStats } from "./analysis/types";
import { prisma } from "./db";
import type { Day } from "./dayRecord";
import type { MeasuredTrick } from "./imu/tricks";
import { levelProcessedDay } from "./levelDay";
import { containsRecording, packPoints } from "./recording";
import { hiddenUserIds } from "./safety";
import { prepareRunIndex, rewriteRunIndex, runsWithLikes, writeRunIndex } from "./runs";
import { syncDayCompanions } from "./social";
import { autoClusterTrips } from "./trips";

export { type Day, dayDetail, WITH_TRACK } from "./dayRecord";

export type SaveOutcome = { status: "saved"; day: Day; replaced?: boolean } | { status: "duplicate"; localDate: string };

/** The SkiDay columns that come from analysing a track. */
export function analysisColumns(stats: DayStats, track: StoredTrack) {
  return {
    startedAt: new Date(stats.startedAt),
    endedAt: new Date(stats.endedAt),
    kind: stats.kind,
    verticalM: stats.verticalM,
    uphillM: stats.uphillM,
    distanceM: stats.distanceM,
    maxSpeedMps: stats.maxSpeedMps,
    runCount: stats.runCount,
    liftCount: stats.liftCount,
    skiTimeS: stats.skiTimeS,
    liftTimeS: stats.liftTimeS,
    liftWaitS: stats.liftWaitS,
    skinTimeS: stats.skinTimeS,
    driveTimeS: stats.driveTimeS,
    longestRunM: stats.longestRunM,
    tallestRunM: stats.tallestRunM,
    peakEleM: stats.peakEleM,
    flagged: stats.flags.length > 0,
    flagReasons: stats.flags.length ? JSON.stringify(stats.flags) : null,
    track: JSON.stringify(track),
    segments: JSON.stringify(stats.segments),
  };
}

/**
 * Saves an uploaded day. A longer copy of a recording that's already saved (half a day uploaded at
 * lunch, then the whole file) updates that day in place, keeping its photos, kudos, comments and links.
 */
export async function saveDay(userId: string, uploaded: ProcessedDay, source: string, fileName?: string, tricks?: MeasuredTrick[]): Promise<SaveOutcome> {
  const d = await levelProcessedDay(uploaded);
  const startedAt = new Date(d.stats.startedAt);
  const endedAt = new Date(d.stats.endedAt);

  // Compute trail/lift matches before opening the DB transaction so mountain JSON I/O doesn't hold a connection.
  const prepared = await prepareRunIndex(d.resort?.name ?? null, d.localDate, d.track, d.stats.segments);

  const points = packPoints(d.points);
  const columns = {
    ...analysisColumns(d.stats, d.track),
    resortId: d.resort?.id ?? null,
    resortName: d.resort?.name ?? null,
    resortCountry: d.resort?.country ?? null,
  };

  const outcome = await prisma.$transaction(async (tx): Promise<SaveOutcome> => {
    // Same day uploaded twice (or from two apps) would double-count vertical.
    const overlaps = await tx.skiDay.findMany({ where: { userId, startedAt: { lt: endedAt }, endedAt: { gt: startedAt } }, omit: { track: false } });
    if (overlaps.length) {
      const [old] = overlaps;
      const longer = endedAt.getTime() - startedAt.getTime() > old.endedAt.getTime() - old.startedAt.getTime();
      if (overlaps.length > 1 || !longer || old.localDate !== d.localDate || !containsRecording(d.points, JSON.parse(old.track) as StoredTrack)) {
        return { status: "duplicate", localDate: d.localDate };
      }
      const previousRuns = await runsWithLikes(tx, [old.id]);
      const day = await tx.skiDay.update({
        where: { id: old.id },
        data: {
          ...columns,
          source,
          fileName,
          ...(tricks?.length ? { tricks: JSON.stringify(tricks) } : {}),
          recording: { upsert: { create: { points }, update: { points } } },
        },
      });
      await rewriteRunIndex(tx, day, prepared, previousRuns);
      await refreshSeasonTotal(userId, day.seasonKey, tx);
      return { status: "saved", day, replaced: true };
    }

    const [owner, defaultGear] = await Promise.all([
      tx.user.findUniqueOrThrow({ where: { id: userId }, select: { defaultVisibility: true } }),
      tx.gearItem.findFirst({ where: { userId, isDefault: true, retired: false }, select: { id: true } }),
    ]);
    const day = await tx.skiDay.create({
      data: {
        userId,
        visibility: owner.defaultVisibility,
        gearId: defaultGear?.id ?? null,
        localDate: d.localDate,
        seasonKey: d.seasonKey,
        timezone: d.timezone,
        ...columns,
        source,
        fileName,
        tricks: tricks?.length ? JSON.stringify(tricks) : null,
        recording: { create: { points } },
      },
    });
    if (prepared) await writeRunIndex(tx, day, prepared);
    await refreshSeasonTotal(userId, day.seasonKey, tx);
    return { status: "saved", day };
  });

  if (outcome.status === "saved") {
    await syncDayCompanions(outcome.day, { track: d.track, segments: d.stats.segments });
    await autoClusterTrips(userId);
  }
  return outcome;
}

/** Deletes a day and takes it off the leaderboards atomically. */
export async function deleteSkiDay(day: Pick<Day, "id" | "userId" | "seasonKey">) {
  await prisma.$transaction(async (tx) => {
    await tx.skiDay.delete({ where: { id: day.id } });
    await refreshSeasonTotal(day.userId, day.seasonKey, tx);
  });
}

/** Recomputes one skier's stored season totals from their (unflagged) days; call after any change. */
export async function refreshSeasonTotal(userId: string, seasonKey: string, db: Prisma.TransactionClient | typeof prisma = prisma) {
  const days = await db.skiDay.findMany({ where: { userId, seasonKey, flagged: false }, select: DAY_LIKE });
  const key = { userId_seasonKey: { userId, seasonKey } };
  if (!days.length) return void (await db.seasonTotal.deleteMany({ where: { userId, seasonKey } }));
  const t = totals(days);
  await db.seasonTotal.upsert({ where: key, create: { userId, seasonKey, ...t }, update: t });
}

/** Rebuilds every stored season total (after changing how totals are counted, or for old data). */
export async function rebuildSeasonTotals() {
  const pairs = await prisma.skiDay.findMany({ distinct: ["userId", "seasonKey"], select: { userId: true, seasonKey: true } });
  await prisma.seasonTotal.deleteMany();
  for (const p of pairs) await refreshSeasonTotal(p.userId, p.seasonKey);
  return pairs.length;
}

export interface SeasonTotals {
  verticalM: number;
  uphillM: number;
  days: number;
  resorts: number;
  backcountryDays: number;
  /** most vertical on a single calendar date */
  bestDayM: number;
  distanceM: number;
  skiTimeS: number;
}

type DayLike = Pick<Day, "verticalM" | "uphillM" | "localDate" | "resortId" | "kind" | "distanceM" | "skiTimeS">;
const DAY_LIKE = { verticalM: true, uphillM: true, localDate: true, resortId: true, kind: true, distanceM: true, skiTimeS: true } as const;

/** Days are counted by distinct calendar date; resorts only count lift-served days. */
export function totals(days: DayLike[]): SeasonTotals {
  const byDate = new Map<string, number>();
  for (const d of days) byDate.set(d.localDate, (byDate.get(d.localDate) ?? 0) + d.verticalM);
  return {
    verticalM: days.reduce((s, d) => s + d.verticalM, 0),
    uphillM: days.reduce((s, d) => s + d.uphillM, 0),
    days: byDate.size,
    resorts: new Set(days.filter((d) => d.resortId && d.kind !== "backcountry").map((d) => d.resortId)).size,
    backcountryDays: new Set(days.filter((d) => d.kind !== "resort").map((d) => d.localDate)).size,
    bestDayM: Math.max(0, ...byDate.values()),
    distanceM: days.reduce((s, d) => s + d.distanceM, 0),
    skiTimeS: days.reduce((s, d) => s + d.skiTimeS, 0),
  };
}

export type BestKey = "verticalM" | "runCount" | "maxSpeedMps" | "longestRunM" | "tallestRunM" | "peakEleM" | "uphillM";

/** The day holding each personal record (null if no day has a non-zero value). */
export function personalBests<D extends Day>(days: D[]): Record<BestKey, D | null> {
  const keys: BestKey[] = ["verticalM", "runCount", "maxSpeedMps", "longestRunM", "tallestRunM", "peakEleM", "uphillM"];
  const out = {} as Record<BestKey, D | null>;
  for (const k of keys) {
    out[k] = days.reduce<D | null>((best, d) => (d[k] > 0 && (!best || d[k] > best[k]) ? d : best), null);
  }
  return out;
}

/** Longest run of consecutive calendar days skied. */
export function longestStreak(days: Pick<Day, "localDate">[]): { length: number; from?: string; to?: string } {
  const dates = [...new Set(days.map((d) => d.localDate))].sort();
  let best = { length: 0, from: undefined as string | undefined, to: undefined as string | undefined };
  let start = 0;
  for (let i = 0; i < dates.length; i++) {
    const gapDays = i > 0 ? (Date.parse(dates[i]) - Date.parse(dates[i - 1])) / 86_400_000 : 1;
    if (i > 0 && gapDays !== 1) start = i;
    if (i - start + 1 > best.length) best = { length: i - start + 1, from: dates[start], to: dates[i] };
  }
  return best;
}

export type Metric = "vertical" | "days" | "resorts" | "bestday" | "uphill";
export const METRICS: Metric[] = ["vertical", "days", "resorts", "bestday", "uphill"];

/** The stored column each metric ranks by. */
const METRIC_COLUMN = { vertical: "verticalM", days: "days", resorts: "resorts", bestday: "bestDayM", uphill: "uphillM" } as const satisfies Record<Metric, keyof SeasonTotals>;

export interface LeaderboardRow extends SeasonTotals {
  rank: number;
  user: User;
}

export interface Leaderboard {
  /** the top `limit` skiers, best first */
  rows: LeaderboardRow[];
  /** everyone on this board with a non-zero value */
  total: number;
  /** `me`'s row, even when it's below the top `limit` (null if they're not on this board) */
  mine: LeaderboardRow | null;
}

/**
 * Season leaderboard from the stored season totals: a set of people (a friends board) or the public
 * board of everyone who opted in. Standard competition ranking: ties share a rank, then the next
 * rank skips (1, 1, 3). Equal values are listed by vertical. People hidden from `me` are left out of
 * the rows but still hold their place, so everyone sees the same ranks.
 */
export async function leaderboard(seasonKey: string, metric: Metric, scope: string[] | "public", opts: { limit?: number; me?: string } = {}): Promise<Leaderboard> {
  const col = METRIC_COLUMN[metric];
  const where = { seasonKey, [col]: { gt: 0 }, ...(scope === "public" ? { user: { globalBoard: true } } : { userId: { in: scope } }) };
  const [hidden, top, total, own] = await Promise.all([
    hiddenUserIds(opts.me),
    prisma.seasonTotal.findMany({ where, include: { user: true }, orderBy: [{ [col]: "desc" }, { verticalM: "desc" }, { userId: "asc" }], take: opts.limit ?? 100 }),
    prisma.seasonTotal.count({ where }),
    opts.me ? prisma.seasonTotal.findFirst({ where: { ...where, userId: opts.me }, include: { user: true } }) : null,
  ]);
  const rankOf = async (value: number) => 1 + (await prisma.seasonTotal.count({ where: { ...where, [col]: { gt: value } } }));
  let rank = 0;
  const rows = top.map((r, i) => {
    if (i === 0 || top[i - 1][col] !== r[col]) rank = i + 1;
    return { ...rowOf(r), rank };
  });
  const listed = own && rows.find((r) => r.user.id === own.userId);
  const mine = own ? (listed ?? { ...rowOf(own), rank: await rankOf(own[col]) }) : null;
  return { rows: rows.filter((r) => !hidden.has(r.user.id)), total, mine };
}

function rowOf({ user, verticalM, uphillM, days, resorts, backcountryDays, bestDayM, distanceM, skiTimeS }: SeasonTotals & { user: User }) {
  return { user, verticalM, uphillM, days, resorts, backcountryDays, bestDayM, distanceM, skiTimeS };
}

export async function seasonsWithData(): Promise<string[]> {
  const rows = await prisma.seasonTotal.findMany({ distinct: ["seasonKey"], select: { seasonKey: true }, orderBy: { seasonKey: "desc" } });
  return rows.map((r) => r.seasonKey);
}
