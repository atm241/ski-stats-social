import { describe, expect, it } from "vitest";
import { createTerrain } from "../mountain/terrain";
import { parkCityData, parkCityDay } from "../test/fixtures";
import { analyzeDay } from "./analyze";
import { levelToGround } from "./level";
import type { TrackPoint } from "./types";

const data = parkCityData();
const terrain = createTerrain(data);
const [west, south, east, north] = data.bbox;
const ground = (lat: number, lon: number) => (lon < west || lon > east || lat < south || lat > north ? null : terrain.elevationAt(...terrain.toXZ(lon, lat)));

const { points } = parkCityDay();
const real = analyzeDay(points);
/** Everything after `share` of the day is recorded `offsetM` too high, following a pause of `pauseS`. */
const shifted = (share: number, offsetM: number, pauseS: number): TrackPoint[] => {
  const cut = Math.floor(points.length * share);
  return points.map((p, i) => (i < cut ? p : { ...p, t: p.t + pauseS * 1000, ele: p.ele + offsetM }));
};

describe("levelToGround", () => {
  it("leaves a good recording alone", () => {
    expect(levelToGround(points, ground)).toBeNull();
  });

  it.each([
    ["too high after a long pause", 0.5, 489, 2 * 3600],
    ["too low after a long pause", 0.5, -300, 2 * 3600],
    ["too high after a short pause", 0.4, 489, 40],
  ])("corrects altitude %s", (_, share, offset, pause) => {
    const broken = shifted(share, offset, pause);
    const fixed = analyzeDay(levelToGround(broken, ground)!);
    if (offset > 0) expect(analyzeDay(broken).peakEleM).toBeGreaterThan(real.peakEleM + 200);
    expect(Math.abs(fixed.peakEleM - real.peakEleM)).toBeLessThan(25);
    expect(Math.abs(fixed.verticalM - real.verticalM)).toBeLessThan(real.verticalM * 0.05);
  });

  it("keeps a real high point above the lifts", () => {
    // Hiking the highest ground on the map, well above where this day's lifts go
    let top: [number, number] = [0, 0];
    let best = -Infinity;
    for (let i = 5; i < 95; i++) {
      for (let j = 5; j < 95; j++) {
        const at: [number, number] = [south + ((north - south) * i) / 100, west + ((east - west) * j) / 100];
        const h = ground(...at)!;
        if (h > best) [best, top] = [h, at];
      }
    }
    const t = points.at(-1)!.t + 3600_000;
    const hike = Array.from({ length: 300 }, (_, i) => {
      const lat = top[0] - ((300 - i) / 300) * 0.004;
      return { t: t + i * 5000, lat, lon: top[1], ele: ground(lat, top[1])! + 5 };
    });
    expect(best).toBeGreaterThan(real.peakEleM + 30);
    expect(levelToGround([...points, ...hike], ground)).toBeNull();
  });

  it("ignores one bad indoor fix", () => {
    const i = points.length >> 1;
    expect(levelToGround(points.map((p, k) => (k === i ? { ...p, ele: p.ele - 2204 } : p)), ground)).toBeNull();
  });

  it("does nothing away from the map", () => {
    expect(levelToGround(shifted(0.5, 489, 7200), () => null)).toBeNull();
  });
});
