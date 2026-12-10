import { analyzePolylineTerrain, type AspectCompass } from "./mountain/solar";
import { densify, type Terrain } from "./mountain/terrain";

/**
 * 100% client-side offline-capable Backcountry & Sidecountry 3D Tour Route analyzer & GPX exporter.
 */

export type TourWaypoint = [lon: number, lat: number, eleM: number];

export interface TourProfilePoint {
  distM: number;
  eleM: number;
  pitchDeg: number;
}

export interface TourAnalysis {
  distanceM: number;
  gainM: number;
  dropM: number;
  maxPitchDeg: number;
  avgPitchDeg: number;
  aspect: AspectCompass;
  avyExposurePct: number;
  profile: TourProfilePoint[];
}

const RAD = 180 / Math.PI;

/** Computes full elevation gain/drop, LiDAR slope pitch, avalanche exposure, and elevation profile along waypoints. */
export function analyzeTourWaypoints(waypoints: readonly TourWaypoint[], terrain: Pick<Terrain, "toXZ" | "elevationAt">): TourAnalysis {
  if (waypoints.length < 2) {
    return { distanceM: 0, gainM: 0, dropM: 0, maxPitchDeg: 0, avgPitchDeg: 0, aspect: "N", avyExposurePct: 0, profile: [] };
  }

  const rawXZ = waypoints.map(([lon, lat]) => terrain.toXZ(lon, lat));
  const dense = densify(rawXZ, 24);
  const stats = analyzePolylineTerrain(dense, terrain);

  let gainM = 0;
  let dropM = 0;
  let distM = 0;
  const profile: TourProfilePoint[] = [];

  for (let i = 0; i < dense.length; i++) {
    const ele = terrain.elevationAt(dense[i][0], dense[i][1]);
    let pitchDeg = 0;
    if (i > 0) {
      const segD = Math.hypot(dense[i][0] - dense[i - 1][0], dense[i][1] - dense[i - 1][1]);
      const prevEle = terrain.elevationAt(dense[i - 1][0], dense[i - 1][1]);
      const delta = ele - prevEle;
      distM += segD;
      if (delta > 0) gainM += delta;
      else dropM += -delta;
      pitchDeg = segD > 0.5 ? Math.round(Math.atan2(Math.abs(delta), segD) * RAD) : 0;
    }
    profile.push({ distM: Math.round(distM), eleM: Math.round(ele), pitchDeg });
  }

  return {
    distanceM: Math.round(distM),
    gainM: Math.round(gainM),
    dropM: Math.round(dropM),
    maxPitchDeg: stats.maxPitchDeg,
    avgPitchDeg: stats.avgPitchDeg,
    aspect: stats.aspect,
    avyExposurePct: stats.avalancheTerrainPct,
    profile,
  };
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Exports a planned 3D tour route to standard GPX 1.1 for Garmin, Coros, Apple Watch, or Gaia. */
export function tourToGpx(name: string, waypoints: readonly TourWaypoint[]): string {
  const wpts = waypoints
    .map(
      ([lon, lat, ele], idx) =>
        `  <wpt lat="${lat.toFixed(6)}" lon="${lon.toFixed(6)}"><ele>${Math.round(ele)}</ele><name>WP ${idx + 1}</name></wpt>`,
    )
    .join("\n");
  const trkpts = waypoints
    .map(([lon, lat, ele]) => `      <trkpt lat="${lat.toFixed(6)}" lon="${lon.toFixed(6)}"><ele>${Math.round(ele)}</ele></trkpt>`)
    .join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="Gapr 3D Tour Planner" xmlns="http://www.topografix.com/GPX/1/1">
  <metadata><name>${esc(name)}</name></metadata>
${wpts}
  <trk>
    <name>${esc(name)}</name>
    <trkseg>
${trkpts}
    </trkseg>
  </trk>
</gpx>
`;
}

export interface TourPlanView {
  id: string;
  mountain: string;
  name: string;
  notes: string | null;
  visibility: string;
  waypoints: TourWaypoint[];
  distanceM: number;
  gainM: number;
  dropM: number;
  maxPitchDeg: number;
  avgPitchDeg: number;
  aspect: string;
  avyExposurePct: number;
  createdAt: string;
  user: { username: string; displayName: string; color: string; avatarUpdatedAt?: Date | string | null };
  isMine: boolean;
}
