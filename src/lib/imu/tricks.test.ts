import { describe, expect, it } from "vitest";
import { createImuTrickDetector, sanitizeMeasuredTricks, snapSpinDegrees } from "./tricks";

describe("IMU Jump, Spin & Carve Detector", () => {
  it("detects a 360 jump from 50Hz freefall + yaw gyro + landing impact", () => {
    const t0 = 1_700_000_000_000;
    const det = createImuTrickDetector(t0);
    const dt = 20; // 50Hz

    // 0.5s approach carving at 12 m/s, 1.4G
    for (let i = 0; i < 25; i++) {
      det.push({ tMs: t0 + i * dt, ax: 0.9, ay: 1.0, az: 0.3, gx: 0, gy: 0, gz: 0, lat: 40.65, lon: -111.51, speedMps: 12 });
    }
    // 0.8s freefall (~0.15G) spinning at ~7.85 rad/s (360° over 0.8s)
    const takeoff = t0 + 500;
    for (let i = 0; i < 40; i++) {
      det.push({ tMs: takeoff + i * dt, ax: 0.05, ay: 0.1, az: 0.05, gx: 0, gy: 0, gz: 7.85, lat: 40.65, lon: -111.51, speedMps: 12 });
    }
    // Landing impact spike (2.6G) + settle
    const land = takeoff + 800;
    det.push({ tMs: land, ax: 0.4, ay: 2.5, az: 0.4, gx: 0, gy: 0, gz: 0.2, lat: 40.65, lon: -111.51, speedMps: 11 });
    det.push({ tMs: land + 40, ax: 0.2, ay: 2.8, az: 0.2, gx: 0, gy: 0, gz: 0, lat: 40.65, lon: -111.51, speedMps: 11 });
    det.push({ tMs: land + 200, ax: 0, ay: 1.0, az: 0, gx: 0, gy: 0, gz: 0, lat: 40.65, lon: -111.51, speedMps: 11 });

    const tricks = det.flush();
    expect(tricks).toHaveLength(1);
    expect(tricks[0].spinDeg).toBe(360);
    expect(tricks[0].airtimeS).toBeCloseTo(0.8, 1);
    expect(tricks[0].landingG).toBeGreaterThanOrEqual(2.5);
    expect(tricks[0].label).toContain("360");
    expect(det.carveSummary().maxTurnG).toBeGreaterThan(1.3);
  });

  it("ignores stationary bumps or short hops under 0.35s", () => {
    const t0 = 1_700_000_000_000;
    const det = createImuTrickDetector(t0);
    // Low speed (standing in lift line) -> never arms
    det.push({ tMs: t0, ax: 0.1, ay: 0.1, az: 0.1, gx: 0, gy: 0, gz: 5, lat: 40.65, lon: -111.51, speedMps: 0.5 });
    det.push({ tMs: t0 + 600, ax: 0, ay: 2.5, az: 0, gx: 0, gy: 0, gz: 0, lat: 40.65, lon: -111.51, speedMps: 0.5 });
    expect(det.flush()).toHaveLength(0);
    expect(snapSpinDegrees(80)).toBe(0);
    expect(snapSpinDegrees(520)).toBe(540);
  });

  it("sanitizes measured tricks payloads safely", () => {
    const clean = sanitizeMeasuredTricks([
      { tSec: 120.4, lat: 40.65, lon: -111.5, airtimeS: 0.85, spinDeg: 360, landingG: 2.4 },
      { tSec: 10, lat: 40.65, lon: -111.5, airtimeS: 0.1, spinDeg: 0, landingG: 1.5 }, // too short, dropped
    ]);
    expect(clean).toHaveLength(1);
    expect(clean[0].airHeightM).toBeGreaterThan(0.5);
  });
});
