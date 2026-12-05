import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { processGpx } from "../analysis/process";
import { toGpx } from "../sample/generate";
import { plannedDay } from "../sample/plannedDay";
import { PLANS } from "../sample/plans";
import { buildDirectorCut, sampleDirectorCut } from "./director";
import { buildTimeline } from "./replay";
import { createTerrain } from "./terrain";
import type { MountainData } from "./types";

describe("director cut", () => {
  const plan = PLANS["park-city-jupiter-to-canyons"];
  const data = JSON.parse(readFileSync(`public/mountains/${plan.mountain}.json`, "utf8")) as MountainData;
  const day = processGpx(toGpx(plannedDay(data, { start: new Date("2026-03-13T16:00:00Z"), seed: 5, plan: plan.plan, endAt: plan.endAt }).points)).days[0];
  const tl = buildTimeline(day.track, day.stats.segments, createTerrain(data), data);

  it("picks up to 4 distinct chronological highlight runs with captions", () => {
    const cut = buildDirectorCut(tl, day.stats.segments);
    expect(cut.clips.length).toBeGreaterThanOrEqual(3);
    expect(cut.clips.length).toBeLessThanOrEqual(4);
    expect(cut.totalDurationS).toBe(cut.clips.length * 10);
    for (let i = 1; i < cut.clips.length; i++) {
      expect(cut.clips[i].segment).toBeGreaterThan(cut.clips[i - 1].segment);
      expect(cut.clips[i].fromP).toBeGreaterThanOrEqual(cut.clips[i - 1].toP);
    }
    expect(cut.clips.some((c) => c.caption.startsWith("Biggest drop"))).toBe(true);
  });

  it("maps reel time continuously across clips from start to finish", () => {
    const cut = buildDirectorCut(tl, day.stats.segments);
    const start = sampleDirectorCut(cut, 0);
    expect(start.clipIndex).toBe(0);
    expect(start.p).toBeCloseTo(cut.clips[0].fromP);
    const mid = sampleDirectorCut(cut, cut.clips[0].durationS + cut.clips[1].durationS * 0.5);
    expect(mid.clipIndex).toBe(1);
    expect(mid.clipFraction).toBeCloseTo(0.5);
    const end = sampleDirectorCut(cut, cut.totalDurationS + 5);
    expect(end.clipIndex).toBe(cut.clips.length - 1);
    expect(end.p).toBeCloseTo(cut.clips.at(-1)!.toP);
  });
});
