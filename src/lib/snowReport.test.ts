import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MOUNTAIN_INDEX } from "./mountain/source";
import { regionOf } from "./mountain/regions";
import { bestMorning, mountainGroups, type MountainSnow, readMountain, readReport, snowInches, snowingNowText, sortBySnow, updatedAgo } from "./snowReportShared";

const snow = (slug: string, next72In: number | null, past24In: number | null = 0): [string, MountainSnow] => [
  slug,
  { slug, next72In, past24In, next72MinIn: null, next72MaxIn: null, next7dIn: next72In, days: [], utcOffsetSec: 0, snowingNow: false },
];

describe("sortBySnow", () => {
  const list = ["vail", "alta", "taos", "stowe"].map((slug) => ({ slug, name: slug }));
  const data = new Map([snow("vail", 3, 9), snow("alta", 12, 1), snow("taos", null, null)]);
  const order = (s: Parameters<typeof sortBySnow>[2]) => sortBySnow(list, data, s).map((m) => m.slug);

  it("puts the snowiest first and mountains without data last", () => {
    expect(order("next")).toEqual(["alta", "vail", "stowe", "taos"]);
    expect(order("past")).toEqual(["vail", "alta", "stowe", "taos"]);
  });
});

describe("an app newer than the site", () => {
  it("still lists every mountain, and sorts it", () => {
    // what the site sent before regions and daily snow
    const mountains = [{ slug: "vail", name: "Vail" }, { slug: "stowe", name: "Stowe" }].map(readMountain);
    const report = readReport({ updatedAt: 0, mountains: [{ slug: "vail", past24In: 0, next72In: 2, next72MinIn: 1, next72MaxIn: 3, snowingNow: false }] });
    const snow = new Map(report.mountains.map((m) => [m.slug, m]));
    const titles = (sort: "region" | "next") => mountainGroups(mountains, { snow, sort, favorites: new Set(), searching: false }).map((g) => [g.title, g.mountains.length]);
    expect(titles("region")).toEqual([["Colorado & New Mexico", 1], ["East", 1]]);
    expect(titles("next")).toEqual([["All mountains", 2]]);
    expect(report.mountains[0]).toMatchObject({ days: [], next7dIn: null });
  });
});

describe("mountainGroups", () => {
  const list = [
    { slug: "alta", name: "Alta", region: "Utah" },
    { slug: "park-city", name: "Park City", region: "Utah" },
    { slug: "vail", name: "Vail", region: "Colorado & New Mexico" },
  ];
  const data = new Map([snow("alta", 2), snow("park-city", 5), snow("vail", 9)]);
  const groups = (over: Partial<Parameters<typeof mountainGroups>[1]>) =>
    mountainGroups(list, { snow: data, sort: "region", favorites: new Set(), searching: false, ...over }).map((g) => [g.title, ...g.mountains.map((m) => m.slug)]);

  it("lists favorites first, then regions, snowiest first in each", () => {
    expect(groups({})).toEqual([
      ["Colorado & New Mexico", "vail"],
      ["Utah", "park-city", "alta"],
    ]);
    expect(groups({ favorites: new Set(["alta"]) })).toEqual([
      ["Favorites", "alta"],
      ["Colorado & New Mexico", "vail"],
      ["Utah", "park-city"],
    ]);
  });
  it("ranks everything together by snow, and searches everything at once", () => {
    expect(groups({ sort: "next", favorites: new Set(["alta"]) })).toEqual([
      ["Favorites", "alta"],
      ["Everywhere else", "vail", "park-city"],
    ]);
    expect(groups({ favorites: new Set(["alta"]), searching: true })).toEqual([["Results", "vail", "park-city", "alta"]]);
  });
  it("knows every built mountain's region", () => {
    const index = JSON.parse(readFileSync(`public/mountains/${MOUNTAIN_INDEX}`, "utf8")) as { slug: string }[];
    expect(index.filter((m) => regionOf(m.slug) === "Elsewhere")).toEqual([]);
  });
});

describe("bestMorning", () => {
  const days = [0, 4, 9, 9].map((snowIn, i) => ({ date: `2026-12-${30 + i > 31 ? "31" : 30 + i}`, snowIn }));
  it("is the morning after the snowiest day, the first when tied", () => {
    expect(bestMorning(days, 3)).toEqual({ date: "2027-01-01", snowIn: 9 });
    expect(bestMorning(days, 10)).toBeNull();
  });
});

