import { describe, expect, it } from "vitest";
import type { StoredTrack } from "@/lib/analysis/process";
import type { Segment } from "@/lib/analysis/types";
import { dayMap, smallMapUrl } from "./maps";
import MAPS from "./maps.json";

const [west, south, east, north] = MAPS["park-city"].bbox;
const at = (fx: number, fy: number): [number, number] => [south + (north - south) * fy, west + (east - west) * fx];
const track = {
  t0: 0,
  pts: [0, 1, 2, 3].map((i) => [i * 10, ...at(0.4 + i * 0.02, 0.6 - i * 0.05), 2500 - i * 50, 10]),
} as unknown as StoredTrack;
const segment = (kind: string, startT: number, endT: number) => ({ kind, startT, endT }) as unknown as Segment;

describe("dayMap", () => {
  it("frames the whole track on the mountain's map", () => {
    const map = dayMap(track, [segment("lift", 0, 10_000), segment("run", 10_000, 30_000)], "park-city")!;
    const [x, y, w, h] = map.view;
    expect(map.lifts).toMatch(/^M/);
    const points = [...map.runs.matchAll(/(-?[\d.]+)[ ,](-?[\d.]+)/g)].map((m) => [Number(m[1]), Number(m[2])]);
    expect(points.length).toBeGreaterThan(1);
    for (const [px, py] of points) {
      expect(px).toBeGreaterThanOrEqual(x);
      expect(px).toBeLessThanOrEqual(x + w);
      expect(py).toBeGreaterThanOrEqual(y);
      expect(py).toBeLessThanOrEqual(y + h);
    }
  });

  it("gives nothing without a map or a track", () => {
    expect(dayMap(track, [segment("run", 0, 30_000)], "nowhere")).toBeNull();
    expect(dayMap(track, [], "park-city")).toBeNull();
    expect(smallMapUrl("nowhere")).toBeNull();
  });
});
