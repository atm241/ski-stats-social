import "server-only";
import { listMountains, loadMountain } from "./mountain/registry";
import { mountainPlace } from "./mountain/source";
import type { SnowDay, SnowReport } from "./snowReportShared";
import { modelsFor, parseLocation, SNOTEL_API } from "./weather";
import { dailyTotals, hourSnow, median, pastHoursMedian, SNOTEL_BY_SLUG, summarizeSnotel, type PowModels, type SnotelPoint, windowTotal } from "./weatherShared";

/**
 * Snow at every built mountain, from a few batched requests rather than one per mountain. The
 * numbers use the same models and math as each mountain's own page, at the summit.
 *
 * Open-Meteo counts every place in a batch, and more than 10 variables (each model counts) as more
 * than one call: 54 mountains x 7 variables x 3-4 models is about 150 calls a refresh. Refreshing
 * only when someone looks, and at most every 3 hours, caps that at about 1,200 calls a day.
 */
const TTL_MS = 3 * 3600_000;
/** Older than this, a forecast is misleading: show nothing instead. */
const MAX_STALE_MS = 12 * 3600_000;
/** After a failure, wait before asking again. */
const RETRY_MS = 5 * 60_000;
const TIMEOUT_MS = 15_000;
const HOUR_MS = 3600_000;
/** Less than this in an hour isn't worth calling "snowing", inches. */
const SNOWING_IN = 0.05;

/** Ski days shown for each mountain. */
const LIST_DAYS = 7;

const VARS = ["snowfall", "precipitation", "rain", "temperature_2m", "relative_humidity_2m", "wind_speed_10m", "wind_gusts_10m"];

interface Place {
  slug: string;
  lat: number;
  lon: number;
  summitM: number;
}

interface Row {
  slug: string;
  past24In: number | null;
  next72In: number | null;
  next72MinIn: number | null;
  next72MaxIn: number | null;
  next7dIn: number | null;
  days: SnowDay[];
  utcOffsetSec: number;
  /** Ends (epoch ms) of the hours with snow in the forecast, so "snowing now" stays right between refreshes. */
  snowHours: number[];
}

let cached: { at: number; rows: Row[] } | null = null;
let refreshing: Promise<void> | null = null;
let failedAt = 0;

/**
 * The latest report. An out-of-date one is returned straight away while a new one loads; with
 * nothing to show yet, waits up to `waitMs`. Null when there's no usable report.
 */
export async function snowReport(waitMs = TIMEOUT_MS): Promise<SnowReport | null> {
  const now = Date.now();
  if ((!cached || now - cached.at >= TTL_MS) && now - failedAt >= RETRY_MS) {
    refreshing ??= refresh().finally(() => (refreshing = null));
  }
  if (refreshing && (!cached || now - cached.at >= MAX_STALE_MS)) {
    let timer: NodeJS.Timeout | undefined;
    await Promise.race([refreshing, new Promise((r) => (timer = setTimeout(r, waitMs)))]);
    clearTimeout(timer);
  }
  return cached && Date.now() - cached.at < MAX_STALE_MS ? toReport(cached) : null;
}

function toReport({ at, rows }: { at: number; rows: Row[] }): SnowReport {
  const now = Date.now();
  return {
    updatedAt: at,
    mountains: rows.map(({ snowHours, ...row }) => ({ ...row, snowingNow: snowHours.some((end) => now > end - HOUR_MS && now <= end) })),
  };
}

/** Never rejects: a failure keeps the last report and waits before the next try. */
async function refresh(): Promise<void> {
  try {
    const places = await mountainPlaces();
    const [forecasts, measured] = await Promise.all([fetchForecasts(places), fetchMeasured(places).catch(() => new Map<string, number | null>())]);
    if (!forecasts.size) throw new Error("no forecasts");
    const r1 = (v: number | null) => (v == null ? null : Math.round(v * 10) / 10);
    const rows = places.flatMap(({ slug }): Row[] => {
      const f = forecasts.get(slug);
      if (!f) return [];
      const days = dailyTotals(f.models, f.utcOffsetSec, "slr");
      const next = windowTotal(days, 3);
      return [
        {
          slug,
          past24In: r1(measured.get(slug) ?? pastHoursMedian(f.models, f.utcOffsetSec, 24)),
          next72In: r1(next.median),
          next72MinIn: r1(next.min),
          next72MaxIn: r1(next.max),
          next7dIn: r1(windowTotal(days, LIST_DAYS).median),
          days: days.slice(0, LIST_DAYS).map((d) => ({ date: d.key, snowIn: r1(d.median) })),
          utcOffsetSec: f.utcOffsetSec,
          snowHours: snowHours(f.models, f.utcOffsetSec),
        },
      ];
    });
    cached = { at: Date.now(), rows };
  } catch (e) {
    failedAt = Date.now();
    console.warn("Snow report refresh failed:", e instanceof Error ? e.message : e);
  }
}

