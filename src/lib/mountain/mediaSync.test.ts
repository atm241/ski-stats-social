import { describe, expect, it } from "vitest";
import type { Segment } from "../analysis/types";
import { activeClipAtClock, matchClipToDay, type SyncedClip } from "./mediaSync";

const SEGS: Segment[] = [
  { kind: "lift", startT: 1000, endT: 5000, startEle: 2400, endEle: 2700, verticalM: 300, distanceM: 1000, maxSpeedMps: 4 },
  { kind: "run", startT: 6000, endT: 26000, startEle: 2700, endEle: 2280, verticalM: 420, distanceM: 2200, maxSpeedMps: 18 },
];

describe("Action-Cam / Phone Video Auto-Sync", () => {
  it("matches clips inside the ski day window by exact timestamp", () => {
    const m = matchClipToDay(14000, 1000, 30000, SEGS, 0);
    expect(m.matchedBy).toBe("timestamp");
    expect(m.startMs).toBe(14000);
  });

  it("snaps clips with stripped timestamps onto the biggest downhill run and finds active PiP", () => {
    const m = matchClipToDay(999_999_999, 1000, 30000, SEGS, 0);
    expect(m.matchedBy).toBe("run-snap");
    expect(m.startMs).toBeGreaterThanOrEqual(6000);
    expect(m.startMs).toBeLessThanOrEqual(26000);

    const clip: SyncedClip = { id: "c1", name: "pow.mp4", url: "blob:test", kind: "video", startMs: m.startMs, durationS: 12, matchedBy: m.matchedBy };
    const hit = activeClipAtClock([clip], m.startMs + 3500);
    expect(hit?.clip.id).toBe("c1");
    expect(hit?.offsetS).toBeCloseTo(3.5, 1);
  });
});
