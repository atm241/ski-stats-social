import type { Terrain } from "./terrain";

/**
 * Real-world winter solar geometry & LiDAR terrain analysis (slope angle, aspect, flatness).
 * Scene axes match terrain.ts: +x = East, +y = Up, -z = North (+z = South).
 */

export type AspectCompass = "N" | "NE" | "E" | "SE" | "S" | "SW" | "W" | "NW";

export interface SolarLightState {
  /** Unit vector pointing toward the sun in Three.js scene space (+x East, +y Up, -z North). */
  sunDir: [number, number, number];
  /** Solar altitude above horizon in degrees (clamped >= 4° for grazing shadows). */
  elevationDeg: number;
  /** Compass azimuth in degrees clockwise from North (90 = E, 180 = S, 270 = W). */
  azimuthDeg: number;
  sunColor: string;
  sunIntensity: number;
  hemiSky: string;
  hemiGround: string;
  hemiIntensity: number;
  zenith: string;
  mid: string;
  horizon: string;
  fog: string;
  exposure: number;
}

const DEG = Math.PI / 180;
const RAD = 180 / Math.PI;
const COMPASS: AspectCompass[] = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];

/**
 * Computes solar position and Niehues atmospheric palette for a local solar hour (e.g. 7.0..18.0)
 * on a mid-winter ski day (Feb 15, dayOfYear = 46 by default; negative lat auto-shifts to Jul 15).
 */
export function solarLightAt(latDeg: number, localHour: number, dayOfYear?: number): SolarLightState {
  const doy = dayOfYear ?? (latDeg >= 0 ? 46 : 196); // Mid-Feb in N hemisphere, mid-Jul in S hemisphere
  const decl = 23.44 * DEG * Math.sin(((2 * Math.PI) / 365) * (doy - 81));
  const lat = Math.max(-75, Math.min(75, latDeg)) * DEG;
  const hourAngle = (localHour - 12) * 15 * DEG; // negative morning (East), positive afternoon (West)

  const sinEl = Math.sin(lat) * Math.sin(decl) + Math.cos(lat) * Math.cos(decl) * Math.cos(hourAngle);
  const rawEl = Math.asin(Math.max(-1, Math.min(1, sinEl)));
  // Keep a small grazing elevation floor so twilight scrubbing still casts crisp alpine shadows
  const el = Math.max(4 * DEG, rawEl);

  const cosAz = (Math.sin(decl) - Math.sin(lat) * Math.sin(rawEl)) / (Math.cos(lat) * Math.cos(rawEl) || 1e-6);
  let az = Math.acos(Math.max(-1, Math.min(1, cosAz)));
  if (hourAngle > 0) az = 2 * Math.PI - az; // afternoon -> West

  // Scene vector: +x = East (sin az), +y = Up (sin el), -z = North (-cos az)
  const sx = Math.cos(el) * Math.sin(az);
  const sy = Math.sin(el);
  const sz = -Math.cos(el) * Math.cos(az);

  const elDeg = rawEl * RAD;
  const low = Math.max(0, Math.min(1, (elDeg - 3) / 24)); // 0 = dawn/dusk, 1 = high winter sun
  const isAfternoon = localHour >= 12;

  const mixHex = (a: string, b: string, t: number) => {
    const parse = (h: string) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
    const [r1, g1, b1] = parse(a);
    const [r2, g2, b2] = parse(b);
    const r = Math.round(r1 + (r2 - r1) * t);
    const g = Math.round(g1 + (g2 - g1) * t);
    const bl = Math.round(b1 + (b2 - b1) * t);
    return `#${((1 << 24) | (r << 16) | (g << 8) | bl).toString(16).slice(1)}`;
  };

  // Dawn leans rose-violet alpenglow; dusk leans warm amber-gold
  const lowZenith = isAfternoon ? "#2b4d8a" : "#2e2c64";
  const lowMid = isAfternoon ? "#c99882" : "#b87da0";
  const lowHorizon = isAfternoon ? "#fbd5a5" : "#f7beae";
  const lowSun = isAfternoon ? "#ffa95e" : "#ff9678";
  const lowFog = isAfternoon ? "#ebd3bb" : "#e3cad1";

  return {
    sunDir: [sx, sy, sz],
    elevationDeg: Math.round(elDeg * 10) / 10,
    azimuthDeg: Math.round(az * RAD * 10) / 10,
    zenith: mixHex(lowZenith, "#1c5eb8", low),
    mid: mixHex(lowMid, "#7eb8e8", low),
    horizon: mixHex(lowHorizon, "#e8f2fc", low),
    fog: mixHex(lowFog, "#d9e7f5", low),
    sunColor: mixHex(lowSun, "#fff5e4", low),
    sunIntensity: 2.3 + 0.55 * low,
    hemiSky: mixHex(isAfternoon ? "#a8b4d8" : "#b292d4", "#8ec5f8", low),
    hemiGround: mixHex("#44426e", "#5b77a8", low),
    hemiIntensity: 0.85 + 0.12 * low,
    exposure: 1.02 + 0.04 * low,
  };
}

