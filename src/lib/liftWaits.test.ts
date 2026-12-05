import { describe, expect, it } from "vitest";
import { summarizeLiftWaits, waitForHour } from "./liftWaits";

describe("lift wait forecasting", () => {
  it("aggregates median and p80 waits per lift, local hour, and dayType", () => {
    // 2026-03-14 is America/Denver (MDT = UTC-6), so 16:30 UTC = 10:30 local (hour 10)
    const t10 = new Date("2026-03-14T16:30:00Z");
    const t11 = new Date("2026-03-14T17:30:00Z");
    const summary = summarizeLiftWaits([
      { lift: "Jupiter", startedAt: t10, waitS: 120, dayType: "weekend", timezone: "America/Denver" },
      { lift: "Jupiter", startedAt: t10, waitS: 180, dayType: "weekend", timezone: "America/Denver" },
      { lift: "Jupiter", startedAt: t11, waitS: 420, dayType: "weekend", timezone: "America/Denver" },
      { lift: "McConkey's", startedAt: t10, waitS: 600, dayType: "holiday", timezone: "America/Denver" },
      { lift: "McConkey's", startedAt: t10, waitS: 720, dayType: "holiday", timezone: "America/Denver" },
    ]);
    // Quietest lift first
    expect(summary.map((s) => s.lift)).toEqual(["Jupiter", "McConkey's"]);
    expect(summary[0].medianS).toBe(180);
    expect(waitForHour(summary[0], 10, "weekend")?.medianS).toBe(120);
    expect(waitForHour(summary[0], 11, "weekend")?.medianS).toBe(420);
    expect(waitForHour(summary[1], 10, "holiday")?.medianS).toBe(600);
    expect(waitForHour(summary[1], 10, "midweek")).toBeNull();
  });
});
