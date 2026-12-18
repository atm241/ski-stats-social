import { describe, expect, it } from "vitest";
import { calendarGapDays, clusterTripDays, formatDateRange, refreshAutoTripTitle } from "./tripCluster";

const d = (id: string, localDate: string, resortName: string | null = "Park City", resortCountry: string | null = "United States", verticalM = 4000, visibility = "public") => ({
  id,
  localDate,
  resortName,
  resortCountry,
  verticalM,
  visibility,
});

describe("trip clustering", () => {
  it("groups consecutive days and allows up to 1 rest day between ski days", () => {
    const clusters = clusterTripDays([
      d("1", "2026-03-06"),
      d("2", "2026-03-07"),
      d("3", "2026-03-09"), // 1 rest day (Mar 8) -> same trip!
      d("4", "2026-03-13"), // 3 rest days -> standalone day, ignored
    ]);
    expect(clusters).toHaveLength(1);
    expect(clusters[0].dayIds).toEqual(["1", "2", "3"]);
    expect(clusters[0].startDate).toBe("2026-03-06");
    expect(clusters[0].endDate).toBe("2026-03-09");
    expect(clusters[0].title).toBe("Park City · Mar 6–9");
  });

  it("splits consecutive days in different countries and labels multi-resort trips cleanly", () => {
    const clusters = clusterTripDays([
      d("1", "2026-01-10", "Alta Ski Area", "United States", 5000),
      d("2", "2026-01-11", "Snowbird", "United States", 6000),
      d("3", "2026-01-12", "Niseko United", "Japan", 4000),
      d("4", "2026-01-13", "Niseko United", "Japan", 4500),
    ]);
    expect(clusters).toHaveLength(2);
    expect(clusters[0].primaryResort).toBe("Snowbird");
    expect(clusters[0].title).toBe("Snowbird + 1 more · Jan 10–11");
    expect(clusters[1].primaryResort).toBe("Niseko United");
  });

  it("computes calendar gaps and date ranges accurately across month boundaries", () => {
    expect(calendarGapDays("2026-02-28", "2026-03-02")).toBe(2);
    expect(formatDateRange("2026-02-28", "2026-03-02")).toBe("Feb 28 – Mar 2");
  });

  it("refreshes auto-generated trip titles when new days extend a trip, without overwriting custom titles", () => {
    const prev = [d("1", "2026-12-11", "Deer Valley Resort"), d("2", "2026-12-13", "Deer Valley Resort")];
    const next = [...prev, d("3", "2026-12-15", "Deer Valley Resort")];
    expect(refreshAutoTripTitle("Deer Valley Resort · Dec 11–13", prev, "Deer Valley Resort", next, "Deer Valley Resort")).toBe(
      "Deer Valley Resort · Dec 11–15",
    );
    expect(refreshAutoTripTitle("Utah Powder Week", prev, "Deer Valley Resort", next, "Deer Valley Resort")).toBe("Utah Powder Week");
  });
});
