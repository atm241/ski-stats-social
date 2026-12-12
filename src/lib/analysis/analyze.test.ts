import { describe, expect, it } from "vitest";
import { parseGpx } from "../gpx/parse";
import { backcountryDay, passLapsDay, resortDay, rng, toGpx } from "../sample/generate";
import { seasonKey } from "../season";
import { analyzeDay } from "./analyze";
import { processGpx } from "./process";
import type { TrackPoint } from "./types";

const VAIL = { lat: 39.6061, lon: -106.355 };
const start = new Date("2026-01-15T16:00:00Z");

describe("analyzeDay", () => {
  it("counts lifts, runs and vertical on a resort day", () => {
    const day = analyzeDay(resortDay({ ...VAIL, baseEle: 2500, topEle: 3000, laps: 8, start }));
    expect(day.liftCount).toBe(8);
    expect(day.runCount).toBe(8);
    expect(day.verticalM).toBeGreaterThan(4000 * 0.95);
    expect(day.verticalM).toBeLessThan(4000 * 1.05);
    expect(day.uphillM).toBeLessThan(100);
    expect(day.kind).toBe("resort");
    expect(day.flags).toEqual([]);
  });

  it("keeps a run with a small uphill bump as one run", () => {
    const day = analyzeDay(resortDay({ ...VAIL, baseEle: 2500, topEle: 3000, laps: 4, start, bumpyRuns: true }));
    expect(day.runCount).toBe(4);
    expect(day.liftCount).toBe(4);
    // 500 m down per lap plus the 25 m re-descended after each bump
    expect(day.verticalM).toBeGreaterThan(2000 * 0.95);
    expect(day.verticalM).toBeLessThan(2100 * 1.05);
  });

  it("treats human-powered climbs as skinning, not lifts", () => {
    const day = analyzeDay(backcountryDay({ ...VAIL, baseEle: 3000, laps: [{ gain: 600 }, { gain: 400 }], start }));
    expect(day.liftCount).toBe(0);
    expect(day.runCount).toBe(2);
    expect(day.uphillM).toBeGreaterThan(1000 * 0.93);
    expect(day.verticalM).toBeGreaterThan(1000 * 0.93);
    expect(day.verticalM).toBeLessThan(1000 * 1.05);
    expect(day.kind).toBe("backcountry");
  });

  it("ignores driving down a mountain road", () => {
    const day = analyzeDay(resortDay({ ...VAIL, baseEle: 2500, topEle: 3000, laps: 3, start, drive: true }));
    expect(day.segments.some((s) => s.kind === "drive")).toBe(true);
    expect(day.runCount).toBe(3);
    expect(day.verticalM).toBeLessThan(1500 * 1.05);
  });

  it("counts a long, gentle gondola as a lift, not a car", () => {
    // e.g. Deer Valley's East Village Gondola: ~11% grade at full detachable speed
    const day = analyzeDay(resortDay({ ...VAIL, baseEle: 2000, topEle: 2280, laps: 3, start, liftGrade: 0.11, liftSpeed: 6 }));
    expect(day.liftCount).toBe(3);
    expect(day.segments.some((s) => s.kind === "drive")).toBe(false);
  });

  it("counts a nearly flat gondola as a lift, not a skin", () => {
    // e.g. Park City's Quicksilver Gondola: ~5% grade at 4.5 m/s, too slow a climb for a chair but far too fast for a skinner
    const day = analyzeDay(resortDay({ ...VAIL, baseEle: 2400, topEle: 2530, laps: 3, start, liftGrade: 0.055, liftSpeed: 4.5 }));
    expect(day.liftCount).toBe(3);
    expect(day.segments.some((s) => s.kind === "skin")).toBe(false);
  });

  it("flags implausible top speeds", () => {
    const day = analyzeDay(resortDay({ ...VAIL, baseEle: 2500, topEle: 3000, laps: 2, start, runSpeed: 50 }));
    expect(day.flags.length).toBeGreaterThan(0);
  });
});

describe("processGpx", () => {
  it("round-trips GPX and matches the resort", () => {
    const xml = toGpx(resortDay({ ...VAIL, baseEle: 2500, topEle: 3000, laps: 3, start }));
    expect(parseGpx(xml).length).toBeGreaterThan(1000);
    const { days } = processGpx(xml);
    expect(days).toHaveLength(1);
    expect(days[0].localDate).toBe("2026-01-15");
    expect(days[0].timezone).toBe("America/Denver");
    expect(days[0].seasonKey).toBe("2025-26");
    expect(days[0].resort?.name).toBe("Vail");
  });

  it("splits a multi-day export into separate days", () => {
    const d1 = resortDay({ ...VAIL, baseEle: 2500, topEle: 3000, laps: 2, start });
    const d2 = resortDay({ ...VAIL, baseEle: 2500, topEle: 3000, laps: 2, start: new Date("2026-01-16T16:00:00Z") });
    expect(processGpx(toGpx([...d1, ...d2])).days.map((d) => d.localDate)).toEqual(["2026-01-15", "2026-01-16"]);
  });

  it("rejects files without timestamps", () => {
    expect(() => parseGpx(`<gpx><trk><trkseg><trkpt lat="1" lon="2"><ele>3</ele></trkpt></trkseg></trk></gpx>`)).toThrow(/timestamps/);
  });
});

