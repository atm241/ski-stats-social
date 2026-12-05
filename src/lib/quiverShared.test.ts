import { describe, expect, it } from "vitest";
import { computeGearWear, WAX_VERT_THRESHOLD_M } from "./quiverShared";

describe("computeGearWear", () => {
  it("flags needsWax once vertical since last wax crosses threshold", () => {
    const res = computeGearWear({
      retired: false,
      days: [
        { localDate: "2026-01-10", verticalM: 12000, distanceM: 40000 },
        { localDate: "2026-01-15", verticalM: 16000, distanceM: 50000 },
        { localDate: "2026-01-20", verticalM: 16000, distanceM: 50000 },
      ],
      logs: [{ kind: "wax", date: "2026-01-10" }],
    });
    expect(res.totalDays).toBe(3);
    expect(res.lastWaxDate).toBe("2026-01-10");
    expect(res.daysSinceWax).toBe(2);
    expect(res.verticalSinceWaxM).toBe(32000);
    expect(res.verticalSinceWaxM).toBeGreaterThanOrEqual(WAX_VERT_THRESHOLD_M);
    expect(res.needsWax).toBe(true);
  });

  it("ignores edge-only maintenance when computing wax reset date", () => {
    const res = computeGearWear({
      retired: false,
      days: [
        { localDate: "2026-02-01", verticalM: 5000, distanceM: 20000 },
        { localDate: "2026-02-02", verticalM: 5000, distanceM: 20000 },
        { localDate: "2026-02-03", verticalM: 5000, distanceM: 20000 },
        { localDate: "2026-02-04", verticalM: 5000, distanceM: 20000 },
        { localDate: "2026-02-05", verticalM: 5000, distanceM: 20000 },
        { localDate: "2026-02-06", verticalM: 5000, distanceM: 20000 },
        { localDate: "2026-02-07", verticalM: 5000, distanceM: 20000 },
      ],
      logs: [{ kind: "edge", date: "2026-02-05" }],
    });
    expect(res.lastWaxDate).toBeNull();
    expect(res.daysSinceWax).toBe(7);
    expect(res.needsWax).toBe(true);
  });

  it("never flags retired gear for waxing", () => {
    const res = computeGearWear({
      retired: true,
      days: [{ localDate: "2026-01-01", verticalM: 50000, distanceM: 100000 }],
      logs: [],
    });
    expect(res.needsWax).toBe(false);
  });
});
