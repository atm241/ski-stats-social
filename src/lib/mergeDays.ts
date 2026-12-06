import "server-only";
import { analyzeDay } from "./analysis/analyze";
import type { StoredTrack } from "./analysis/process";
import type { TrackPoint } from "./analysis/types";
import { prisma } from "./db";
import { refreshSeasonTotal } from "./days";
import { dominantResort } from "./resorts/match";
import { prepareRunIndex, writeRunIndex } from "./runs";
import { syncDayCompanions } from "./social";
import { autoClusterTrips } from "./trips";

const STORED_TRACK_POINTS = 2000;

/** Combines multiple downsampled StoredTracks chronologically into TrackPoint[], deduplicating timestamps. */
export function combineStoredTracks(tracks: StoredTrack[]): TrackPoint[] {
  const all: TrackPoint[] = [];
  for (const tr of tracks) {
    for (const [dtS, lat, lon, ele] of tr.pts) {
      all.push({ t: tr.t0 + dtS * 1000, lat, lon, ele });
    }
  }
  all.sort((a, b) => a.t - b.t);
  const out: TrackPoint[] = [];
  for (const p of all) {
    if (out.length === 0 || p.t > out[out.length - 1].t) out.push(p);
  }
  return out;
}

function downsampleMerged(pts: TrackPoint[]): StoredTrack {
  const step = Math.max(1, Math.ceil(pts.length / STORED_TRACK_POINTS));
  const t0 = pts[0].t;
  const out: StoredTrack["pts"] = [];
  for (let i = 0; i < pts.length; i += step) {
    const p = pts[i];
    out.push([Math.round((p.t - t0) / 1000), +p.lat.toFixed(5), +p.lon.toFixed(5), Math.round(p.ele)]);
  }
  return { t0, pts: out };
}

/**
 * Merges two same-date ski sessions owned by `userId` into one unified SkiDay,
 * recomputing runs, lifts, trail leaderboards, companions, and season totals atomically.
 */
export async function mergeSameDaySessions(userId: string, primaryId: string, secondaryId: string) {
  if (primaryId === secondaryId) return { ok: false as const, error: "Pick two different sessions to merge." };

  const [a, b] = await Promise.all([
    prisma.skiDay.findUnique({ where: { id: primaryId }, omit: { track: false, segments: false } }),
    prisma.skiDay.findUnique({ where: { id: secondaryId }, omit: { track: false, segments: false } }),
  ]);
  if (!a || !b || a.userId !== userId || b.userId !== userId) {
    return { ok: false as const, error: "Session not found." };
  }
  if (a.localDate !== b.localDate) {
    return { ok: false as const, error: "Only sessions from the same date can be merged." };
  }

  let trackA: StoredTrack;
  let trackB: StoredTrack;
  try {
    trackA = JSON.parse(a.track) as StoredTrack;
    trackB = JSON.parse(b.track) as StoredTrack;
  } catch {
    return { ok: false as const, error: "Could not read stored GPS tracks." };
  }

  const pts = combineStoredTracks([trackA, trackB]);
  if (pts.length < 20) return { ok: false as const, error: "Not enough GPS points to merge." };

  const stats = analyzeDay(pts);
  const samples = pts.filter((p, i) => i % 20 === 0 && stats.segments.some((s) => s.kind !== "drive" && p.t >= s.startT && p.t <= s.endT));
  const matchedResort = stats.kind === "backcountry" ? null : dominantResort(samples);
  const resortId = matchedResort?.id ?? a.resortId ?? b.resortId;
  const resortName = matchedResort?.name ?? a.resortName ?? b.resortName;
  const resortCountry = matchedResort?.country ?? a.resortCountry ?? b.resortCountry;

  const mergedTrack = downsampleMerged(pts);
  const prepared = await prepareRunIndex(resortName ?? null, a.localDate, mergedTrack, stats.segments);

  // Merge tricks JSON if either session had tricks
  const tricksA = a.tricks ? (JSON.parse(a.tricks) as unknown[]) : [];
  const tricksB = b.tricks ? (JSON.parse(b.tricks) as unknown[]) : [];
  const mergedTricks = [...tricksA, ...tricksB];

  // Keep the earlier-starting session's timestamp cleanly (delete secondary first so unique (userId, startedAt) can't collide).
  const updated = await prisma.$transaction(async (tx) => {
    await tx.comment.updateMany({ where: { dayId: b.id }, data: { dayId: a.id } });
    await tx.skiDay.delete({ where: { id: b.id } });
    await tx.run.deleteMany({ where: { dayId: a.id } });
    await tx.liftRide.deleteMany({ where: { dayId: a.id } });

    const day = await tx.skiDay.update({
      where: { id: a.id },
      data: {
        startedAt: new Date(stats.startedAt),
        endedAt: new Date(stats.endedAt),
        kind: stats.kind,
        resortId,
        resortName,
        resortCountry,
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
        track: JSON.stringify(mergedTrack),
        segments: JSON.stringify(stats.segments),
        tricks: mergedTricks.length ? JSON.stringify(mergedTricks) : null,
      },
    });
    if (prepared) await writeRunIndex(tx, day, prepared);
    await refreshSeasonTotal(userId, day.seasonKey, tx);
    return day;
  });

  await syncDayCompanions(updated, { track: mergedTrack, segments: stats.segments });
  await autoClusterTrips(userId);
  return { ok: true as const, day: updated };
}