describe("seasonKey", () => {
  it("runs July to June", () => {
    expect(seasonKey("2026-01-10", 40)).toBe("2025-26");
    expect(seasonKey("2026-11-20", 40)).toBe("2026-27");
    expect(seasonKey("2026-06-20", 40)).toBe("2025-26");
  });
  it("keeps a southern-hemisphere winter in one season", () => {
    expect(seasonKey("2026-06-20", -44)).toBe("2026-27");
    expect(seasonKey("2026-09-01", -44)).toBe("2026-27");
  });
});

describe("off-resort days", () => {
  const PASS = { lat: 43.4975, lon: -110.958 };

  it("counts pass laps and ignores the hitchhike back up", () => {
    const day = analyzeDay(passLapsDay({ ...PASS, topEle: 2560, laps: 4, drop: 450, start, carSpeed: 13 }));
    expect(day.liftCount).toBe(0);
    expect(day.runCount).toBe(4);
    expect(day.verticalM).toBeGreaterThan(1800 * 0.95);
    expect(day.verticalM).toBeLessThan(1800 * 1.05);
    expect(day.uphillM).toBeLessThan(50);
    expect(day.kind).toBe("backcountry");
  });

  it("doesn't mistake a slow car up a pass road for a chairlift", () => {
    const day = analyzeDay(passLapsDay({ ...PASS, topEle: 2560, laps: 3, drop: 450, start, carSpeed: 7 }));
    expect(day.liftCount).toBe(0);
    expect(day.flags).toEqual([]);
  });

  it("doesn't count driving down a steep pass road as a run", () => {
    const day = analyzeDay(passLapsDay({ ...PASS, topEle: 2560, laps: 2, drop: 450, start, carSpeed: 13, driveOut: true }));
    expect(day.runCount).toBe(2);
    expect(day.verticalM).toBeLessThan(900 * 1.05);
  });

  it("counts a steep bootpack as human-powered uphill, not a lift", () => {
    const day = analyzeDay(backcountryDay({ ...VAIL, baseEle: 3000, laps: [{ gain: 500 }, { gain: 350, bootpack: true }], start }));
    expect(day.liftCount).toBe(0);
    expect(day.segments.filter((s) => s.kind === "skin")).toHaveLength(2);
    expect(day.uphillM).toBeGreaterThan(850 * 0.93);
    expect(day.uphillM).toBeLessThan(850 * 1.05);
  });
});

/** Hand-built track (a fix every 2 s) with light GPS/altitude jitter, for real-world edge cases. */
class Track {
  points: TrackPoint[] = [];
  private x = 0;
  private y = 0;
  private rand: () => number;
  constructor(
    public ele: number,
    public t = new Date("2026-12-05T16:00:00Z").getTime(),
    seed = 7,
    private lat0 = 40.637,
    private lon0 = -111.478,
  ) {
    this.rand = rng(seed);
    this.emit();
  }
  private noise(m: number) {
    return (this.rand() - 0.5) * 2 * m;
  }
  private emit() {
    const lat = this.lat0 + (this.y + this.noise(2)) / 111320;
    const lon = this.lon0 + (this.x + this.noise(2)) / (111320 * Math.cos((this.lat0 * Math.PI) / 180));
    this.points.push({ t: this.t, lat, lon, ele: this.ele + this.noise(1.5) });
  }
  /** Travel dx east / dy north metres while changing elevation by dEle, over `seconds`. */
  move(dx: number, dy: number, dEle: number, seconds: number) {
    const [sx, sy, se] = [this.x, this.y, this.ele];
    const steps = Math.max(1, Math.round(seconds / 2));
    for (let i = 1; i <= steps; i++) {
      const f = i / steps;
      this.x = sx + dx * f;
      this.y = sy + dy * f;
      this.ele = se + dEle * f;
      this.t += 2000;
      this.emit();
    }
    return this;
  }
  /** Stand still; `drift` is baro/GPS altitude drift over the wait. */
  wait(seconds: number, drift = 0) {
    return this.move(0, 0, drift, seconds);
  }
  /** Recording paused: no fixes for `seconds`. */
  pause(seconds: number) {
    this.t += seconds * 1000;
    return this;
  }
  /** Recording paused while moving (e.g. Slopes auto-paused during a break + lift): one big time & position jump. */
  teleport(dx: number, dy: number, dEle: number, seconds: number) {
    this.t += seconds * 1000;
    this.x += dx;
    this.y += dy;
    this.ele += dEle;
    this.emit();
    return this;
  }
}

