import { describe, expect, it } from "vitest";
import {
  POW_MODELS,
  dailyTotals,
  dayKey,
  elevationTotals,
  hourSnow,
  median,
  pastHoursMedian,
  slr,
  snotelRise,
  summarizeSnotel,
  validateSnotelRise,
  wetBulbC,
  windCompaction,
  windowTotal,
  type PowHourly,
  type PowModels,
  type SnotelPoint,
} from "./weatherShared";

// Hourly UTC timestamps (Open-Meteo local, hour-ending) formatted like localNow().
function genTimes(startIso: string, n: number): string[] {
  const t0 = Date.parse(startIso);
  return Array.from({ length: n }, (_, i) => new Date(t0 + i * 3600e3).toISOString().slice(0, 16));
}

function model(times: string[], snowPerHour: number): PowHourly {
  const nulls = times.map(() => null);
  return {
    time: times,
    snow: times.map(() => snowPerHour),
    precip: nulls,
    tempC: nulls,
    freezeFt: nulls,
    wind: nulls,
    gust: nulls,
  };
}

// An SLR-driven model: constant liquid precip & temperature, so hourSnow = precip·slr(t)·windFactor.
function slrModel(times: string[], precipPerHour: number, tempC: number): PowHourly {
  return {
    time: times,
    snow: times.map(() => 0.01), // non-zero so the warm rain fallback never fires
    precip: times.map(() => precipPerHour),
    tempC: times.map(() => tempC),
    freezeFt: times.map(() => null),
    wind: times.map(() => null),
    gust: times.map(() => null),
  };
}

describe("slr (snow-to-liquid ratio curve)", () => {
  it("is 0 at/above +2°C and hits the exact anchor points", () => {
    expect(slr(5)).toBe(0);
    expect(slr(2)).toBe(0);
    expect(slr(0)).toBe(8);
    expect(slr(-3)).toBe(10);
    expect(slr(-10)).toBe(16);
  });

  it("linearly interpolates between anchors", () => {
    expect(slr(-1.5)).toBeCloseTo(9, 5); // halfway between (0,8) and (-3,10)
    expect(slr(1.5)).toBeCloseTo(2.5, 5); // between (2,0) and (1,5)
  });

  it("clamps below the coldest anchor", () => {
    expect(slr(-40)).toBe(12);
  });
});

describe("wetBulbC (Stull 2011 empirical wet-bulb)", () => {
  it("matches Stull's canonical worked example (20°C, 50% RH → ≈13.7°C)", () => {
    expect(wetBulbC(20, 50)).toBeCloseTo(13.7, 1);
  });

  it("≈ dry-bulb at full saturation", () => {
    expect(wetBulbC(20, 100)).toBeCloseTo(20, 0);
    expect(wetBulbC(-5, 100)).toBeCloseTo(-5, 0);
  });

  it("is depressed below the dry-bulb as air dries out, and monotonic in RH", () => {
    expect(wetBulbC(10, 40)).toBeLessThan(10);
    expect(wetBulbC(10, 30)).toBeLessThan(wetBulbC(10, 70));
  });

  it("clamps RH to the formula's valid 5..100 range", () => {
    expect(wetBulbC(10, 0)).toBe(wetBulbC(10, 5)); // below 5 clamps up to 5
    expect(wetBulbC(10, 150)).toBe(wetBulbC(10, 100)); // above 100 clamps down to 100
  });
});

describe("windCompaction (depth knock-down from wind)", () => {
  it("is full depth (1.0) in calm/light wind and with no data", () => {
    expect(windCompaction(null, null)).toBe(1);
    expect(windCompaction(10, null)).toBe(1);
    expect(windCompaction(null, 8)).toBe(1);
    expect(windCompaction(12, 12)).toBe(1); // 12 mph is the breakpoint
  });

  it("bottoms out at 0.65 for gale-force wind", () => {
    expect(windCompaction(40, 40)).toBeCloseTo(0.65, 5);
    expect(windCompaction(100, 120)).toBe(0.65); // clamped
  });

  it("weights gusts at 35% of the effective wind and tapers linearly", () => {
    // eff = 0.65·20 + 0.35·40 = 27 mph → 1 + (27-12)/28·(0.65-1) = 0.8125
    expect(windCompaction(20, 40)).toBeCloseTo(0.8125, 4);
    // Monotonically decreasing with wind.
    expect(windCompaction(30, 30)).toBeLessThan(windCompaction(20, 20));
  });

  it("falls back to whichever of wind/gust is present", () => {
    expect(windCompaction(40, null)).toBeCloseTo(0.65, 5);
    expect(windCompaction(null, 40)).toBeCloseTo(0.65, 5);
  });
});

