import { describe, expect, it } from "vitest";
import type { Segment } from "../analysis/types";
import {
  activeClipAtClock,
  clipTimelineFraction,
  effectiveClipStartMs,
  findTriggeredClip,
  forgetClipsAfter,
  MAX_NUDGE_S,
  matchClipToDay,
  nudgeClip,
  spotlightPlayS,
  type SyncedClip,
} from "./mediaSync";

const SEGS: Segment[] = [
  { kind: "lift", startT: 1000, endT: 5000, startEle: 2400, endEle: 2700, verticalM: 300, distanceM: 1000, maxSpeedMps: 4 },
  { kind: "run", startT: 6000, endT: 26000, startEle: 2700, endEle: 2280, verticalM: 420, distanceM: 2200, maxSpeedMps: 18 },
];

const clip = (id: string, startMs: number, nudgeS = 0, kind: SyncedClip["kind"] = "video"): SyncedClip => ({
  id,
  name: `${id}.mp4`,
  url: `blob:${id}`,
  kind,
  startMs,
  durationS: 12,
  matchedBy: "timestamp",
  nudgeS,
  maxPlayS: spotlightPlayS(kind),
});

describe("Action-Cam / Phone Video Auto-Sync", () => {
  it("matches clips inside the ski day window by exact timestamp", () => {
    const m = matchClipToDay(14000, 1000, 30000, SEGS, 0);
    expect(m.matchedBy).toBe("timestamp");
    expect(m.startMs).toBe(14000);
  });

  it("snaps clips with stripped timestamps onto the biggest downhill run and finds the active clip", () => {
    const m = matchClipToDay(999_999_999, 1000, 30000, SEGS, 0);
    expect(m.matchedBy).toBe("run-snap");
    expect(m.startMs).toBeGreaterThanOrEqual(6000);
    expect(m.startMs).toBeLessThanOrEqual(26000);

    const hit = activeClipAtClock([{ ...clip("c1", m.startMs), matchedBy: m.matchedBy }], m.startMs + 3500);
    expect(hit?.clip.id).toBe("c1");
    expect(hit?.offsetS).toBeCloseTo(3.5, 1);
  });
});

describe("effectiveClipStartMs / nudgeClip", () => {
  it("applies the nudge offset in seconds", () => {
    expect(effectiveClipStartMs(clip("a", 10_000))).toBe(10_000);
    expect(effectiveClipStartMs(clip("a", 10_000, 5))).toBe(15_000);
    expect(effectiveClipStartMs(clip("a", 10_000, -5))).toBe(5_000);
  });

  it("nudges in steps and clamps to the drift window", () => {
    expect(nudgeClip(clip("a", 0), 5).nudgeS).toBe(5);
    expect(nudgeClip(nudgeClip(clip("a", 0), -5), -5).nudgeS).toBe(-10);
    expect(nudgeClip(clip("a", 0, MAX_NUDGE_S), 5).nudgeS).toBe(MAX_NUDGE_S);
  });
});

describe("spotlightPlayS", () => {
  it("uses photo hold, video default, and caps long videos", () => {
    expect(spotlightPlayS("image")).toBe(4);
    expect(spotlightPlayS("video")).toBe(10);
    expect(spotlightPlayS("video", Number.NaN)).toBe(10);
    expect(spotlightPlayS("video", 6.5)).toBe(6.5);
    expect(spotlightPlayS("video", 45)).toBe(12);
  });
});

describe("findTriggeredClip", () => {
  const none = new Set<string>();

  it("fires when the clock crosses a clip start", () => {
    const clips = [clip("a", 10_000)];
    expect(findTriggeredClip(clips, 9_000, 9_900, none)).toBeNull();
    expect(findTriggeredClip(clips, 9_900, 10_400, none)?.id).toBe("a");
    expect(findTriggeredClip(clips, 10_400, 11_000, none)).toBeNull();
  });

  it("catches a start sitting right on the playhead within tolerance", () => {
    expect(findTriggeredClip([clip("a", 10_000)], 10_000, 10_000, none)?.id).toBe("a");
    expect(findTriggeredClip([clip("a", 10_000)], 9_970, 9_970, none)?.id).toBe("a");
    expect(findTriggeredClip([clip("a", 10_000)], 9_970, 9_970, none, 10)).toBeNull();
  });

  it("skips clips that already played", () => {
    const clips = [clip("a", 10_000), clip("b", 10_500)];
    expect(findTriggeredClip(clips, 9_000, 11_000, new Set(["a"]))?.id).toBe("b");
    expect(findTriggeredClip(clips, 9_000, 11_000, new Set(["a", "b"]))).toBeNull();
  });

  it("honors the nudge offset", () => {
    const clips = [clip("a", 10_000, 5)];
    expect(findTriggeredClip(clips, 9_000, 11_000, none)).toBeNull();
    expect(findTriggeredClip(clips, 14_000, 15_200, none)?.id).toBe("a");
  });

  it("returns the earliest crossed clip even when the list is out of order", () => {
    const clips = [clip("late", 30_000), clip("early", 12_000), clip("mid", 20_000)];
    expect(findTriggeredClip(clips, 0, 40_000, none)?.id).toBe("early");
    // a nudge can reorder clips
    const nudged = [clip("x", 20_000, -5), clip("y", 16_000)];
    expect(findTriggeredClip(nudged, 0, 40_000, none)?.id).toBe("x");
  });

  it("never fires while scrubbing backwards", () => {
    expect(findTriggeredClip([clip("a", 10_000)], 20_000, 5_000, none)).toBeNull();
  });
});

describe("forgetClipsAfter", () => {
  it("forgets played clips after the rewind point so they replay", () => {
    const clips = [clip("a", 10_000), clip("b", 20_000, 5), clip("c", 30_000)];
    const kept = forgetClipsAfter(clips, new Set(["a", "b", "c"]), 24_000);
    expect([...kept]).toEqual(["a"]);
    expect(forgetClipsAfter(clips, new Set(["a", "b"]), 0).size).toBe(0);
  });
});

describe("clipTimelineFraction", () => {
  it("places clips along the day and clamps to [0..1]", () => {
    expect(clipTimelineFraction(clip("a", 15_000), 10_000, 20_000)).toBeCloseTo(0.5);
    expect(clipTimelineFraction(clip("a", 15_000, 5), 10_000, 20_000)).toBeCloseTo(1);
    expect(clipTimelineFraction(clip("a", 10_000, -5), 10_000, 20_000)).toBe(0);
    expect(clipTimelineFraction(clip("a", 99_000), 10_000, 20_000)).toBe(1);
    expect(clipTimelineFraction(clip("a", 15_000), 10_000, 10_000)).toBe(0);
  });
});
