import "server-only";
import { analyzeDay } from "./analysis/analyze";
import { type GroundAt, levelToGround } from "./analysis/level";
import { downsample, type ProcessedDay } from "./analysis/process";
import type { TrackPoint } from "./analysis/types";
import { loadMountain, mountainSlugForResort } from "./mountain/registry";
import { indexFor } from "./trails";

/** Terrain height around a resort, or null if we have no map of it. */
async function groundAtResort(resortName: string | null): Promise<GroundAt | null> {
  const slug = await mountainSlugForResort(resortName);
  if (!slug) return null;
  const data = await loadMountain(slug);
  const { terrain } = indexFor(data);
  const [west, south, east, north] = data.bbox;
  return (lat, lon) => (lon < west || lon > east || lat < south || lat > north ? null : terrain.elevationAt(...terrain.toXZ(lon, lat)));
}

/** A day's points with altitude jumps corrected, or null if there's nothing to correct (or no map to check against). */
export async function levelPoints(points: TrackPoint[], resortName: string | null): Promise<TrackPoint[] | null> {
  const groundAt = await groundAtResort(resortName);
  return groundAt && levelToGround(points, groundAt);
}

/** Measures an uploaded day again if its altitude had to be corrected. `points` stay as recorded. */
export async function levelProcessedDay(d: ProcessedDay): Promise<ProcessedDay> {
  const level = await levelPoints(d.points, d.resort?.name ?? null);
  return level ? { ...d, stats: analyzeDay(level), track: downsample(level) } : d;
}