describe("hourSnow", () => {
  const times = genTimes("2026-12-04T07:00:00Z", 1);

  it("returns raw model snowfall in raw mode", () => {
    const h: PowHourly = { ...model(times, 0), snow: [3] };
    expect(hourSnow(h, 0, "raw")).toBe(3);
  });

  it("keeps warm, snow-free hours as rain under SLR (no rain channel)", () => {
    const h: PowHourly = { ...model(times, 0), snow: [0], precip: [0.5], tempC: [3] };
    expect(hourSnow(h, 0, "slr")).toBe(0);
  });

  it("applies the SLR curve to liquid precip in SLR mode", () => {
    const h: PowHourly = { ...model(times, 0), snow: [0.1], precip: [0.5], tempC: [-10] };
    expect(hourSnow(h, 0, "slr")).toBeCloseTo(0.5 * 16, 5); // wind null → factor 1
  });

  describe("frozen-liquid rain/snow split", () => {
    it("subtracts the model's rain before applying the SLR curve", () => {
      const h: PowHourly = { ...model(times, 0), snow: [0.1], precip: [0.5], rain: [0.2], tempC: [-10] };
      expect(hourSnow(h, 0, "slr")).toBeCloseTo((0.5 - 0.2) * 16, 5); // frozen = 0.3"
    });

    it("returns 0 when the hour is all rain, even if the air is cold", () => {
      const h: PowHourly = { ...model(times, 0), snow: [0.1], precip: [0.3], rain: [0.3], tempC: [-5] };
      expect(hourSnow(h, 0, "slr")).toBe(0);
    });

    it("clamps a rain total exceeding precip to 0 frozen", () => {
      const h: PowHourly = { ...model(times, 0), snow: [0.1], precip: [0.2], rain: [0.5], tempC: [-5] };
      expect(hourSnow(h, 0, "slr")).toBe(0);
    });

    it("ignores the warm rain fallback when a rain channel is present", () => {
      // snow=0 and t>0.5 would be rain under the fallback, but rain=0 means it's all frozen here.
      const h: PowHourly = { ...model(times, 0), snow: [0], precip: [0.4], rain: [0], tempC: [0] };
      expect(hourSnow(h, 0, "slr")).toBeCloseTo(0.4 * 8, 5); // slr(0)=8
    });
  });

  it("drives the SLR curve off the wet-bulb temperature when RH is present", () => {
    // Dry air pulls the wet-bulb below 0°C, so a 0°C hour makes snow instead of borderline rain.
    const h: PowHourly = { ...model(times, 0), snow: [0.1], precip: [0.3], tempC: [0], rh: [30] };
    const expected = 0.3 * slr(wetBulbC(0, 30));
    expect(hourSnow(h, 0, "slr")).toBeCloseTo(expected, 5);
    expect(hourSnow(h, 0, "slr")!).toBeGreaterThan(0.3 * slr(0)); // colder wet-bulb → fluffier
  });

  it("knocks depth down for wind compaction", () => {
    const h: PowHourly = { ...model(times, 0), snow: [0.1], precip: [0.5], tempC: [-10], wind: [40], gust: [40] };
    expect(hourSnow(h, 0, "slr")).toBeCloseTo(0.5 * 16 * 0.65, 5);
  });
});

describe("validateSnotelRise (SWE-validated depth rise)", () => {
  it("returns null when there is no depth rise", () => {
    expect(validateSnotelRise(null, 0.5)).toBeNull();
  });

  it("trusts the depth rise as-is with no SWE pair", () => {
    expect(validateSnotelRise(7, null)).toBe(7);
  });

  it("suppresses small ultrasonic noise when SWE barely moves", () => {
    expect(validateSnotelRise(1.5, 0.02)).toBe(0);
    expect(validateSnotelRise(2.0, 0)).toBe(0);
  });

  it("does not suppress a large depth bump even with tiny SWE (caps it instead)", () => {
    // depthRise > 2 escapes the noise gate; cap = min(3, max(2, 0.02·25=0.5)) = 2.
    expect(validateSnotelRise(3.0, 0.02)).toBe(2.0);
  });

  it("caps wind-drift spikes at a realistic ~25:1 SLR from the SWE gain", () => {
    // 30" depth jump but only 0.4" SWE → max believable = 0.4·25 = 10".
    expect(validateSnotelRise(30, 0.4)).toBe(10);
  });

  it("keeps genuine low-density dumps the SWE supports", () => {
    expect(validateSnotelRise(10, 0.5)).toBe(10); // 0.5·25 = 12.5 ≥ 10, so uncapped
  });

  it("never caps below the 2\" floor", () => {
    expect(validateSnotelRise(1, 0.1)).toBe(1); // cap = min(1, max(2, 2.5)) = 1
  });
});

