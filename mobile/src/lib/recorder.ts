import { createLiveDay, type LiveState } from "@shared/analysis/live";
import { gpxFromLocations, type RouteLocation, usableRouteLocations } from "@shared/gpx/fromLocations";

/**
 * Live GPS recorder for the phone app: keeps every fix, measures them the way the server will
 * (@shared/analysis/live), and exports GPX ready for POST /api/uploads.
 */

export type { LiveState };

export interface LiveMetrics {
  elapsedS: number;
  points: number;
  verticalFt: number;
  speedMph: number;
  topSpeedMph: number;
  /** skied distance: lifts and car rides don't count */
  distanceMi: number;
  /** what you're doing right now, for the HUD badge */
  state: LiveState;
  /** descents so far */
  runs: number;
  lastCoord: { lat: number; lon: number; eleM: number; speedMps: number } | null;
}

const M_TO_FT = 3.28084;
const M_PER_MI = 1609.344;
const MPS_TO_MPH = 2.23694;
/** The server drops fixes less accurate than this (metres), see gpx/parse.ts. */
const MAX_H_ACCURACY_M = 50;

export function createSkiRecorder(initial?: { startedAt: number; fixes?: readonly RouteLocation[] }) {
  const startedAt = initial?.startedAt ?? Date.now();
  const fixes: RouteLocation[] = [];
  const day = createLiveDay();
  let lastCoord: LiveMetrics["lastCoord"] = null;

  const pushGps = (fix: RouteLocation) => {
    fixes.push(fix);
    // Same rules as the upload: a fix without a valid altitude never reaches the server
    if (fix.horizontalAccuracy > MAX_H_ACCURACY_M || usableRouteLocations([fix]).length === 0) return;
    day.push({ t: fix.date.getTime(), lat: fix.latitude, lon: fix.longitude, ele: fix.altitude, ...(fix.speed >= 0 ? { speed: fix.speed } : {}) });
    lastCoord = { lat: fix.latitude, lon: fix.longitude, eleM: fix.altitude, speedMps: Math.max(0, fix.speed) };
  };

  for (const fix of initial?.fixes ?? []) pushGps(fix);

  return {
    startedAt,
    pushGps,
    metrics(): LiveMetrics {
      const t = day.totals();
      return {
        elapsedS: Math.floor((Date.now() - startedAt) / 1000),
        points: fixes.length,
        verticalFt: Math.round(t.verticalM * M_TO_FT),
        speedMph: Math.round((lastCoord?.speedMps ?? 0) * MPS_TO_MPH),
        topSpeedMph: Math.round(t.maxSpeedMps * MPS_TO_MPH),
        distanceMi: t.distanceM / M_PER_MI,
        state: t.state,
        runs: t.runs,
        lastCoord,
      };
    },
    /** Every fix from number `from` on. */
    getFixes(from = 0) {
      return fixes.slice(from);
    },
    finalize(name = `Gapr-${new Date(startedAt).toISOString().slice(0, 10)}.gpx`) {
      return { fileName: name, gpx: gpxFromLocations(name, fixes), count: usableRouteLocations(fixes).length };
    },
  };
}
