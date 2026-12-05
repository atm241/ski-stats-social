import { describe, expect, it } from "vitest";
import { analyzePolylineTerrain, aspectFromVector, formatSolarHour, solarLightAt, sunExposureForAspect } from "./solar";

describe("solar geometry & LiDAR terrain analysis", () => {
  it("sweeps sun from East (morning) through South (solar noon) to West (afternoon) in Northern Hemisphere", () => {
    const morning = solarLightAt(40.65, 9);
    const noon = solarLightAt(40.65, 12);
    const afternoon = solarLightAt(40.65, 15);
    expect(morning.sunDir[0]).toBeGreaterThan(0); // +x = East
    expect(Math.abs(noon.sunDir[0])).toBeLessThan(0.05);
    expect(noon.sunDir[2]).toBeGreaterThan(0); // +z = South
    expect(afternoon.sunDir[0]).toBeLessThan(0); // -x = West
    expect(noon.elevationDeg).toBeGreaterThan(morning.elevationDeg);
    expect(noon.elevationDeg).toBeGreaterThan(afternoon.elevationDeg);
  });

  it("formats fractional hours cleanly", () => {
    expect(formatSolarHour(7)).toBe("7:00 AM");
    expect(formatSolarHour(12.5)).toBe("12:30 PM");
    expect(formatSolarHour(16.25)).toBe("4:15 PM");
  });

  it("computes true physical pitch, aspect, avalanche zone, and flat share along a polyline", () => {
    // North-facing slope (-z) dropping 1m per 1.4m horizontal (~35.5°)
    const terrain = {
      elevationAt: (_x: number, z: number) => 3000 + z * 0.714,
    };
    const path: [number, number][] = [
      [0, 0],
      [0, -30],
      [0, -60],
      [0, -90],
    ];
    const stats = analyzePolylineTerrain(path, terrain);
    expect(stats.aspect).toBe("N");
    expect(stats.maxPitchDeg).toBeGreaterThanOrEqual(34);
    expect(stats.maxPitchDeg).toBeLessThanOrEqual(37);
    expect(stats.avalancheTerrainPct).toBe(1);
    expect(stats.flatPct).toBe(0);
    expect(stats.verticalDropM).toBeGreaterThan(60);
  });

  it("maps compass vectors and sun exposure accurately", () => {
    expect(aspectFromVector(0, -10)).toBe("N");
    expect(aspectFromVector(10, 0)).toBe("E");
    expect(aspectFromVector(0, 10)).toBe("S");
    expect(aspectFromVector(-10, 0)).toBe("W");
    expect(sunExposureForAspect("SE", 9)).toBe("sunny");
    expect(sunExposureForAspect("N", 12)).toBe("shaded");
    expect(sunExposureForAspect("SW", 15)).toBe("sunny");
  });
});