describe("dayKey (6am-to-6am ski-day bucketing)", () => {
  it("assigns hour-ending 7am through next-day 6am to the same ski day", () => {
    expect(dayKey("2026-12-04T07:00")).toBe("2026-12-04");
    expect(dayKey("2026-12-04T23:00")).toBe("2026-12-04");
    expect(dayKey("2026-12-05T06:00")).toBe("2026-12-04");
    // The 7am boundary rolls into the next ski day.
    expect(dayKey("2026-12-05T07:00")).toBe("2026-12-05");
    // Hour-ending 6am belongs to the window that started the previous morning.
    expect(dayKey("2026-12-04T06:00")).toBe("2026-12-03");
  });
});

describe("POW_MODELS (independent regional ensemble)", () => {
  it("lists five independent members and no longer double-counts HRRR", () => {
    const ids = POW_MODELS.map((m) => m.id);
    expect(ids).toEqual(["ecmwf_ifs025", "gfs_seamless", "gem_seamless", "ncep_nbm_conus", "icon_seamless"]);
    expect(ids).not.toContain("ncep_hrrr_conus");
    expect(POW_MODELS.find((m) => m.id === "gfs_seamless")!.label).toBe("GFS/HRRR");
    expect(POW_MODELS.find((m) => m.id === "ncep_nbm_conus")!.label).toBe("NBM");
    expect(POW_MODELS.find((m) => m.id === "icon_seamless")!.label).toBe("ICON");
  });
});

describe("dailyTotals ensemble", () => {
  const times = genTimes("2026-12-04T07:00:00Z", 48); // two full 6am-6am windows
  const now = "2026-12-04T06:30";
  const models: PowModels = { ecmwf_ifs025: model(times, 1), gfs_seamless: model(times, 2) };

  it("buckets into 6am-6am days and takes the ensemble median/min/max", () => {
    const days = dailyTotals(models, 0, "raw", now);
    expect(days.map((d) => d.key)).toEqual(["2026-12-04", "2026-12-05"]);
    const day1 = days[0];
    expect(day1.min).toBe(24); // model A: 1"/h × 24h
    expect(day1.max).toBe(48); // model B: 2"/h × 24h
    expect(day1.median).toBe(36); // median of [24, 48]
  });

  it("drops a model that does not cover (nearly) all of a day's hours", () => {
    const sparse = model(times, 1);
    for (let i = 0; i < 20; i++) sparse.snow[i] = null; // too many gaps on day 1
    const days = dailyTotals({ ecmwf_ifs025: model(times, 2), gfs_seamless: sparse }, 0, "raw", now);
    // Day 1 keeps only the full-coverage model; day 2 (sparse fully covers) keeps both.
    expect(days[0].min).toBe(48);
    expect(days[0].max).toBe(48);
    expect(days[1].min).toBe(24);
    expect(days[1].max).toBe(48);
  });

  it("windowTotal sums per-model over the window before taking the spread", () => {
    const days = dailyTotals(models, 0, "raw", now);
    const win = windowTotal(days, 2);
    expect(win.min).toBe(48); // A over 2 days
    expect(win.max).toBe(96); // B over 2 days
    expect(win.median).toBe(72);
    expect(win.models).toBe(2);
  });

  it("elevationTotals exposes rounded SLR/raw days and the 72h window", () => {
    const totals = elevationTotals(10000, models, 0, 5, now);
    expect(totals.elevFt).toBe(10000);
    expect(totals.raw[0].median).toBe(36);
    expect(totals.rawWindow.median).toBe(72);
  });
});

describe("pastHoursMedian (true trailing-window snow)", () => {
  const times = genTimes("2026-12-03T07:00:00Z", 48);
  const now = "2026-12-04T07:00";

  it("sums SLR snow strictly within (now - hours, now]", () => {
    const models: PowModels = { ecmwf_ifs025: slrModel(times, 0.1, -10) }; // slr(-10)=16 → 1.6"/h
    // 24 hour-ending stamps fall in (12-03 07:00, 12-04 07:00] → 24 × 1.6 = 38.4
    expect(pastHoursMedian(models, 0, 24, now)).toBeCloseTo(38.4, 5);
  });

  it("respects a shorter window boundary (does not leak future hours in)", () => {
    const models: PowModels = { ecmwf_ifs025: slrModel(times, 0.1, -10) };
    expect(pastHoursMedian(models, 0, 12, now)).toBeCloseTo(12 * 1.6, 5);
  });

  it("takes the median across models that cover the window", () => {
    const models: PowModels = {
      ecmwf_ifs025: slrModel(times, 0.1, -10), // 38.4
      gfs_seamless: slrModel(times, 0.2, -10), // 76.8
    };
    expect(pastHoursMedian(models, 0, 24, now)).toBeCloseTo((38.4 + 76.8) / 2, 5);
  });

  it("drops models that don't span the whole trailing window", () => {
    const short = slrModel(genTimes("2026-12-03T20:00:00Z", 24), 0.1, -10); // only ~12h in-window
    const models: PowModels = { ecmwf_ifs025: slrModel(times, 0.1, -10), gfs_seamless: short };
    expect(pastHoursMedian(models, 0, 24, now)).toBeCloseTo(38.4, 5); // only the full model counts
  });

  it("returns null when no model covers the window", () => {
    const short = slrModel(genTimes("2026-12-04T00:00:00Z", 6), 0.1, -10);
    expect(pastHoursMedian({ ecmwf_ifs025: short }, 0, 24, now)).toBeNull();
  });
});

