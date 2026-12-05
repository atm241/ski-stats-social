import { describe, expect, it } from "vitest";
import type { StoredTrack } from "../analysis/process";
import type { Segment } from "../analysis/types";
import { sliceTrackToSegment } from "./sliceRun";

describe("sliceTrackToSegment", () => {
  const t0 = Date.UTC(2026, 2, 13, 16, 0, 0);
  const track: StoredTrack = {
    t0,
    pts: [
      [0, 40.6, -111.5, 3000],
      [10, 40.601, -111.501, 2950],
      [20, 40.602, -111.502, 2900],
      [30, 40.603, -111.503, 2850],
      [60, 40.604, -111.504, 2800],
    ],
  };
  const seg: Segment = { kind: "run", startT: t0 + 10_000, endT: t0 + 30_000, startEle: 2950, endEle: 2850, verticalM: 100, distanceM: 500, maxSpeedMps: 18 };

  it("extracts only the segment window and re-bases t0 to 0s", () => {
    const sliced = sliceTrackToSegment(track, seg, 1000)!;
    expect(sliced).not.toBeNull();
    expect(sliced.track.t0).toBe(t0 + 10_000);
    expect(sliced.track.pts.map((p) => p[0])).toEqual([0, 10, 20]);
    expect(sliced.segments).toEqual([seg]);
  });

  it("returns null if fewer than 2 points fall in the window", () => {
    const emptySeg: Segment = { ...seg, startT: t0 + 500_000, endT: t0 + 520_000 };
    expect(sliceTrackToSegment(track, emptySeg, 1000)).toBeNull();
  });
});
