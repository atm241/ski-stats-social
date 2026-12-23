import "server-only";
import { analyzeDay } from "./analysis/analyze";
import { downsample, type StoredTrack } from "./analysis/process";
import type { TrackPoint } from "./analysis/types";
import { analysisColumns, refreshSeasonTotal } from "./days";
import { prisma } from "./db";
import { levelPoints } from "./levelDay";
import { packPoints, unpackPoints } from "./recording";
import { dominantResort } from "./resorts/match";
import { prepareRunIndex, rewriteRunIndex, runsWithLikes } from "./runs";
import { syncDayCompanions } from "./social";
import { autoClusterTrips } from "./trips";
import { strictestVisibility } from "./visibility";

/** Every point we hold for a saved session: the full recording, or the thinned track for older days. */
export function sessionPoints(day: { track: string; recording: { points: Uint8Array } | null }): TrackPoint[] {
  if (day.recording) return unpackPoints(day.recording.points);
  const { t0, pts } = JSON.parse(day.track) as StoredTrack;
  return pts.map(([dtS, lat, lon, ele]) => ({ t: t0 + dtS * 1000, lat, lon, ele }));
}

/** Combines sessions chronologically, dropping repeated timestamps. */
export function combinePoints(sessions: TrackPoint[][]): TrackPoint[] {
  const out: TrackPoint[] = [];
  for (const p of sessions.flat().sort((a, b) => a.t - b.t)) {
    if (out.length === 0 || p.t > out[out.length - 1].t) out.push(p);
  }
  return out;
}

/**
 * Merges two same-date ski sessions owned by `userId` into one unified SkiDay,
 * recomputing runs, lifts, trail leaderboards, companions, and season totals atomically. Everything
 * attached to the second session (photos, kudos, comments, caption, share links) moves to the first.
 */
export async function mergeSameDaySessions(userId: string, primaryId: string, secondaryId: string) {
  if (primaryId === secondaryId) return { ok: false as const, error: "Pick two different sessions to merge." };

  const [a, b] = await Promise.all([
    prisma.skiDay.findUnique({ where: { id: primaryId }, omit: { track: false }, include: { recording: true } }),
    prisma.skiDay.findUnique({ where: { id: secondaryId }, omit: { track: false }, include: { recording: true } }),
  ]);
  if (!a || !b || a.userId !== userId || b.userId !== userId) {
    return { ok: false as const, error: "Session not found." };
  }
  if (a.localDate !== b.localDate) {
    return { ok: false as const, error: "Only sessions from the same date can be merged." };
  }

  let pts: TrackPoint[];
  try {
    pts = combinePoints([sessionPoints(a), sessionPoints(b)]);
  } catch {
    return { ok: false as const, error: "Could not read stored GPS tracks." };
  }
  if (pts.length < 20) return { ok: false as const, error: "Not enough GPS points to merge." };

  let stats = analyzeDay(pts);
  const samples = pts.filter((p, i) => i % 20 === 0 && stats.segments.some((s) => s.kind !== "drive" && p.t >= s.startT && p.t <= s.endT));
  const matchedResort = stats.kind === "backcountry" ? null : dominantResort(samples);
  const resortId = matchedResort?.id ?? a.resortId ?? b.resortId;
  const resortName = matchedResort?.name ?? a.resortName ?? b.resortName;
  const resortCountry = matchedResort?.country ?? a.resortCountry ?? b.resortCountry;

  // Recordings are kept as recorded, so altitude jumps have to be corrected again here
  const level = await levelPoints(pts, resortName);
  if (level) stats = analyzeDay(level);
  if (!a.recording || !b.recording) {
    // Speeds from a thinned track are unreliable: keep what the full files measured
    stats.maxSpeedMps = Math.max(a.maxSpeedMps, b.maxSpeedMps);
    stats.flags = [...new Set([a, b].flatMap((d) => (d.flagReasons ? (JSON.parse(d.flagReasons) as string[]) : [])))];
  }

  const mergedTrack = downsample(level ?? pts);
  const prepared = await prepareRunIndex(resortName ?? null, a.localDate, mergedTrack, stats.segments);

  // Merge tricks JSON if either session had tricks
  const tricksA = a.tricks ? (JSON.parse(a.tricks) as unknown[]) : [];
  const tricksB = b.tricks ? (JSON.parse(b.tricks) as unknown[]) : [];
  const mergedTricks = [...tricksA, ...tricksB];

  const caption = [...new Set((a.startedAt <= b.startedAt ? [a, b] : [b, a]).map((d) => d.caption).filter(Boolean))].join(" ") || null;
  const points = packPoints(pts);

  // Delete the second session before moving the first one's start, so unique (userId, startedAt) can't collide.
  const updated = await prisma.$transaction(async (tx) => {
    const previousRuns = await runsWithLikes(tx, [a.id, b.id]);
    const move = { where: { dayId: b.id }, data: { dayId: a.id } };
    await tx.comment.updateMany(move);
    await tx.dayPhoto.updateMany(move);
    await tx.shareLink.updateMany(move);
    await tx.notification.updateMany(move);
    const kudos = await tx.dayLike.findMany({ where: { dayId: b.id } });
    await tx.dayLike.createMany({ data: kudos.map((k) => ({ ...k, dayId: a.id })), skipDuplicates: true });
    // Upload history links to the day each file made
    for (const u of await tx.upload.findMany({ where: { userId, dayIds: { contains: b.id } }, select: { id: true, dayIds: true } })) {
      const dayIds = [...new Set((JSON.parse(u.dayIds) as string[]).map((id) => (id === b.id ? a.id : id)))];
      await tx.upload.update({ where: { id: u.id }, data: { dayIds: JSON.stringify(dayIds) } });
    }
    await tx.skiDay.delete({ where: { id: b.id } });

    const day = await tx.skiDay.update({
      where: { id: a.id },
      data: {
        ...analysisColumns(stats, mergedTrack),
        resortId,
        resortName,
        resortCountry,
        caption,
        // Merging must not show a private session to more people
        visibility: strictestVisibility(a.visibility, b.visibility),
        gearId: a.gearId ?? b.gearId,
        tripId: a.tripId ?? b.tripId,
        tricks: mergedTricks.length ? JSON.stringify(mergedTricks) : null,
        recording: { upsert: { create: { points }, update: { points } } },
      },
    });
    await rewriteRunIndex(tx, day, prepared, previousRuns);
    await refreshSeasonTotal(userId, day.seasonKey, tx);
    return day;
  });

  await syncDayCompanions(updated, { track: mergedTrack, segments: stats.segments });
  await autoClusterTrips(userId);
  return { ok: true as const, day: updated };
}
