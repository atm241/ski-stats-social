import "server-only";
import { analyzeDay } from "./analysis/analyze";
import { dayExtras } from "./analysis/extras";
import { downsample, type StoredTrack } from "./analysis/process";
import type { DayStats, Segment } from "./analysis/types";
import { analysisColumns, refreshSeasonTotal } from "./days";
import { prisma } from "./db";
import { levelPoints } from "./levelDay";
import { sessionPoints } from "./mergeDays";
import { prepareRunIndex, rewriteRunIndex, runsWithLikes } from "./runs";
import { syncDayCompanions } from "./social";

type Numbers = Pick<DayStats, "peakEleM" | "verticalM" | "distanceM" | "maxSpeedMps" | "runCount" | "liftCount">;

export interface ReleveledDay {
  id: string;
  localDate: string;
  resortName: string | null;
  before: Numbers;
  after: Numbers;
}

const numbers = ({ peakEleM, verticalM, distanceM, maxSpeedMps, runCount, liftCount }: Numbers): Numbers => ({ peakEleM, verticalM, distanceM, maxSpeedMps, runCount, liftCount });

/** Stored altitudes are whole metres, so a difference of 1 is rounding. */
const sameAltitude = (a: StoredTrack, b: StoredTrack) => a.pts.length === b.pts.length && a.pts.every((p, i) => Math.abs(p[3] - b.pts[i][3]) <= 1);

/**
 * Older days only kept a thinned track, which is fine for altitude but reads distance and speed low.
 * Those didn't change, so keep what the full file measured.
 */
function keepMeasured(stats: DayStats, saved: { segments: Segment[]; maxSpeedMps: number; distanceM: number; flagReasons: string[] }): DayStats {
  const sameShape = stats.segments.length === saved.segments.length && stats.segments.every((s, i) => s.kind === saved.segments[i].kind);
  const segments = stats.segments.map((s, i) => {
    if (sameShape) {
      const { startT, endT, distanceM, maxSpeedMps } = saved.segments[i];
      return { ...s, startT, endT, distanceM, maxSpeedMps };
    }
    const during = saved.segments.filter((o) => o.kind === s.kind && o.startT < s.endT && o.endT > s.startT);
    return { ...s, maxSpeedMps: Math.max(s.maxSpeedMps, ...during.map((o) => o.maxSpeedMps)) };
  });
  return {
    ...stats,
    ...dayExtras(segments),
    segments,
    distanceM: sameShape ? saved.distanceM : stats.distanceM,
    maxSpeedMps: saved.maxSpeedMps,
    flags: saved.flagReasons,
  };
}

/**
 * Corrects altitude jumps in days saved before uploads were checked for them (see analysis/level.ts).
 * Days with nothing wrong aren't touched, and running it twice changes nothing more.
 */
export async function relevelDays({ apply }: { apply: boolean }): Promise<{ checked: number; changed: ReleveledDay[] }> {
  const ids = await prisma.skiDay.findMany({ where: { resortName: { not: null } }, select: { id: true }, orderBy: { startedAt: "asc" } });
  const changed: ReleveledDay[] = [];
  for (const { id } of ids) {
    const old = await prisma.skiDay.findUniqueOrThrow({ where: { id }, omit: { track: false, segments: false }, include: { recording: true } });
    const level = await levelPoints(sessionPoints(old), old.resortName);
    if (!level) continue;

    const track = downsample(level);
    // The recording stays as recorded, so a day that's already been corrected gets here again
    if (sameAltitude(track, JSON.parse(old.track) as StoredTrack)) continue;
    let stats = analyzeDay(level);
    if (!old.recording) {
      const flagReasons = old.flagReasons ? (JSON.parse(old.flagReasons) as string[]) : [];
      stats = keepMeasured(stats, { ...old, segments: JSON.parse(old.segments) as Segment[], flagReasons });
    }
    changed.push({ id, localDate: old.localDate, resortName: old.resortName, before: numbers(old), after: numbers(stats) });
    if (!apply) continue;

    const prepared = await prepareRunIndex(old.resortName, old.localDate, track, stats.segments);
    const day = await prisma.$transaction(async (tx) => {
      const previousRuns = await runsWithLikes(tx, [id]);
      const updated = await tx.skiDay.update({ where: { id }, data: analysisColumns(stats, track) });
      await rewriteRunIndex(tx, updated, prepared, previousRuns);
      await refreshSeasonTotal(updated.userId, updated.seasonKey, tx);
      return updated;
    });
    await syncDayCompanions(day, { track, segments: stats.segments });
  }
  return { checked: ids.length, changed };
}
