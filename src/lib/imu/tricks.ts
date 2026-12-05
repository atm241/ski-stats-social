/**
 * Zero-hardware Phone/Watch IMU Jump, Airtime, Spin & Carve Flow detector.
 * Dependency-free so both the Next.js web app and Expo mobile app (@shared/imu/tricks)
 * run the exact same physics pipeline.
 */

export interface ImuSample {
  /** Timestamp in epoch ms */
  tMs: number;
  /** Accelerometer in G (resting upright ≈ 1.0 G magnitude) */
  ax: number;
  ay: number;
  az: number;
  /** Gyroscope angular velocity in rad/s */
  gx: number;
  gy: number;
  gz: number;
  /** Latest GPS position & speed */
  lat: number;
  lon: number;
  speedMps: number;
}

export interface MeasuredTrick {
  /** Seconds since day/track start (t0) */
  tSec: number;
  lat: number;
  lon: number;
  /** Freefall airtime in seconds */
  airtimeS: number;
  /** Estimated peak air height above takeoff/landing line in meters */
  airHeightM: number;
  /** Integrated spin snapped to nearest 180° increment when clean */
  spinDeg: number;
  /** Peak landing impact in G-forces */
  landingG: number;
  /** Human-readable callout, e.g. "360 · 0.9s air" */
  label: string;
}

export interface CarveSummary {
  /** Peak sustained carving turn G-force (outside impacts) */
  maxTurnG: number;
  /** Carve flow score 0..100 */
  carveScore: number;
}

const G_MPS2 = 9.80665;
const FREEFALL_G = 0.42;
const LANDING_G = 1.65;
const MIN_SPEED_MPS = 3.5; // only arm while actively skiing downhill
const MIN_AIRTIME_S = 0.35;
const MAX_AIRTIME_S = 3.5;
const RAD_TO_DEG = 180 / Math.PI;

/** Snaps integrated rotation degrees to clean ski/board spin labels (0, 180, 360, 540, 720...). */
export function snapSpinDegrees(rawDeg: number): number {
  const abs = Math.abs(rawDeg);
  if (abs < 125) return 0;
  const snapped = Math.round(abs / 180) * 180;
  return Math.min(1440, snapped);
}

export function formatTrickLabel(spinDeg: number, airtimeS: number): string {
  const air = `${airtimeS.toFixed(1)}s air`;
  if (spinDeg >= 180) return `${spinDeg} · ${air}`;
  return airtimeS >= 0.9 ? `Big air · ${air}` : `Air · ${air}`;
}

/** Validates & sanitizes incoming `MeasuredTrick[]` JSON payloads on the server. */
export function sanitizeMeasuredTricks(raw: unknown): MeasuredTrick[] {
  if (!Array.isArray(raw)) return [];
  const out: MeasuredTrick[] = [];
  for (const item of raw.slice(0, 200)) {
    if (!item || typeof item !== "object") continue;
    const t = item as Record<string, unknown>;
    const tSec = Number(t.tSec);
    const lat = Number(t.lat);
    const lon = Number(t.lon);
    const airtimeS = Number(t.airtimeS);
    const spinDeg = Number(t.spinDeg);
    const landingG = Number(t.landingG);
    if (!Number.isFinite(tSec) || !Number.isFinite(lat) || !Number.isFinite(lon) || !Number.isFinite(airtimeS)) continue;
    if (airtimeS < MIN_AIRTIME_S || airtimeS > MAX_AIRTIME_S) continue;
    const cleanSpin = Number.isFinite(spinDeg) ? Math.max(0, Math.min(1440, Math.round(spinDeg))) : 0;
    const airHeightM = Math.round(0.5 * G_MPS2 * (airtimeS / 2) ** 2 * 10) / 10;
    const cleanG = Number.isFinite(landingG) ? Math.max(1, Math.min(12, Math.round(landingG * 10) / 10)) : 2.0;
    out.push({
      tSec: Math.max(0, Math.round(tSec * 10) / 10),
      lat,
      lon,
      airtimeS: Math.round(airtimeS * 100) / 100,
      airHeightM,
      spinDeg: cleanSpin,
      landingG: cleanG,
      label: typeof t.label === "string" && t.label.trim() ? t.label.trim().slice(0, 60) : formatTrickLabel(cleanSpin, airtimeS),
    });
  }
  return out.sort((a, b) => a.tSec - b.tSec);
}

