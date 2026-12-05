import { describe, expect, it } from "vitest";
import { analyzeTourWaypoints, tourToGpx, type TourWaypoint } from "./tourPlanner";

describe("3D Backcountry Tour Planner", () => {
  it("computes gain, drop, pitch, avalanche exposure, and exports valid GPX 1.1", () => {
    // Simple north-south ridge: climbs from z=0 (2400m) to z=-200 (2520m, ~31°), then drops to z=-400 (2380m, ~35°)
    const terrain = {
      toXZ: (lon: number, lat: number): [number, number] => [lon * 1000, -lat * 1000],
      elevationAt: (_x: number, z: number) => (z >= -200 ? 2400 + (-z) * 0.6 : 2520 - (-z - 200) * 0.7),
    };
    const wps: TourWaypoint[] = [
      [0, 0, 2400],
      [0, 0.2, 2520],
      [0, 0.4, 2380],
    ];
    const res = analyzeTourWaypoints(wps, terrain);
    expect(res.distanceM).toBeCloseTo(400, -1);
    expect(res.gainM).toBeCloseTo(120, -1);
    expect(res.dropM).toBeCloseTo(140, -1);
    expect(res.maxPitchDeg).toBeGreaterThanOrEqual(33);
    expect(res.avyExposurePct).toBeGreaterThan(0.8);
    expect(res.profile.length).toBeGreaterThan(5);

    const gpx = tourToGpx("Dawn Patrol Ridge", wps);
    expect(gpx).toContain("<gpx version=\"1.1\"");
    expect(gpx).toContain("<name>Dawn Patrol Ridge</name>");
    expect(gpx).toContain("<trkpt lat=\"0.200000\" lon=\"0.000000\">");
  });
});