describe("median", () => {
  it("averages the middle pair for even counts", () => {
    expect(median([1, 2, 3, 4])).toBe(2.5);
    expect(median([5, 1, 3])).toBe(3);
    expect(median([])).toBeNull();
  });
});

describe("snotelRise (depth delta within a trailing window)", () => {
  const base = Date.parse("2026-12-04T00:00:00Z");
  const series = [
    { t: base + 0 * 3600e3, v: 40 },
    { t: base + 6 * 3600e3, v: 38 }, // settling dip
    { t: base + 12 * 3600e3, v: 45 },
    { t: base + 24 * 3600e3, v: 50 },
  ];

  it("measures the largest rise from the lowest preceding point in the window", () => {
    // Window is the last 24h ending at t=24h → earliest low is 38, peak 50 → +12.
    expect(snotelRise(series, 24)).toBe(12);
  });

  it("returns null for too-short series", () => {
    expect(snotelRise([{ t: base, v: 10 }], 24)).toBeNull();
  });
});

describe("summarizeSnotel", () => {
  const depth: SnotelPoint[] = [
    { date: "2026-12-03 06:00", value: 50 },
    { date: "2026-12-03 18:00", value: 52 },
    { date: "2026-12-04 00:00", value: 55 },
    { date: "2026-12-04 12:00", value: 60 },
  ];
  const swe: SnotelPoint[] = [
    { date: "2026-12-03 06:00", value: 10 },
    { date: "2026-12-04 12:00", value: 11 },
  ];

  it("reports current depth/SWE and the station metadata", () => {
    const s = summarizeSnotel("814:UT:SNTL", depth, swe, { name: "Thaynes Canyon", elevFt: 9260 });
    expect(s.triplet).toBe("814:UT:SNTL");
    expect(s.name).toBe("Thaynes Canyon");
    expect(s.elevFt).toBe(9260);
    expect(s.depthIn).toBe(60);
    expect(s.sweIn).toBe(11);
    expect(s.new72In).not.toBeNull();
    expect(s.new72In!).toBeGreaterThan(0);
  });

  it("suppresses a large depth jump the SWE sensor doesn't corroborate", () => {
    // Depth leaps 20→60 (+40") but SWE is dead flat → wind-drift/ranging spike, not real snow.
    const depthSpike: SnotelPoint[] = [
      { date: "2026-12-03 06:00", value: 20 },
      { date: "2026-12-03 12:00", value: 20 },
      { date: "2026-12-04 00:00", value: 60 },
      { date: "2026-12-04 12:00", value: 60 },
    ];
    const flatSwe: SnotelPoint[] = [
      { date: "2026-12-03 06:00", value: 8 },
      { date: "2026-12-04 12:00", value: 8 },
    ];
    const s = summarizeSnotel("x", depthSpike, flatSwe);
    // The raw +40" is capped to the 2" floor rather than reported literally.
    expect(s.new24In).toBe(2);
    expect(s.new72In!).toBeLessThanOrEqual(2);
  });
});

describe("day and night", () => {
  it("splits a ski day at 6pm and reports rain", () => {
    const times = genTimes("2026-01-10T07:00:00Z", 24); // hours ending 7am to 6am: one ski day
    const m = { ...slrModel(times, 0, -10), rain: times.map(() => 0) as (number | null)[] };
    m.precip = times.map((_, i) => (i < 12 ? 0.01 : 0.03)); // three times as much overnight
    const [day] = elevationTotals(10_000, { gfs_seamless: m }, 0, 5, "2026-01-10T06:00").slr;
    expect(day.key).toBe("2026-01-10");
    expect(day.median).toBeCloseTo(0.48 * 16, 1);
    expect(day.nightIn! / day.dayIn!).toBeCloseTo(3, 0);
    expect(day.rainIn).toBe(0);

    const wet = { ...m, tempC: times.map(() => 5), rain: times.map(() => 0.02) as (number | null)[], precip: times.map(() => 0.02) };
    const [rainy] = elevationTotals(10_000, { gfs_seamless: wet }, 0, 5, "2026-01-10T06:00").slr;
    expect(rainy).toMatchObject({ median: 0, dayIn: 0, nightIn: 0, rainIn: 0.5 });
  });
});
