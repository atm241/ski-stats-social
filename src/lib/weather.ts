import "server-only";

/**
 * Free public alpine weather + Powcast forecast via Open-Meteo (multi-model ensemble,
 * zero API key, $0/mo) and NRCS SNOTEL observations. Everything runs through
 * Promise.allSettled with tight timeouts so a slow source never blocks the page, and
 * results are cached 30 minutes in-memory per mountain. Pure math lives in weatherShared.
 */

import {
  POW_MODELS,
  SNOTEL_BY_SLUG,
  elevationTotals,
  localNow,
  median,
  pastHoursMedian,
  summarizeSnotel,
  type AlpineWeather,
  type PowHourly,
  type PowModels,
  type PowcastForecast,
  type SnotelPoint,
  type SnotelSnapshot,
} from "./weatherShared";

export type { AlpineWeather } from "./weatherShared";

const CACHE = new Map<string, AlpineWeather>();
const TTL_MS = 30 * 60_000;
/** If the forecast service is down, a copy older than this is worse than none. */
const MAX_STALE_MS = 12 * 3600_000;
const M_TO_FT = 3.28084;
const FETCH_TIMEOUT_MS = 3500;
/** Nobody is waiting on a page for these. */
const SUMMIT_TIMEOUT_MS = 15_000;
/** Ski days in a mountain's own forecast. With the past day it stays under the two weeks Open-Meteo counts as one call. */
const FORECAST_DAYS = 10;

const OM_VARS = ["snowfall", "precipitation", "rain", "temperature_2m", "relative_humidity_2m", "freezing_level_height", "wind_speed_10m", "wind_gusts_10m"];
// Regional members only cover their domain: NBM is CONUS-only, ICON's high-res core is Europe.
const CONUS = (lat: number, lon: number) => lat >= 24.5 && lat <= 49.5 && lon >= -125 && lon <= -66.9;
const EUROPE = (lat: number, lon: number) => lat >= 35 && lat <= 71 && lon >= -12 && lon <= 32;
export const SNOTEL_API = "https://wcc.sc.egov.usda.gov/awdbRestApi/services/v1/data";

export interface AlpineWeatherOpts {
  slug?: string;
  baseEleM?: number;
  summitEleM?: number;
}

function describeWmo(code: number): string {
  if (code === 0) return "Bluebird";
  if (code <= 3) return "Partly cloudy";
  if (code === 45 || code === 48) return "Alpine fog";
  if (code >= 71 && code <= 77) return "Snowing";
  if (code === 85 || code === 86) return "Snow showers";
  if (code >= 51 && code <= 67) return "Mixed precip";
  return "Variable mountain weather";
}

export async function fetchAlpineWeather(lat: number, lon: number, elevationM?: number, opts: AlpineWeatherOpts = {}): Promise<AlpineWeather | null> {
  const summitM = Number.isFinite(opts.summitEleM) ? opts.summitEleM : elevationM;
  const baseM = Number.isFinite(opts.baseEleM) ? opts.baseEleM : summitM;
  const station = opts.slug ? SNOTEL_BY_SLUG[opts.slug] : undefined;

  const key = `${lat.toFixed(2)},${lon.toFixed(2)},${opts.slug ?? ""},${Math.round(summitM ?? -1)},${Math.round(baseM ?? -1)}`;
  const hit = CACHE.get(key);
  if (hit && Date.now() - hit.fetchedAt < TTL_MS) return hit;

  const [omRes, snotelRes] = await Promise.allSettled([
    fetchOpenMeteo(lat, lon, summitM, baseM),
    station ? fetchSnotel(station.triplet, station) : Promise.resolve<SnotelSnapshot | null>(null),
  ]);

  const om = omRes.status === "fulfilled" ? omRes.value : null;
  const snotel = snotelRes.status === "fulfilled" ? snotelRes.value : null;
  if (!om) {
    // Nothing from the forecast API: return a stale copy rather than nothing if we have one.
    return hit && Date.now() - hit.fetchedAt < MAX_STALE_MS ? hit : null;
  }

  const summitFt = summitM != null ? Math.round(summitM * M_TO_FT) : om.summit.elevFtFallback;
  const baseFt = baseM != null ? Math.round(baseM * M_TO_FT) : summitFt;

  const powcast: PowcastForecast = {
    generatedAt: Date.now(),
    modelsUsed: POW_MODELS.filter((m) => m.id in om.summit.models).map((m) => m.label),
    summit: elevationTotals(summitFt, om.summit.models, om.utcOffsetSec, FORECAST_DAYS),
    base: elevationTotals(baseFt, om.base.models, om.utcOffsetSec, FORECAST_DAYS),
    snotel,
  };

  // Freezing level: median across models of the first future hour at summit.
  const freezeFt = medianFreezeNow(om.summit.models, om.utcOffsetSec);
  // 24h snow: a real SNOTEL depth rise when we have one, else the ensemble's true past-24h snow.
  const past24 = pastHoursMedian(om.summit.models, om.utcOffsetSec, 24);
  const snow24FromSnotel = snotel?.new24In != null;
  const snow24 = snow24FromSnotel ? snotel!.new24In! : (past24 ?? 0);
  const snow72 = powcast.summit.slrWindow.median ?? 0;

  const weather: AlpineWeather = {
    tempF: Math.round(om.summit.currentTempC != null ? (om.summit.currentTempC * 9) / 5 + 32 : 24),
    windMph: Math.round(om.summit.currentWindMph ?? 0),
    snowfall24hIn: Math.round(snow24 * 10) / 10,
    snowfall72hIn: Math.round(snow72 * 10) / 10,
    freezingLevelFt: freezeFt,
    summary: describeWmo(om.summit.currentWmo ?? 0),
    fetchedAt: Date.now(),
    snow24FromSnotel,
    powcast,
  };
  CACHE.set(key, weather);
  return weather;
}