describe("wording", () => {
  it("rounds inches and marks dustings and unknowns", () => {
    expect([null, 0, 0.3, 0.6, 12.4].map(snowInches)).toEqual(["–", "0", "<1", "1", "12"]);
  });
  it("lists up to three places where it's snowing", () => {
    expect(snowingNowText([])).toBeNull();
    expect(snowingNowText(["Alta"])).toBe("Snowing now at Alta");
    expect(snowingNowText(["Alta", "Vail"])).toBe("Snowing now at Alta and Vail");
    expect(snowingNowText(["A", "B", "C", "D", "E"])).toBe("Snowing now at A, B, C and 2 more");
  });
  it("says how old the report is", () => {
    expect(updatedAgo(0, 30_000)).toBe("just now");
    expect(updatedAgo(0, 40 * 60_000)).toBe("40 minutes ago");
    expect(updatedAgo(0, 61 * 60_000)).toBe("1 hour ago");
  });
});

describe("snowReport", () => {
  const NOW = Date.parse("2026-12-22T18:30:00Z");
  let calls: URL[];
  let down: boolean;

  /** One place's forecast in UTC: steady snow at -10°C, where the ratio is 16:1, from every model asked for. */
  const place = (models: string[], liquidPerHour: number) => {
    const time = Array.from({ length: 9 * 24 }, (_, i) => new Date(Date.parse("2026-12-21T00:00Z") + i * 3600e3).toISOString().slice(0, 16));
    const hourly: Record<string, unknown> = { time };
    for (const m of models) {
      hourly[`snowfall_${m}`] = time.map(() => liquidPerHour * 7);
      hourly[`precipitation_${m}`] = time.map(() => liquidPerHour);
      hourly[`temperature_2m_${m}`] = time.map(() => -10);
    }
    return { utc_offset_seconds: 0, hourly };
  };

  beforeEach(() => {
    vi.resetModules();
    vi.useFakeTimers({ now: NOW });
    calls = [];
    down = false;
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.stubGlobal("fetch", async (input: string) => {
      const url = new URL(input);
      calls.push(url);
      if (down || url.host !== "api.open-meteo.com") return new Response("", { status: 503 });
      const models = url.searchParams.get("models")!.split(",");
      // snow only north of 45°, so there's something to tell apart
      return Response.json(url.searchParams.get("latitude")!.split(",").map((lat) => place(models, Number(lat) > 45 ? 0.01 : 0)));
    });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  const load = async () => (await import("./snowReport")).snowReport;
  const forecastCalls = () => calls.filter((u) => u.host === "api.open-meteo.com");

  it("covers every mountain in a few requests", async () => {
    const report = await (await load())();
    expect(report?.mountains).toHaveLength(54);
    expect(forecastCalls()).toHaveLength(2); // with and without the US-only model
    for (const u of forecastCalls()) {
      const count = (k: string) => u.searchParams.get(k)!.split(",").length;
      expect(count("longitude")).toBe(count("latitude"));
      expect(count("elevation")).toBe(count("latitude"));
    }

    const whistler = report!.mountains.find((m) => m.slug === "whistler-blackcomb")!;
    expect(whistler.past24In).toBeCloseTo(24 * 0.16, 1); // model estimate
    // 11 hours left of today's ski day (to 6am), then two full days
    expect(whistler.next72In).toBeCloseTo((11 + 48) * 0.16, 0);
    expect(whistler.snowingNow).toBe(true);
    expect(whistler.days.map((d) => d.date)).toEqual(["2026-12-22", "2026-12-23", "2026-12-24", "2026-12-25", "2026-12-26", "2026-12-27", "2026-12-28"]);
    expect(whistler.days[1].snowIn).toBeCloseTo(24 * 0.16, 1);
    expect(whistler.next7dIn).toBeCloseTo((11 + 6 * 24) * 0.16, 0);
    expect(report!.mountains.find((m) => m.slug === "taos")).toMatchObject({ next72In: 0, snowingNow: false });
  });

  it("asks again only after three hours, and answers with the old report meanwhile", async () => {
    const snowReport = await load();
    await Promise.all([snowReport(), snowReport()]);
    expect(forecastCalls()).toHaveLength(2);
    vi.setSystemTime(NOW + 2 * 3600e3);
    await snowReport();
    expect(forecastCalls()).toHaveLength(2);
    vi.setSystemTime(NOW + 4 * 3600e3);
    expect((await snowReport())?.updatedAt).toBe(NOW);
    await vi.waitFor(async () => expect((await snowReport())!.updatedAt).toBeGreaterThan(NOW));
    expect(forecastCalls()).toHaveLength(4);
  });

  it("gives nothing when the service is down, and doesn't hammer it", async () => {
    down = true;
    const snowReport = await load();
    expect(await snowReport()).toBeNull();
    const n = calls.length;
    expect(await snowReport()).toBeNull();
    expect(calls).toHaveLength(n);
    down = false;
    vi.setSystemTime(NOW + 6 * 60_000);
    expect(await snowReport()).not.toBeNull();
  });
});
