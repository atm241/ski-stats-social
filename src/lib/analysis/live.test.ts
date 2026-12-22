import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseGpx } from "../gpx/parse";
import { backcountryDay, passLapsDay, resortDay, rng } from "../sample/generate";
import { analyzeDay } from "./analyze";
import { createLiveDay } from "./live";
import type { TrackPoint } from "./types";

const start = new Date("2026-01-15T16:00:00Z");
const VAIL = { lat: 39.6061, lon: -106.355 };
const sample = (name: string) => parseGpx(readFileSync(`samples/${name}.gpx`, "utf8"));

/** One fix a second, the rate a phone records at, with altitude that wanders by about `noiseM`. */
function phoneRate(pts: TrackPoint[], noiseM: number): TrackPoint[] {
  const rand = rng(7);
  const out: TrackPoint[] = [];
  let drift = 0;
  for (let i = 1; i < pts.length; i++) {
    const [a, b] = [pts[i - 1], pts[i]];
    const steps = Math.min(30, Math.max(1, Math.round((b.t - a.t) / 1000)));
    for (let k = 0; k < steps; k++) {
      const u = k / steps;
      drift = drift * 0.9 + (rand() - 0.5) * noiseM;
      out.push({ t: a.t + u * (b.t - a.t), lat: a.lat + u * (b.lat - a.lat), lon: a.lon + u * (b.lon - a.lon), ele: a.ele + u * (b.ele - a.ele) + drift });
    }
  }
  return out;
}

const days: [string, () => TrackPoint[]][] = [
  ["a resort day", () => sample("vail-resort-day")],
  ["a backcountry tour", () => sample("teton-pass-tour")],
  ["pass laps with car rides between", () => sample("teton-pass-hitchhike-laps")],
  ["a phone recording with noisy altitude", () => phoneRate(sample("vail-resort-day"), 3)],
  ["a noisy phone recording of pass laps", () => phoneRate(sample("teton-pass-hitchhike-laps"), 3)],
  ["generated resort laps", () => resortDay({ ...VAIL, baseEle: 2500, topEle: 3000, laps: 12, start })],
  ["generated tour", () => backcountryDay({ lat: 43.4975, lon: -110.958, baseEle: 2100, laps: [{ gain: 450 }, { gain: 300 }, { gain: 350 }, { gain: 300 }], start })],
  ["generated car laps", () => passLapsDay({ lat: 43.4975, lon: -110.958, topEle: 2560, laps: 4, drop: 450, start, carSpeed: 13 })],
];

describe("live totals", () => {
  it.each(days)("end up where the saved day does: %s", (_, make) => {
    const pts = make();
    const live = createLiveDay();
    pts.forEach((p, i) => {
      live.push(p);
      if (i % 20 === 0) live.totals(); // about as often as the screen needs, and quicker to test
    });
    live.push({ ...pts.at(-1)!, t: pts.at(-1)!.t + 6000 }); // past the refresh interval, so the last points count
    const got = live.totals();
    const saved = analyzeDay(pts);
    expect(got.runs).toBe(saved.runCount);
    expect(Math.abs(got.verticalM - saved.verticalM)).toBeLessThan(saved.verticalM * 0.01);
    expect(Math.abs(got.distanceM - saved.distanceM)).toBeLessThan(saved.distanceM * 0.02);
    expect(got.maxSpeedMps).toBeCloseTo(saved.maxSpeedMps, 1);
  });

  it("lets go of finished laps instead of re-analysing the whole day", () => {
    const pts = resortDay({ ...VAIL, baseEle: 2500, topEle: 3000, laps: 12, start });
    const live = createLiveDay();
    pts.forEach((p, i) => {
      live.push(p);
      if (i % 20 === 0) live.totals(); // about as often as the screen needs, and quicker to test
    });
    expect(live.openPoints()).toBeLessThan(pts.length / 3);
  });

  it("stays at zero while standing around with drifting altitude", () => {
    const rand = rng(3);
    const live = createLiveDay();
    let ele = 2500;
    for (let i = 0; i < 1800; i++) {
      ele += (rand() - 0.5) * 2 + (2500 - ele) * 0.05;
      live.push({ t: start.getTime() + i * 1000, ...VAIL, ele });
      live.totals();
    }
    expect(live.totals()).toMatchObject({ verticalM: 0, runs: 0, state: "idle" });
  });

  it("knows a lift from a run while it's happening", () => {
    const pts = sample("vail-resort-day");
    const { segments } = analyzeDay(pts);
    const live = createLiveDay();
    const midway = (kind: string) => segments.filter((s) => s.kind === kind && s.endT - s.startT > 180_000).map((s) => (s.startT + s.endT) / 2);
    const [lift, run] = [midway("lift")[1], midway("run")[1]];
    const seen: string[] = [];
    let prev = 0;
    for (const p of pts) {
      live.push(p);
      const { state } = live.totals();
      if (prev < lift && p.t >= lift) seen.push(`lift:${state}`);
      if (prev < run && p.t >= run) seen.push(`run:${state}`);
      prev = p.t;
    }
    expect(seen.sort()).toEqual(["lift:lift", "run:run"]);
  });
});