// ── Open-Meteo ──

interface ParsedLocation {
  elevFtFallback: number;
  models: PowModels;
  currentTempC: number | null;
  currentWindMph: number | null;
  currentWmo: number | null;
}
interface OpenMeteoResult {
  utcOffsetSec: number;
  summit: ParsedLocation;
  base: ParsedLocation;
}

/** The forecast models that cover a place. */
export function modelsFor(lat: number, lon: number) {
  return POW_MODELS.filter((m) => {
    if (m.id === "ncep_nbm_conus") return CONUS(lat, lon);
    if (m.id === "icon_seamless") return EUROPE(lat, lon);
    return true;
  }).map((m) => m.id);
}

async function fetchOpenMeteo(lat: number, lon: number, summitM?: number, baseM?: number): Promise<OpenMeteoResult | null> {
  const models = modelsFor(lat, lon);
  const q = new URLSearchParams({
    latitude: `${lat},${lat}`,
    longitude: `${lon},${lon}`,
    hourly: OM_VARS.join(","),
    current: "temperature_2m,wind_speed_10m,weather_code",
    models: models.join(","),
    forecast_days: String(FORECAST_DAYS + 1) /* the last ski day ends at 6am the day after */,
    past_days: "1", // include the trailing 24h so we can report true past-24h snow
    timezone: "auto",
    precipitation_unit: "inch",
    wind_speed_unit: "mph",
  });
  if (summitM != null && baseM != null) q.set("elevation", `${Math.round(summitM)},${Math.round(baseM)}`);

  const res = await fetch(`https://api.open-meteo.com/v1/forecast?${q}`, {
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    cache: "no-store", // CACHE above keeps it; Next's own cache would hand out old forecasts first
  });
  if (!res.ok) return null;
  const json = await res.json();
  const locs = (Array.isArray(json) ? json : [json]).map((loc, i) => parseLocation(loc, [summitM, baseM][i]));
  return { utcOffsetSec: locs[0]?.utcOffsetSec ?? 0, summit: locs[0].parsed, base: (locs[1] ?? locs[0]).parsed };
}

/** Hourly weather at a summit from days ago to days ahead, for each model, with one request. */
export async function summitHours({ lat, lon, summitM }: { lat: number; lon: number; summitM: number }, pastDays: number, forecastDays: number): Promise<{ models: PowModels; utcOffsetSec: number }> {
  const q = new URLSearchParams({
    latitude: String(lat),
    longitude: String(lon),
    elevation: String(summitM),
    hourly: "snowfall,precipitation,rain,temperature_2m,relative_humidity_2m,wind_speed_10m,wind_gusts_10m",
    models: modelsFor(lat, lon).join(","),
    past_days: String(pastDays),
    forecast_days: String(forecastDays),
    timezone: "auto",
    precipitation_unit: "inch",
    wind_speed_unit: "mph",
  });
  const res = await fetch(`https://api.open-meteo.com/v1/forecast?${q}`, { signal: AbortSignal.timeout(SUMMIT_TIMEOUT_MS), cache: "no-store" });
  if (!res.ok) throw new Error(`Open-Meteo ${res.status}`);
  const { parsed, utcOffsetSec } = parseLocation(await res.json(), summitM);
  return { models: parsed.models, utcOffsetSec };
}