/** Formats a fractional hour (e.g. 13.5) as "1:30 PM". */
export function formatSolarHour(hour: number): string {
  const totalMin = Math.round(hour * 60);
  const h24 = Math.floor(totalMin / 60) % 24;
  const m = totalMin % 60;
  const ampm = h24 >= 12 ? "PM" : "AM";
  const h12 = h24 % 12 || 12;
  return `${h12}:${String(m).padStart(2, "0")} ${ampm}`;
}

/** Converts a horizontal downhill vector (dx East, dz South) into an 8-point compass aspect. */
export function aspectFromVector(dx: number, dz: number): AspectCompass {
  // Azimuth 0 = North (-z), 90 = East (+x), 180 = South (+z), 270 = West (-x)
  const azDeg = ((Math.atan2(dx, -dz) * RAD) % 360 + 360) % 360;
  return COMPASS[Math.round(azDeg / 45) % 8];
}

export interface PolylineTerrainStats {
  /** Steepest sustained pitch (in degrees) along the line, measured in true physical meters. */
  maxPitchDeg: number;
  /** Length-weighted average pitch in degrees. */
  avgPitchDeg: number;
  /** Total vertical drop in physical meters. */
  verticalDropM: number;
  /** Horizontal length in meters. */
  lengthM: number;
  /** Dominant facing compass direction of the fall line. */
  aspect: AspectCompass;
  /** Share of horizontal length in the 27°–45° avalanche terrain band (0..1). */
  avalancheTerrainPct: number;
  /** Share of horizontal length flatter than 8° (0..1), used by the snowboarder "No-Flats" filter. */
  flatPct: number;
}

/**
 * Extracts real-world LiDAR slope pitch, aspect, vertical drop, avalanche exposure, and flat-section
 * share from a 2D scene-space polyline `[x, z][]` sampled against `terrain.elevationAt` (physical meters).
 */
export function analyzePolylineTerrain(path: readonly [number, number][], terrain: Pick<Terrain, "elevationAt">): PolylineTerrainStats {
  if (path.length < 2) {
    return { maxPitchDeg: 0, avgPitchDeg: 0, verticalDropM: 0, lengthM: 0, aspect: "N", avalancheTerrainPct: 0, flatPct: 1 };
  }

  let lengthM = 0;
  let dropM = 0;
  let weightedPitch = 0;
  let maxPitchDeg = 0;
  let avyLen = 0;
  let flatLen = 0;
  let sumDx = 0;
  let sumDz = 0;

  // Sample in ~25m chunks so single-cell DEM noise doesn't inflate max pitch
  const eles = path.map(([x, z]) => terrain.elevationAt(x, z));
  let segStart = 0;
  let segDist = 0;

  for (let i = 1; i < path.length; i++) {
    const dx = path[i][0] - path[i - 1][0];
    const dz = path[i][1] - path[i - 1][1];
    const d = Math.hypot(dx, dz);
    if (d < 0.5) continue;
    const dEle = eles[i - 1] - eles[i]; // positive when descending
    lengthM += d;
    if (dEle > 0) {
      dropM += dEle;
      sumDx += dx;
      sumDz += dz;
    } else if (dEle < 0) {
      // If polyline is digitized uphill, flip direction for aspect
      sumDx -= dx;
      sumDz -= dz;
    }

    segDist += d;
    if (segDist >= 24 || i === path.length - 1) {
      const spanDrop = Math.abs(eles[segStart] - eles[i]);
      const pitchDeg = Math.atan2(spanDrop, segDist) * RAD;
      if (pitchDeg > maxPitchDeg) maxPitchDeg = pitchDeg;
      weightedPitch += pitchDeg * segDist;
      if (pitchDeg >= 27 && pitchDeg <= 45) avyLen += segDist;
      if (pitchDeg < 8) flatLen += segDist;
      segStart = i;
      segDist = 0;
    }
  }

  const totalVertical = Math.max(dropM, Math.abs(eles[0] - eles[eles.length - 1]));
  return {
    maxPitchDeg: Math.round(Math.min(75, maxPitchDeg)),
    avgPitchDeg: lengthM > 0 ? Math.round(weightedPitch / lengthM) : 0,
    verticalDropM: Math.round(totalVertical),
    lengthM: Math.round(lengthM),
    aspect: Math.hypot(sumDx, sumDz) > 1 ? aspectFromVector(sumDx, sumDz) : "N",
    avalancheTerrainPct: lengthM > 0 ? Math.round((avyLen / lengthM) * 100) / 100 : 0,
    flatPct: lengthM > 0 ? Math.round((flatLen / lengthM) * 100) / 100 : 1,
  };
}

/** Whether a given compass aspect is in direct winter sun at `localHour` (for Next-Run & Sun recommendations). */
export function sunExposureForAspect(aspect: AspectCompass, localHour: number): "sunny" | "partial" | "shaded" {
  // Northern Hemisphere winter sun sweeps SE (9am) -> S (12pm) -> SW (3pm)
  const sunAngles: Record<AspectCompass, number> = { N: 0, NE: 45, E: 90, SE: 135, S: 180, SW: 225, W: 270, NW: 315 };
  const sunAz = 180 + (localHour - 12) * 15; // ~135° at 9am, 180° at noon, 225° at 3pm
  const diff = Math.abs((((sunAngles[aspect] - sunAz) % 360) + 540) % 360 - 180);
  if (diff <= 55) return "sunny";
  if (diff <= 105) return "partial";
  return "shaded";
}