describe("real-world lift vs. skin edge cases", () => {
  const kinds = (day: ReturnType<typeof analyzeDay>) => day.segments.map((s) => s.kind);

  it("doesn't glue a 40-minute lodge break with altitude drift onto the next chairlift", () => {
    // Deer Valley, Dec 5: finish a run at 2202.6 m, 40 min in the lodge while altitude creeps +6 m, then a 6-minute +305 m chair
    const tr = new Track(2510).wait(60).move(1200, 0, -307.4, 150).wait(40 * 60, 6);
    const liftStart = tr.t;
    tr.move(-1665, 0, 305, 360).wait(60).move(1500, 300, -305, 180).wait(60);
    const day = analyzeDay(tr.points);

    expect(kinds(day)).toEqual(["run", "lift", "run"]);
    expect(day.uphillM).toBe(0);
    expect(day.skinTimeS).toBe(0);
    expect(day.kind).toBe("resort");
    const [run, lift] = day.segments;
    expect(Math.abs(lift.startT - liftStart)).toBeLessThan(30_000); // starts when the chair does
    expect(lift.endT - lift.startT).toBeLessThan(7 * 60_000);
    expect(lift.startT - run.endT).toBeGreaterThan(35 * 60_000); // the lodge break is a gap between segments
  });

  it("doesn't glue a 30-minute recording pause onto the next chairlift", () => {
    const tr = new Track(2510).wait(60).move(1200, 0, -307.4, 150).wait(5 * 60, 5).pause(30 * 60);
    const liftStart = tr.t;
    tr.move(-1665, 0, 305, 360).wait(60).move(1500, 300, -305, 180).wait(60);
    const day = analyzeDay(tr.points);

    expect(kinds(day)).toEqual(["run", "lift", "run"]);
    expect(day.uphillM).toBe(0);
    expect(day.skinTimeS).toBe(0);
    expect(Math.abs(day.segments[1].startT - liftStart)).toBeLessThan(30_000);
  });

  it("counts a short, slow resort connector lift as a lift", () => {
    // +73 m over 512 m in 3:46 — only 0.32 m/s vertical, but 2.26 m/s over the ground is no skinner
    const tr = new Track(2510).wait(60).move(1000, 0, -300, 130).wait(120);
    tr.move(512, 0, 73, 226).wait(30).move(1000, 200, -283, 130).wait(60);
    const day = analyzeDay(tr.points);

    expect(kinds(day)).toEqual(["run", "lift", "run"]);
    expect(day.uphillM).toBe(0);
    expect(day.skinTimeS).toBe(0);
  });

  it("counts a slow chair that stops for 90 seconds mid-ride as a lift", () => {
    // 2.2 m/s fixed-grip, +200 m over 1 km: averaged over the stop it's only 0.37 m/s vertical at 1.8 m/s
    const tr = new Track(2510).wait(60).move(1000, 0, -300, 130).wait(120);
    tr.move(500, 0, 100, 227).wait(90).move(500, 0, 100, 227).wait(60).move(-1500, 300, -400, 200).wait(60);
    const day = analyzeDay(tr.points);

    expect(kinds(day)).toEqual(["run", "lift", "run"]);
    expect(day.uphillM).toBe(0);
    expect(day.skinTimeS).toBe(0);
    expect(day.verticalM).toBeGreaterThan(700 * 0.95);
  });

  it("drops slow indoor barometric drift as noise", () => {
    // ride up, ski down to the lodge, then sit 25 min while altitude drifts +35 m without going anywhere
    const tr = new Track(2200).wait(120).move(1600, 0, 300, 400).wait(60).move(-1400, 200, -300, 150);
    tr.wait(25 * 60, 35);
    const day = analyzeDay(tr.points);

    expect(kinds(day)).toEqual(["lift", "run"]);
    expect(day.uphillM).toBe(0);
    expect(day.skinTimeS).toBe(0);
    expect(day.kind).toBe("resort");
  });

  it("drops a sudden in-place altitude jump as noise", () => {
    // +35 m in two minutes while barely moving: steeper than a cliff, nobody climbed that
    const tr = new Track(2200).wait(120).move(1600, 0, 300, 400).wait(60).move(-1400, 200, -300, 150);
    tr.wait(120).move(8, 5, 35, 120).wait(10 * 60);
    const day = analyzeDay(tr.points);

    expect(kinds(day)).toEqual(["lift", "run"]);
    expect(day.uphillM).toBe(0);
    expect(day.skinTimeS).toBe(0);
  });

  it("still counts a genuine skin track as human-powered uphill", () => {
    // +450 m over 2.4 km in 35 min: ~0.21 m/s vertical at ~1.14 m/s over the ground
    const tr = new Track(2700).wait(60).move(1697, 1697, 450, 35 * 60).wait(10 * 60).move(-1600, -1500, -450, 300).wait(120);
    const day = analyzeDay(tr.points);

    expect(kinds(day)).toEqual(["skin", "run"]);
    expect(day.liftCount).toBe(0);
    expect(day.kind).toBe("backcountry");
    expect(day.uphillM).toBeGreaterThan(450 * 0.93);
    expect(day.uphillM).toBeLessThan(450 * 1.05);
    expect(day.skinTimeS).toBeGreaterThan(35 * 60 * 0.9);
    expect(day.skinTimeS).toBeLessThan(35 * 60 * 1.1);
  });

  it("drops an unrecorded break/pause elevation teleport instead of calling it a skin", () => {
    // Mirrors Deer Valley Dec 5: Slopes auto-paused at the base lodge (2204m) and resumed 46 min later at mid-mountain (2488m)
    const tr = new Track(2200).wait(60).move(1400, 0, 350, 380).wait(30).move(-1400, 200, -350, 200).wait(120);
    // Simulate a 45-minute recording pause that teleports +280m uphill & 1600m across the mountain
    tr.teleport(1400, 700, 280, 45 * 60);
    tr.move(200, -100, -280, 180).wait(60);
    const day = analyzeDay(tr.points);

    expect(day.uphillM).toBe(0);
    expect(day.skinTimeS).toBe(0);
    expect(day.kind).toBe("resort");
  });

  it("classifies a short slow surface or connector lift as a lift instead of a skin", () => {
    // +48m over 210m in 130s (~0.37 m/s vert, ~1.6 m/s ground) — typical magic carpet / short beginner chair
    const tr = new Track(2450).wait(60).move(210, 0, 48, 130).wait(30).move(-250, 80, -48, 45).wait(60);
    const day = analyzeDay(tr.points);

    expect(kinds(day)).toEqual(["lift", "run"]);
    expect(day.uphillM).toBe(0);
    expect(day.skinTimeS).toBe(0);
    expect(day.kind).toBe("resort");
  });

  it("despikes isolated indoor GPS altitude drops and wakeup plateaus during a lodge break", () => {
    // Mirrors Deer Valley Dec 11: real 350m run to Silver Lake Lodge (2465m), then while sitting
    // indoors a single sparse point drops to 261m (-2204m in 13s) and after a 12m gap a 3-point
    // wakeup plateau spikes to 2885m (+420m) before snapping back to 2479m (-406m in 3s).
    const tr = new Track(2465).wait(60).move(1400, 0, 360, 360).wait(30).move(-1400, 150, -360, 210);
    // Sitting at 2465m in the lodge with sparse indoor fixes
    const last = () => tr.points.at(-1)!;
    tr.points.push(
      { t: last().t + 15_000, lat: last().lat, lon: last().lon, ele: 2465 },
      { t: last().t + 28_000, lat: last().lat, lon: last().lon, ele: 261 }, // 1-point -2204m spike
      { t: last().t + 103_000, lat: last().lat, lon: last().lon, ele: 2465 },
      { t: last().t + 160_000, lat: last().lat, lon: last().lon, ele: 2465 },
      // 12 min gap, then 3-point +420m wakeup plateau
      { t: last().t + 890_000, lat: last().lat + 0.0001, lon: last().lon, ele: 2885 },
      { t: last().t + 899_000, lat: last().lat + 0.0001, lon: last().lon, ele: 2885 },
      { t: last().t + 912_000, lat: last().lat + 0.0001, lon: last().lon, ele: 2881 },
      { t: last().t + 915_000, lat: last().lat, lon: last().lon, ele: 2479 },
      { t: last().t + 920_000, lat: last().lat, lon: last().lon, ele: 2478 },
    );
    const day = analyzeDay(tr.points);

    expect(kinds(day)).toEqual(["lift", "run"]);
    expect(day.runCount).toBe(1);
    expect(day.uphillM).toBe(0);
    expect(day.verticalM).toBeGreaterThan(360 * 0.92);
    expect(day.verticalM).toBeLessThan(360 * 1.08);
  });
});