/**
 * Stateful real-time IMU detector: feed accelerometer + gyroscope + GPS samples during downhill runs
 * to emit measured jumps/spins and track sustained carving G-force.
 */
export function createImuTrickDetector(trackStartMs: number) {
  let inAir = false;
  let takeoffMs = 0;
  let takeoffLat = 0;
  let takeoffLon = 0;
  let prevMs = 0;
  let spinRad = 0;
  let peakLandingG = 0;
  let landingPendingUntil = 0;
  let pendingTrick: MeasuredTrick | null = null;
  let maxTurnG = 1.0;
  let turnSamples = 0;
  let highGCarveSamples = 0;
  const emitted: MeasuredTrick[] = [];

  return {
    push(s: ImuSample): MeasuredTrick | null {
      const dtS = prevMs > 0 ? Math.min(0.2, Math.max(0, (s.tMs - prevMs) / 1000)) : 0;
      prevMs = s.tMs;
      const aMag = Math.hypot(s.ax, s.ay, s.az);

      // Finalize a landed trick once the 150ms impact peak window closes
      if (pendingTrick && s.tMs <= landingPendingUntil) {
        if (aMag > peakLandingG) {
          peakLandingG = aMag;
          pendingTrick.landingG = Math.round(peakLandingG * 10) / 10;
        }
        return null;
      }
      if (pendingTrick && s.tMs > landingPendingUntil) {
        const done = pendingTrick;
        pendingTrick = null;
        emitted.push(done);
        return done;
      }

      if (!inAir) {
        // Track carving turn G-force while moving downhill on snow
        if (s.speedMps >= MIN_SPEED_MPS && aMag >= 1.05 && aMag <= 3.2) {
          turnSamples++;
          if (aMag >= 1.35) highGCarveSamples++;
          if (aMag > maxTurnG) maxTurnG = aMag;
        }
        // Detect freefall takeoff
        if (s.speedMps >= MIN_SPEED_MPS && aMag < FREEFALL_G) {
          inAir = true;
          takeoffMs = s.tMs;
          takeoffLat = s.lat;
          takeoffLon = s.lon;
          spinRad = 0;
          peakLandingG = 1.0;
        }
        return null;
      }

      // While airborne: integrate angular rate
      const omega = Math.hypot(s.gx, s.gy, s.gz);
      spinRad += omega * dtS;
      const elapsedS = (s.tMs - takeoffMs) / 1000;

      // Timeout if sensor stayed weightless impossibly long
      if (elapsedS > MAX_AIRTIME_S) {
        inAir = false;
        return null;
      }

      // Landing impact detected!
      if (aMag >= LANDING_G || (elapsedS >= MIN_AIRTIME_S && aMag >= 1.15)) {
        inAir = false;
        if (elapsedS >= MIN_AIRTIME_S) {
          const spinDeg = snapSpinDegrees(spinRad * RAD_TO_DEG);
          const airtimeS = Math.round(elapsedS * 100) / 100;
          const airHeightM = Math.round(0.5 * G_MPS2 * (airtimeS / 2) ** 2 * 10) / 10;
          peakLandingG = Math.max(1.2, aMag);
          pendingTrick = {
            tSec: Math.max(0, Math.round(((takeoffMs - trackStartMs) / 1000) * 10) / 10),
            lat: takeoffLat,
            lon: takeoffLon,
            airtimeS,
            airHeightM,
            spinDeg,
            landingG: Math.round(peakLandingG * 10) / 10,
            label: formatTrickLabel(spinDeg, airtimeS),
          };
          landingPendingUntil = s.tMs + 150;
        }
      }
      return null;
    },
    flush(): MeasuredTrick[] {
      if (pendingTrick) {
        emitted.push(pendingTrick);
        pendingTrick = null;
      }
      return [...emitted];
    },
    carveSummary(): CarveSummary {
      const ratio = turnSamples > 20 ? highGCarveSamples / turnSamples : 0;
      const carveScore = Math.min(100, Math.round(ratio * 140 + Math.max(0, maxTurnG - 1.1) * 35));
      return { maxTurnG: Math.round(maxTurnG * 10) / 10, carveScore };
    },
  };
}
