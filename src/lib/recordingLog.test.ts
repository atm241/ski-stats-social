import { describe, expect, it } from "vitest";
import type { RouteLocation } from "./gpx/fromLocations";
import { parseRecording, recordingHeader, recordingLines } from "./recordingLog";

const T0 = Date.parse("2026-12-24T16:00:00Z");
const fix = (i: number): RouteLocation => ({
  latitude: 40.6 + i / 1000,
  longitude: -111.5,
  altitude: 2800 - i,
  speed: 8,
  course: 180,
  horizontalAccuracy: 4,
  verticalAccuracy: 3,
  date: new Date(T0 + i * 1000),
});
const saved = recordingHeader(T0) + recordingLines([fix(0), fix(1)], false) + recordingLines([fix(2)], true);

describe("recording log", () => {
  it("reads back everything that was added, and whether it was paused", () => {
    expect(parseRecording(saved)).toEqual({ startedAt: T0, paused: true, fixes: [fix(0), fix(1), fix(2)] });
  });

  it("loses only the unfinished line when a save is cut short, and later saves still count", () => {
    const cut = recordingHeader(T0) + recordingLines([fix(0), fix(1)], false).slice(0, -30);
    expect(parseRecording(cut)?.fixes).toEqual([fix(0)]);
    expect(parseRecording(cut + recordingLines([fix(2)], false))?.fixes).toEqual([fix(0), fix(2)]);
  });

  it("still has the fixes when the first line is damaged", () => {
    expect(parseRecording(saved.slice(5))).toMatchObject({ startedAt: T0, fixes: [fix(0), fix(1), fix(2)] });
  });

  it("reads a recording saved by an older version of the app", () => {
    const old = JSON.stringify({ startedAt: T0, paused: false, mode: "background", pts: [[T0, 40.6, -111.5, 2800, 8, 180, 4, 3]] });
    expect(parseRecording(old)).toEqual({ startedAt: T0, paused: false, fixes: [fix(0)] });
  });

  it("is null for a file with no recording in it", () => {
    expect(parseRecording("")).toBeNull();
    expect(parseRecording("not json\n{}")).toBeNull();
  });
});
