import { describe, expect, it } from "vitest";
import type { MountainData } from "./mountain/types";
import { projectOnMountain } from "./radarProjection";

const MOCK_MT: MountainData = {
  slug: "test-mt",
  name: "Test Peak",
  attribution: "test",
  bbox: [-111.6, 40.6, -111.5, 40.7],
  grid: {
    cols: 2,
    rows: 2,
    widthM: 8000,
    depthM: 11000,
    cellM: 8000,
    // north (row 0) = 3200m, south (row 1) = 2400m
    heights: [3200, 3200, 2400, 2400],
  },
  runs: [
    {
      id: 1,
      name: "McConkey's Bowl",
      difficulty: "expert",
      coords: [
        [-111.55, 40.69],
        [-111.55, 40.61],
      ],
    },
  ],
  lifts: [
    {
      id: 2,
      name: "Town Lift",
      type: "chair_lift",
      coords: [
        [-111.52, 40.61],
        [-111.52, 40.69],
      ],
    },
  ],
  peaks: [{ name: "Jupiter Peak", ele: 3200, coord: [-111.58, 40.68] }],
};

describe("Semantic Crew Radar projection", () => {
  it("reports trail-% progress and ETA along a named downhill run", () => {
    // 70% down from 40.69 to 40.61 -> lat = 40.634
    const res = projectOnMountain(MOCK_MT, 40.634, -111.55, 11);
    expect(res.onLift).toBe(false);
    expect(res.trailName).toBe("McConkey's Bowl");
    expect(res.progressPct).toBeGreaterThanOrEqual(68);
    expect(res.progressPct).toBeLessThanOrEqual(72);
    expect(res.statusText).toContain("down McConkey's Bowl");
    expect(res.etaMin).toBeGreaterThanOrEqual(1);
  });

  it("recognizes chairlift ascent when close to lift cable at lift speeds", () => {
    // 50% up Town Lift from 40.61 to 40.69 -> lat = 40.65
    const res = projectOnMountain(MOCK_MT, 40.65, -111.52, 4.2);
    expect(res.onLift).toBe(true);
    expect(res.trailName).toBe("Town Lift");
    expect(res.progressPct).toBe(50);
    expect(res.statusText).toContain("Riding Town Lift");
  });
});