async function mountainPlaces(): Promise<Place[]> {
  const out: Place[] = [];
  for (const m of await listMountains()) {
    if (m.lat != null && m.lon != null && m.summitM != null) out.push({ slug: m.slug, lat: m.lat, lon: m.lon, summitM: m.summitM });
    else {
      // An index from before positions were added: read the mountain itself (one at a time, they're big).
      const data = await loadMountain(m.slug).catch(() => null);
      if (data) out.push({ slug: m.slug, ...mountainPlace(data) });
    }
  }
  return out;
}

type Forecast = { models: PowModels; utcOffsetSec: number };

/** One request per set of models, since some only cover part of the world. */
async function fetchForecasts(places: Place[]): Promise<Map<string, Forecast>> {
  const groups = new Map<string, Place[]>();
  for (const p of places) {
    const key = modelsFor(p.lat, p.lon).join(",");
    groups.set(key, [...(groups.get(key) ?? []), p]);
  }
  const out = new Map<string, Forecast>();
  const results = await Promise.allSettled(
    [...groups].map(async ([models, group]) => {
      const q = new URLSearchParams({
        latitude: group.map((p) => p.lat).join(","),
        longitude: group.map((p) => p.lon).join(","),
        elevation: group.map((p) => p.summitM).join(","),
        hourly: VARS.join(","),
        models,
        forecast_days: String(LIST_DAYS + 1), // the last 6am-to-6am day ends the morning after
        past_days: "1",
        timezone: "auto",
        precipitation_unit: "inch",
        wind_speed_unit: "mph",
      });
      const res = await fetch(`https://api.open-meteo.com/v1/forecast?${q}`, { signal: AbortSignal.timeout(TIMEOUT_MS), cache: "no-store" });
      if (!res.ok) throw new Error(`Open-Meteo ${res.status}`);
      const json = await res.json();
      const locs = (Array.isArray(json) ? json : [json]) as Record<string, unknown>[];
      if (locs.length !== group.length) throw new Error("Open-Meteo returned a different number of places");
      locs.forEach((loc, i) => {
        const { parsed, utcOffsetSec } = parseLocation(loc, group[i].summitM);
        if (Object.keys(parsed.models).length) out.set(group[i].slug, { models: parsed.models, utcOffsetSec });
      });
    }),
  );
  // Half a ranking would mislead for hours, so any failed group fails the refresh.
  const failed = results.find((r) => r.status === "rejected");
  if (failed) throw failed.reason;
  return out;
}

/** Past-24-hour snow measured at the station nearest each mountain, in one request. */
async function fetchMeasured(places: Place[]): Promise<Map<string, number | null>> {
  const stations = places.flatMap((p) => (SNOTEL_BY_SLUG[p.slug] ? [{ slug: p.slug, triplet: SNOTEL_BY_SLUG[p.slug].triplet }] : []));
  if (!stations.length) return new Map();
  const d = (ms: number) => new Date(ms).toISOString().slice(0, 10);
  const q = new URLSearchParams({
    stationTriplets: [...new Set(stations.map((s) => s.triplet))].join(","),
    elements: "SNWD,WTEQ",
    duration: "HOURLY",
    beginDate: `${d(Date.now() - 3 * 24 * HOUR_MS)} 00:00`,
    endDate: `${d(Date.now() + 24 * HOUR_MS)} 00:00`,
  });
  const res = await fetch(`${SNOTEL_API}?${q}`, { signal: AbortSignal.timeout(TIMEOUT_MS), cache: "no-store" });
  if (!res.ok) throw new Error(`SNOTEL ${res.status}`);
  const json = (await res.json()) as { stationTriplet: string; data: { stationElement: { elementCode: string }; values: SnotelPoint[] }[] }[];
  const new24 = new Map(
    json.map((st) => {
      const el = (code: string) => st.data.find((e) => e.stationElement.elementCode === code)?.values ?? [];
      return [st.stationTriplet, summarizeSnotel(st.stationTriplet, el("SNWD"), el("WTEQ")).new24In] as const;
    }),
  );
  return new Map(stations.map((s) => [s.slug, new24.get(s.triplet) ?? null]));
}

/** Upcoming hours (their ends, epoch ms) in which the middle model has snow falling. */
function snowHours(models: PowModels, utcOffsetSec: number): number[] {
  const byHour = new Map<string, number[]>();
  for (const h of Object.values(models)) {
    h.time.forEach((t, i) => {
      const v = hourSnow(h, i, "slr");
      if (v != null) byHour.set(t, [...(byHour.get(t) ?? []), v]);
    });
  }
  const now = Date.now();
  return [...byHour]
    .filter(([, vals]) => median(vals)! >= SNOWING_IN)
    .map(([t]) => Date.parse(t + ":00Z") - utcOffsetSec * 1000)
    .filter((end) => end > now && end <= now + MAX_STALE_MS + HOUR_MS);
}