export function parseLocation(loc: Record<string, unknown>, elevM?: number): { parsed: ParsedLocation; utcOffsetSec: number } {
  const h = (loc.hourly ?? {}) as Record<string, (number | null)[] | string[]>;
  const units = (loc.hourly_units ?? {}) as Record<string, string>;
  const cur = (loc.current ?? {}) as Record<string, number>;
  const time = (h.time as string[]) ?? [];
  const models: PowModels = {};

  for (const { id } of POW_MODELS) {
    const snow = h[`snowfall_${id}`] as (number | null)[] | undefined;
    if (!snow || snow.every((v) => v == null)) continue;
    // Length units follow precipitation_unit: freezing level comes back in ft when we ask for inches.
    const fzToFt = units[`freezing_level_height_${id}`] === "m" ? M_TO_FT : 1;
    const num = (name: string) => (h[`${name}_${id}`] as (number | null)[] | undefined) ?? time.map(() => null);
    const hourly: PowHourly = {
      time,
      snow,
      precip: num("precipitation"),
      tempC: num("temperature_2m"),
      freezeFt: (h[`freezing_level_height_${id}`] as (number | null)[] | undefined ?? time.map(() => null)).map((v) => (v == null ? null : v * fzToFt)),
      wind: num("wind_speed_10m"),
      gust: num("wind_gusts_10m"),
      rain: num("rain"),
      rh: num("relative_humidity_2m"),
    };
    models[id] = hourly;
  }

  // With multiple models, Open-Meteo suffixes current values by model id; fall back to the first present.
  const curVal = (name: string): number | null => {
    if (typeof cur[name] === "number") return cur[name];
    for (const { id } of POW_MODELS) if (typeof cur[`${name}_${id}`] === "number") return cur[`${name}_${id}`];
    return null;
  };

  return {
    utcOffsetSec: Number(loc.utc_offset_seconds ?? 0),
    parsed: {
      elevFtFallback: elevM != null ? Math.round(elevM * M_TO_FT) : Math.round(Number(loc.elevation ?? 0) * M_TO_FT),
      models,
      currentTempC: curVal("temperature_2m"),
      currentWindMph: curVal("wind_speed_10m"),
      currentWmo: curVal("weather_code"),
    },
  };
}

function medianFreezeNow(models: PowModels, utcOffsetSec: number): number | null {
  const now = localNow(utcOffsetSec);
  const vals: number[] = [];
  for (const h of Object.values(models) as PowHourly[]) {
    const i = h.time.findIndex((t) => t > now);
    if (i >= 0 && h.freezeFt[i] != null) vals.push(h.freezeFt[i]!);
  }
  const m = median(vals);
  return m == null ? null : Math.round(m / 100) * 100;
}

// ── SNOTEL ──

export async function fetchSnotel(triplet: string, station: { name: string; elevFt: number }): Promise<SnotelSnapshot | null> {
  const end = new Date(Date.now() + 86400e3);
  const begin = new Date(Date.now() - 8 * 86400e3);
  const d = (x: Date) => x.toISOString().slice(0, 10);
  const q = new URLSearchParams({
    stationTriplets: triplet,
    elements: "SNWD,WTEQ",
    duration: "HOURLY",
    beginDate: `${d(begin)} 00:00`,
    endDate: `${d(end)} 00:00`,
  });
  const res = await fetch(`${SNOTEL_API}?${q}`, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS), cache: "no-store" });
  if (!res.ok) return null;
  const json = (await res.json()) as { stationTriplet: string; data: { stationElement: { elementCode: string }; values: SnotelPoint[] }[] }[];
  const st = json.find((s) => s.stationTriplet === triplet) ?? json[0];
  if (!st) return null;
  const el = (code: string): SnotelPoint[] => st.data.find((e) => e.stationElement.elementCode === code)?.values ?? [];
  return summarizeSnotel(triplet, el("SNWD"), el("WTEQ"), station);
}
