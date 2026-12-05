import type { StoredTrack } from "../analysis/process";
import type { Segment } from "../analysis/types";

/**
 * Slices a day's track down to a single run segment (with small lead-in/lead-out padding)
 * so two skiers' runs on different days can be aligned to elapsedS = 0 for 3D Ghost Racing.
 */
export function sliceTrackToSegment(track: StoredTrack, seg: Segment, padMs = 4000): { track: StoredTrack; segments: Segment[] } | null {
  const lo = seg.startT - padMs;
  const hi = seg.endT + padMs;
  const kept = track.pts.filter(([dt]) => {
    const t = track.t0 + dt * 1000;
    return t >= lo && t <= hi;
  });
  if (kept.length < 2) return null;
  const firstT = track.t0 + kept[0][0] * 1000;
  const offsetS = kept[0][0];
  return {
    track: {
      t0: firstT,
      pts: kept.map(([dt, lat, lon, ele]) => [Math.round((dt - offsetS) * 10) / 10, lat, lon, ele]),
    },
    segments: [seg],
  };
}
