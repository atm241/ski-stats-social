import type { TrackPoint } from "./types";

/**
 * Puts a track's altitude back on the ground after it jumped.
 *
 * Watches measure altitude as "metres since the sensor started" plus a starting height. When recording
 * pauses and the sensor restarts somewhere else, everything after the pause can be off by the same
 * amount, hundreds of metres high or low. Climbs and descents still look right, so nothing in the
 * track itself gives it away; comparing it with the mountain's own terrain does.
 *
 * Only whole stretches that sit a steady distance off the ground are moved. A track that follows the
 * terrain is left exactly as recorded, however high it goes.
 */

/** Good recordings sit within about 30 m of the terrain grid, chairs included. */
const MAX_OFFSET_M = 60;
/** A stretch this scattered isn't off by one fixed amount, so there's no single number to correct it by. */
const MAX_SPREAD_M = 60;
/** Enough evidence that a stretch is really off, not one bad indoor fix. */
const MIN_POINTS = 10;
const MIN_DURATION_MS = 60_000;
/** The altitude reference can change while nothing is being recorded... */
const GAP_MS = 90_000;
/** ...or between two fixes, when the height above ground changes faster than anyone moves. */
const MAX_STEP_M = 60;

/** Terrain height in metres, or null outside the map. */
export type GroundAt = (lat: number, lon: number) => number | null;

/** The track with its altitude corrected, or null if nothing was wrong with it. */
export function levelToGround(points: TrackPoint[], groundAt: GroundAt): TrackPoint[] | null {
  const height = points.map((p) => {
    const ground = groundAt(p.lat, p.lon);
    return ground === null ? null : p.ele - ground;
  });

  const starts = [0];
  for (let i = 1; i < points.length; i++) {
    const [a, b] = [height[i - 1], height[i]];
    if (points[i].t - points[i - 1].t > GAP_MS || (a !== null && b !== null && Math.abs(b - a) > MAX_STEP_M)) starts.push(i);
  }

  const stretches = starts.map((from, k) => {
    const to = starts[k + 1] ?? points.length;
    const heights = height.slice(from, to).filter((h) => h !== null).sort((a, b) => a - b);
    if (!heights.length) return { from, to, offset: 0, off: false };
    const at = (share: number) => heights[Math.floor((heights.length - 1) * share)];
    const spread = at(0.75) - at(0.25);
    if (spread > MAX_SPREAD_M) return { from, to, offset: 0, off: false };
    const offset = at(0.5);
    const longEnough = heights.length >= MIN_POINTS && points[to - 1].t - points[from].t >= MIN_DURATION_MS;
    return { from, to, offset, off: longEnough && Math.abs(offset) > MAX_OFFSET_M && spread <= Math.abs(offset) / 2 };
  });
  if (!stretches.some((s) => s.off)) return null;

  // Level the others too: moving one stretch and not its neighbour would leave a new step between them
  return stretches.flatMap(({ from, to, offset }) => points.slice(from, to).map((p) => ({ ...p, ele: p.ele - offset })));
}
