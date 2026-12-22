import { gunzipSync, gzipSync } from "node:zlib";
import type { StoredTrack } from "./analysis/process";
import type { TrackPoint } from "./analysis/types";

/** [ms since the first point, lat, lon, ele, speed or null] */
type PackedPoint = [number, number, number, number, number | null];

/** Compresses every point of a day for DayRecording.points. */
export function packPoints(pts: TrackPoint[]): Uint8Array<ArrayBuffer> {
  const t0 = pts[0]?.t ?? 0;
  const rows = pts.map((p): PackedPoint => [p.t - t0, +p.lat.toFixed(7), +p.lon.toFixed(7), +p.ele.toFixed(2), p.speed === undefined ? null : +p.speed.toFixed(2)]);
  return new Uint8Array(gzipSync(JSON.stringify({ t0, pts: rows })));
}

export function unpackPoints(bytes: Uint8Array): TrackPoint[] {
  const { t0, pts } = JSON.parse(gunzipSync(bytes).toString("utf8")) as { t0: number; pts: PackedPoint[] };
  return pts.map(([dt, lat, lon, ele, speed]) => ({ t: t0 + dt, lat, lon, ele, ...(speed === null ? {} : { speed }) }));
}

const MATCH_MS = 1000;
/** Stored tracks round to 5 decimals (about 1 m), so the same fix is never further apart than this. */
const MATCH_DEG = 2e-5;
const MATCH_SHARE = 0.95;

/**
 * Whether `pts` holds the same recording as a saved day, fix for fix. Tells a longer copy of one
 * recording from a second device that was along for the same day, which never lands on the same fixes.
 */
export function containsRecording(pts: TrackPoint[], saved: StoredTrack): boolean {
  if (!saved.pts.length) return false;
  let from = 0;
  let matched = 0;
  for (const [dt, lat, lon] of saved.pts) {
    const t = saved.t0 + dt * 1000;
    while (from < pts.length && pts[from].t < t - MATCH_MS) from++;
    for (let i = from; i < pts.length && pts[i].t <= t + MATCH_MS; i++) {
      if (Math.abs(pts[i].lat - lat) <= MATCH_DEG && Math.abs(pts[i].lon - lon) <= MATCH_DEG) {
        matched++;
        break;
      }
    }
  }
  return matched >= saved.pts.length * MATCH_SHARE;
}
