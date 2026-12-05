import { describe, expect, it } from "vitest";
import { rankNextRuns, type NextRunCandidate } from "./nextRun";

const CANDIDATES: NextRunCandidate[] = [
  {
    name: "Jupiter Bowl",
    difficulty: "expert",
    verticalDropM: 420,
    maxPitchDeg: 38,
    avgPitchDeg: 30,
    aspect: "N",
    flatPct: 0.02,
    servingLift: "Jupiter",
    waitByHour: { 11: 120 },
    allDayWaitS: 150,
    unskied: true,
  },
  {
    name: "Home Run Cat Track",
    difficulty: "easy",
    verticalDropM: 280,
    maxPitchDeg: 14,
    avgPitchDeg: 7,
    aspect: "S",
    flatPct: 0.62,
    servingLift: "PayDay",
    waitByHour: { 11: 660 },
    allDayWaitS: 540,
    unskied: false,
  },
  {
    name: "Sun Peak Cruiser",
    difficulty: "intermediate",
    verticalDropM: 360,
    maxPitchDeg: 24,
    avgPitchDeg: 17,
    aspect: "S",
    flatPct: 0.05,
    servingLift: "Sun Peak",
    waitByHour: { 11: 140 },
    allDayWaitS: 180,
    unskied: true,
  },
];

describe("Beat-the-Crowd Next-Run Engine", () => {
  it("prioritizes short queues, unskied trails, and cold N-facing snow by default", () => {
    const picks = rankNextRuns(CANDIDATES, { hour: 11, snowStyle: "cold" });
    expect(picks[0].name).toBe("Jupiter Bowl");
    expect(picks[0].reasons.some((r) => r.includes("Short line"))).toBe(true);
    expect(picks[0].reasons.some((r) => r.includes("Cold N-facing"))).toBe(true);
  });

  it("filters out flat cat-tracks when No-Flats snowboarder mode is enabled", () => {
    const picks = rankNextRuns(CANDIDATES, { hour: 11, noFlats: true, snowStyle: "sunny" });
    expect(picks.map((p) => p.name)).not.toContain("Home Run Cat Track");
    expect(picks[0].name).toBe("Sun Peak Cruiser");
  });
});
