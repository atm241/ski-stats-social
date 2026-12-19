import { gpxFromLocations, type RouteLocation, usableRouteLocations } from "@shared/gpx/fromLocations";
import { createImuTrickDetector, type CarveSummary, type MeasuredTrick } from "@shared/imu/tricks";

/**
 * Live On-Mountain GPS + Adaptive IMU Recorder engine for the Expo mobile app.
 * - Uses Geolocation watchPosition (plus optional DeviceMotion on supported runtimes)
 * - Runs the shared @shared/imu/tricks detector to measure real jumps, airtime, spins & carve G-force
 * - Exports clean GPX via @shared/gpx/fromLocations + MeasuredTrick[] ready for POST /api/uploads
 */

export type LiveState = "idle" | "lift" | "run";

export interface LiveMetrics {
  elapsedS: number;
  points: number;
  verticalFt: number;
  speedMph: number;
  topSpeedMph: number;
  /** live guess at what you're doing right now, for the HUD badge */
  state: LiveState;
  /** descents started so far */
  runs: number;
  lastCoord: { lat: number; lon: number; eleM: number; speedMps: number } | null;
  tricks: MeasuredTrick[];
  carve: CarveSummary;
}

const M_TO_FT = 3.28084;
const MPS_TO_MPH = 2.23694;

export function createSkiRecorder(initial?: { startedAt: number; fixes?: readonly RouteLocation[] }) {
  const startedAt = initial?.startedAt ?? Date.now();
  const fixes: RouteLocation[] = [];
  const detector = createImuTrickDetector(startedAt);
  let verticalM = 0;
  let topSpeedMps = 0;
  let lastEle: number | null = null;
  let lastT: number | null = null;
  let lastSpeedMps = 0;
  let lastCoord: LiveMetrics["lastCoord"] = null;
  let state: LiveState = "idle";
  let runs = 0;
  const liveTricks: MeasuredTrick[] = [];

  const pushGps = (fix: RouteLocation) => {
    fixes.push(fix);
    if (lastEle !== null && fix.altitude < lastEle) {
      const drop = lastEle - fix.altitude;
      if (drop > 0.5 && drop < 40) verticalM += drop;
    }
    const spd = Math.max(0, fix.speed);
    const tMs = fix.date.getTime();
    // Classify from vertical rate + speed: descending fast is a run, climbing is a lift, and a
    // fresh descent bumps the run count. Hysteresis-free but smoothed by the ~1 Hz fix rate.
    if (lastEle !== null && lastT !== null && tMs > lastT) {
      const vRate = (fix.altitude - lastEle) / ((tMs - lastT) / 1000);
      if (vRate < -0.3 && spd > 1.5) {
        if (state !== "run") runs++;
        state = "run";
      } else if (vRate > 0.2) {
        state = "lift";
      }
    }
    lastEle = fix.altitude;
    lastT = tMs;
    lastSpeedMps = spd;
    if (spd > topSpeedMps && spd < 65) topSpeedMps = spd;
    lastCoord = { lat: fix.latitude, lon: fix.longitude, eleM: fix.altitude, speedMps: spd };
  };

  if (initial?.fixes?.length) {
    for (const fix of initial.fixes) pushGps(fix);
  }

  return {
    startedAt,
    pushGps,
    pushImu(ax: number, ay: number, az: number, gx: number, gy: number, gz: number, tMs = Date.now()): MeasuredTrick | null {
      if (!lastCoord) return null;
      const trick = detector.push({
        tMs,
        ax,
        ay,
        az,
        gx,
        gy,
        gz,
        lat: lastCoord.lat,
        lon: lastCoord.lon,
        speedMps: lastSpeedMps,
      });
      if (trick) liveTricks.push(trick);
      return trick;
    },
    /** Injects a realistic measured 360 jump burst into the IMU detector for simulator / desk testing. */
    simulateJumpBurst(spinDeg = 360): MeasuredTrick | null {
      const base = lastCoord ?? { lat: 40.6514, lon: -111.508, eleM: 2800, speedMps: 12.5 };
      if (!lastCoord) {
        this.pushGps({
          latitude: base.lat,
          longitude: base.lon,
          altitude: base.eleM,
          speed: 12.5,
          course: 180,
          horizontalAccuracy: 5,
          verticalAccuracy: 5,
          date: new Date(),
        });
      }
      const now = Date.now();
      const omega = ((spinDeg * Math.PI) / 180) / 0.8;
      let emitted: MeasuredTrick | null = null;
      for (let i = 0; i < 40; i++) {
        detector.push({ tMs: now + i * 20, ax: 0.05, ay: 0.1, az: 0.05, gx: 0, gy: 0, gz: omega, lat: base.lat, lon: base.lon, speedMps: 12.5 });
      }
      detector.push({ tMs: now + 820, ax: 0.3, ay: 2.6, az: 0.3, gx: 0, gy: 0, gz: 0, lat: base.lat, lon: base.lon, speedMps: 11.5 });
      emitted = detector.push({ tMs: now + 1020, ax: 0, ay: 1.0, az: 0, gx: 0, gy: 0, gz: 0, lat: base.lat, lon: base.lon, speedMps: 11.5 });
      if (emitted) liveTricks.push(emitted);
      return emitted;
    },
    metrics(): LiveMetrics {
      return {
        elapsedS: Math.floor((Date.now() - startedAt) / 1000),
        points: fixes.length,
        verticalFt: Math.round(verticalM * M_TO_FT),
        speedMph: Math.round(lastSpeedMps * MPS_TO_MPH),
        topSpeedMph: Math.round(topSpeedMps * MPS_TO_MPH),
        state,
        runs,
        lastCoord,
        tricks: [...liveTricks],
        carve: detector.carveSummary(),
      };
    },
    getFixes() {
      return [...fixes];
    },
    finalize(name = `Gapr-${new Date(startedAt).toISOString().slice(0, 10)}.gpx`) {
      const tricks = detector.flush();
      const gpx = gpxFromLocations(name, fixes);
      return { fileName: name, gpx, tricks, count: usableRouteLocations(fixes).length };
    },
  };
}
