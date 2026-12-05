import type { StoredTrack } from "./analysis/process";
import type { Segment } from "./analysis/types";
import type { MountainData } from "./mountain/types";
import { indexFor, labelSegments, type SegmentLabel } from "./trails";

/** Splits a day into its named runs, and each run into the trails it went down (pure, for tests). */

export interface RunRow {
  index: number;
  trail: string;
  trails: string[];
  difficulty: string | null;
  startedAt: Date;
  durationS: number;
  verticalM: number;
  maxSpeedMps: number;
  /** each trail along the way, with the top speed while on it */
  onTrails: { trail: string; maxSpeedMps: number; share: number }[];
}

const SPEED_SPAN = 2; // points either side for a speed estimate (smooths GPS jitter)
/** Same threshold as dayExtras: longer gaps between a run and lift are breaks (lunch/après). */
const MAX_LIFT_LINE_S = 20 * 60;

export type DayType = "holiday" | "weekend" | "midweek";

export interface LiftRow {
  index: number;
  lift: string;
  startedAt: Date;
  /** Seconds waiting between finishing the previous run and boarding this lift, or null if not a queue. */
  waitS: number | null;
}

/** Classifies a YYYY-MM-DD calendar date for lift-wait forecasting (major ski holiday periods, weekend, midweek). */
export function dayTypeFor(localDate: string): DayType {
  const [y, m, d] = localDate.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const dow = dt.getUTCDay(); // 0=Sun..6=Sat
  // Christmas through New Year's (Dec 24 – Jan 2)
  if ((m === 12 && d >= 24) || (m === 1 && d <= 2)) return "holiday";
  // MLK weekend (3rd Monday of Jan, plus Sat–Sun before it) and Presidents' Day weekend (3rd Monday of Feb, plus Sat–Sun)
  if (m === 1 || m === 2) {
    const firstDow = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
    const thirdMon = 1 + ((8 - firstDow) % 7) + 14;
    if (d >= thirdMon - 2 && d <= thirdMon) return "holiday";
  }
  return dow === 0 || dow === 6 ? "weekend" : "midweek";
}

/** The named runs of a day (unnamed runs and lifts are skipped). Pass `labels` if you already have them. */
export function runRows(track: StoredTrack, segments: Segment[], data: MountainData, labels: (SegmentLabel | null)[] = labelSegments(track, segments, data)): RunRow[] {
  const { terrain, names } = indexFor(data);
  const pts = track.pts.map(([dt, lat, lon]) => ({ t: track.t0 + dt * 1000, xz: terrain.toXZ(lon, lat) }));
  const speedAt = (i: number) => {
    const a = pts[Math.max(0, i - SPEED_SPAN)];
    const b = pts[Math.min(pts.length - 1, i + SPEED_SPAN)];
    const dt = (b.t - a.t) / 1000;
    return dt > 0 ? Math.hypot(b.xz[0] - a.xz[0], b.xz[1] - a.xz[1]) / dt : 0;
  };
  let cursor = 0;
  return segments.flatMap((s, i) => {
    while (cursor < pts.length && pts[cursor].t < s.startT) cursor++;
    const l = labels[i];
    if (s.kind !== "run" || !l) return [];
    const per = new Map<string, { max: number; n: number }>(l.names.map((n) => [n, { max: 0, n: 0 }]));
    let total = 0;
    for (let k = cursor; k < pts.length && pts[k].t <= s.endT; k++) {
      total++;
      const on = per.get(names.run(...pts[k].xz)?.name ?? "");
      if (!on) continue;
      on.n++;
      on.max = Math.max(on.max, speedAt(k));
    }
    // never report more than the run's own top speed, which comes from the full-resolution track
    const onTrails = [...per].map(([trail, v]) => ({ trail, maxSpeedMps: Math.min(v.max, s.maxSpeedMps), share: total ? v.n / total : 0 }));
    return [{ index: i, trail: l.name, trails: l.names, difficulty: l.difficulty, startedAt: new Date(s.startT), durationS: (s.endT - s.startT) / 1000, verticalM: s.verticalM, maxSpeedMps: s.maxSpeedMps, onTrails }];
  });
}

/** The named lift rides of a day, with per-ride lift-line wait seconds when preceded by a run. */
export function liftRows(segments: Segment[], labels: (SegmentLabel | null)[]): LiftRow[] {
  return segments.flatMap((s, i) => {
    if (s.kind !== "lift" || !labels[i]) return [];
    const prev = segments[i - 1];
    const gap = prev?.kind === "run" ? Math.round((s.startT - prev.endT) / 1000) : -1;
    const waitS = gap > 0 && gap <= MAX_LIFT_LINE_S ? gap : null;
    return [{ index: i, lift: labels[i]!.name, startedAt: new Date(s.startT), waitS }];
  });
}
