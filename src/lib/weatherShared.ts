/**
 * Client-safe Powcast types and pure calculations. No network, no `server-only`:
 * imported by both the server fetcher (`weather.ts`) and the client intel panel, and
 * fully unit-tested. The math mirrors Powcast — a temperature-based snow-to-liquid
 * ratio, 6am-to-6am "ski day" buckets (OpenSnow's convention), a multi-model
 * median/min/max ensemble spread, and SNOTEL depth-rise observations.
 */

// ── Shared conditions type (kept backward-compatible with the original shape) ──

export interface AlpineWeather {
  tempF: number;
  windMph: number;
  snowfall24hIn: number;
  snowfall72hIn: number;
  freezingLevelFt: number | null;
  summary: string;
  fetchedAt: number;
  /** True when snowfall24hIn comes from a real SNOTEL depth rise rather than the forecast. */
  snow24FromSnotel?: boolean;
  /** Rich multi-model forecast; null when Open-Meteo was unreachable. */
  powcast?: PowcastForecast | null;
}

// ── Powcast forecast types ──

export type PowMethod = "slr" | "raw";
export type PowModelId = "ecmwf_ifs025" | "gfs_seamless" | "gem_seamless" | "ncep_nbm_conus" | "icon_seamless";

// An independent regional ensemble: each model is a distinct global/regional system, so the
// median/spread isn't biased by counting one model's downscaled children twice. GFS already
// blends HRRR over CONUS; NBM (CONUS) and ICON (Europe) add genuinely independent members.
export const POW_MODELS: { id: PowModelId; label: string }[] = [
  { id: "ecmwf_ifs025", label: "ECMWF" },
  { id: "gfs_seamless", label: "GFS/HRRR" },
  { id: "gem_seamless", label: "GEM" },
  { id: "ncep_nbm_conus", label: "NBM" }, // CONUS-only blend
  { id: "icon_seamless", label: "ICON" }, // Europe-only
];

/** Hourly series for one model at one elevation (hour-ending local times). */
export interface PowHourly {
  time: string[];
  snow: (number | null)[]; // model snowfall, inches
  precip: (number | null)[]; // liquid, inches
  tempC: (number | null)[];
  freezeFt: (number | null)[]; // freezing level, feet
  wind: (number | null)[]; // mph
  gust: (number | null)[]; // mph
  rain?: (number | null)[]; // liquid rain, inches (for a frozen-liquid split)
  rh?: (number | null)[]; // relative humidity, % (for wet-bulb temperature)
}
export type PowModels = Partial<Record<PowModelId, PowHourly>>;

/** One 6am-6am ski day, summarised across the model ensemble. */
export interface PowcastDay {
  key: string; // YYYY-MM-DD of the 6am→6am window
  median: number | null; // snow, inches
  min: number | null;
  max: number | null;
  /** The part of the median that falls 6am-6pm, and overnight (6pm-6am, so there for first chair). */
  dayIn: number | null;
  nightIn: number | null;
  liquidIn: number | null; // median liquid precip
  rainIn: number | null; // the part of it that falls as rain
  ratio: number | null; // effective snow-to-liquid ratio (median snow / median liquid)
  lowTempF: number | null;
  highTempF: number | null;
  maxGustMph: number | null;
  freezeMinFt: number | null;
  freezeMaxFt: number | null;
}

/** Median/min/max total over a multi-day window, across models covering every day. */
export interface PowcastWindow {
  median: number | null;
  min: number | null;
  max: number | null;
  models: number;
}

export interface PowcastElevationTotals {
  elevFt: number;
  slr: PowcastDay[];
  raw: PowcastDay[];
  /** Next-72h window totals (first 3 ski days). */
  slrWindow: PowcastWindow;
  rawWindow: PowcastWindow;
}

export interface SnotelSnapshot {
  triplet: string;
  name: string | null;
  elevFt: number | null;
  depthIn: number | null; // current snow depth
  sweIn: number | null; // current snow-water equivalent
  new24In: number | null; // depth rise over the last 24h
  new72In: number | null; // sum of the last 3 station days' new snow
  swe24In: number | null; // SWE gained over the last 24h
  swe72In: number | null;
  lastReading: string | null; // station-local timestamp
}

export interface PowcastForecast {
  generatedAt: number;
  modelsUsed: string[]; // labels, e.g. ["ECMWF","GFS","GEM","HRRR"]
  summit: PowcastElevationTotals;
  base: PowcastElevationTotals;
  snotel: SnotelSnapshot | null;
}

// ── Pure math ──

/**
 * Snow-to-liquid ratio from air temperature (°C). Colder air means fluffier snow.
 * Open-Meteo's raw snowfall assumes ~7:1, which underestimates mountain powder.
 */
export function slr(tC: number): number {
  const pts: [number, number][] = [
    [2, 0],
    [1, 5],
    [0, 8],
    [-3, 10],
    [-6, 13],
    [-10, 16],
    [-15, 18],
    [-20, 16],
    [-30, 12],
  ];
  if (tC >= pts[0][0]) return 0;
  for (let i = 1; i < pts.length; i++) {
    const [t1, r1] = pts[i - 1];
    const [t2, r2] = pts[i];
    if (tC >= t2) return r1 + ((tC - t1) / (t2 - t1)) * (r2 - r1);
  }
  return pts[pts.length - 1][1];
}

/**
 * Wet-bulb temperature (°C) from air temperature (°C) and relative humidity (%),
 * using Stull's 2011 single-equation empirical fit (valid roughly -20..50°C, 5..99% RH).
 * Dry air evaporatively cools falling precip, so the wet-bulb — not the dry-bulb — governs
 * whether it falls as snow and how fluffy it is. RH is clamped to Stull's valid 5..100 range.
 */
export function wetBulbC(tC: number, rhPct: number): number {
  const rh = Math.min(100, Math.max(5, rhPct));
  return (
    tC * Math.atan(0.151977 * Math.sqrt(rh + 8.313659)) +
    Math.atan(tC + rh) -
    Math.atan(rh - 1.676331) +
    0.00391838 * Math.pow(rh, 1.5) * Math.atan(0.023101 * rh) -
    4.686035
  );
}

/**
 * Wind-compaction factor in [0.65, 1.0]: strong winds fragment crystals and pack them denser,
 * lowering effective new-snow depth. Gusts matter more than the mean, so weight them in.
 * Full depth at ≤12 mph, tapering linearly to 0.65 at ≥40 mph.
 */
export function windCompaction(windMph: number | null, gustMph: number | null): number {
  const effWind = gustMph != null && windMph != null ? 0.65 * windMph + 0.35 * gustMph : (windMph ?? gustMph ?? 0);
  if (effWind <= 12) return 1.0;
  if (effWind >= 40) return 0.65;
  const f = 1.0 + ((effWind - 12) / (40 - 12)) * (0.65 - 1.0);
  return Math.min(1.0, Math.max(0.65, f));
}

export function hourSnow(h: PowHourly, i: number, method: PowMethod): number | null {
  if (method === "raw") return h.snow[i];
  const p = h.precip[i];
  const t = h.tempC[i];
  if (p == null || t == null) return null;
  // Frozen-liquid split: when the model reports a rain component, the frozen share is
  // precip − rain, so mixed/rain-on-snow hours don't get the full SLR treatment.
  const frozenLiq = h.rain?.[i] != null ? Math.max(0, p - h.rain[i]!) : p;
  if (h.rain?.[i] != null) {
    if (frozenLiq <= 0) return 0;
  } else {
    // No rain channel: fall back to the model's own call — when it's warm and the model
    // calls for no frozen precip, keep it as rain rather than inventing snow from the curve.
    const raw = h.snow[i] ?? 0;
    if (raw === 0 && t > 0.5) return 0;
  }
  // Use the wet-bulb temperature (when humidity is available) to drive the ratio and crystal
  // habit, then knock depth down for wind compaction from the mean/gust winds.
  const effTempC = h.rh?.[i] != null ? wetBulbC(t, h.rh[i]!) : t;
  return frozenLiq * slr(effTempC) * windCompaction(h.wind[i], h.gust[i]);
}

const SIX_SHIFT_MS = 7 * 3600e3; // hour-ending time minus 7h → the day of the 6am-6am window

/** The YYYY-MM-DD ski-day key for a local hour-ending timestamp (6am→6am window). */
export function dayKey(time: string): string {
  return new Date(Date.parse(time + ":00Z") - SIX_SHIFT_MS).toISOString().slice(0, 10);
}

/** Whether an hour-ending timestamp falls in the 6pm-6am half of its ski day. */
const isNight = (time: string) => {
  const h = Number(time.slice(11, 13));
  return h < 7 || h > 18;
};

/** Local "now" as an ISO string comparable to Open-Meteo's local hourly times. */
export function localNow(utcOffsetSec: number): string {
  return new Date(Date.now() + utcOffsetSec * 1000).toISOString().slice(0, 16);
}

export function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

const C_TO_F = (c: number) => Math.round((c * 9) / 5 + 32);

interface DayAcc {
  s: number;
  n: number;
  nulls: number;
  liq: number;
  night: number;
  rain: number | null;
}
/** Internal rich day: keeps per-model totals so window spreads can be computed correctly. */
interface RichDay {
  key: string;
  perModel: Partial<Record<PowModelId, number>>;
  median: number | null;
  min: number | null;
  max: number | null;
  nightShare: number;
  liquidIn: number | null;
  rainIn: number | null;
  lowTempC: number | null;
  highTempC: number | null;
  maxGust: number | null;
  freezeMinFt: number | null;
  freezeMaxFt: number | null;
}

/** Per-ski-day ensemble totals for one method, from now forward. `nowIso` overridable for tests. */
export function dailyTotals(models: PowModels, utcOffsetSec: number, method: PowMethod, nowIso?: string): RichDay[] {
  const now = nowIso ?? localNow(utcOffsetSec);
  const sums = new Map<string, Partial<Record<PowModelId, DayAcc>>>();
  const wx = new Map<string, { lo: number[]; hi: number[]; gust: number[]; fz: number[] }>();

  for (const [id, h] of Object.entries(models) as [PowModelId, PowHourly][]) {
    h.time.forEach((t, i) => {
      if (t <= now) return;
      const k = dayKey(t);
      const day = sums.get(k) ?? {};
      const acc = day[id] ?? { s: 0, n: 0, nulls: 0, liq: 0, night: 0, rain: null };
      const v = hourSnow(h, i, method);
      if (v == null) acc.nulls++;
      else {
        acc.s += v;
        acc.n++;
        if (isNight(t)) acc.night += v;
      }
      if (h.precip[i] != null) acc.liq += h.precip[i]!;
      if (h.rain?.[i] != null) acc.rain = (acc.rain ?? 0) + h.rain[i]!;
      day[id] = acc;
      sums.set(k, day);

      const w = wx.get(k) ?? { lo: [], hi: [], gust: [], fz: [] };
      if (h.tempC[i] != null) {
        w.lo.push(h.tempC[i]!);
        w.hi.push(h.tempC[i]!);
      }
      if (h.gust[i] != null) w.gust.push(h.gust[i]!);
      if (h.freezeFt[i] != null) w.fz.push(h.freezeFt[i]!);
      wx.set(k, w);
    });
  }

  return [...sums.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, modelAcc]) => {
      const perModel: RichDay["perModel"] = {};
      const liquids: number[] = [];
      const rains: number[] = [];
      let night = 0;
      for (const [id, acc] of Object.entries(modelAcc) as [PowModelId, DayAcc][]) {
        // A model counts for a day only if it covers (nearly) all of that day's hours.
        if (acc.n > 0 && acc.nulls <= 1) {
          perModel[id] = acc.s;
          liquids.push(acc.liq);
          if (acc.rain != null) rains.push(acc.rain);
          night += acc.night;
        }
      }
      const vals = Object.values(perModel) as number[];
      const total = vals.reduce((a, b) => a + b, 0);
      const w = wx.get(key)!;
      return {
        key,
        perModel,
        median: median(vals),
        min: vals.length ? Math.min(...vals) : null,
        max: vals.length ? Math.max(...vals) : null,
        nightShare: total > 0 ? night / total : 0,
        liquidIn: median(liquids),
        rainIn: median(rains),
        lowTempC: w.lo.length ? Math.min(...w.lo) : null,
        highTempC: w.hi.length ? Math.max(...w.hi) : null,
        maxGust: w.gust.length ? Math.max(...w.gust) : null,
        freezeMinFt: w.fz.length ? Math.min(...w.fz) : null,
        freezeMaxFt: w.fz.length ? Math.max(...w.fz) : null,
      };
    });
}

/** Median/min/max of each model's total over the first n days; only models covering all n. */
export function windowTotal(days: RichDay[], n: number): PowcastWindow {
  const win = days.slice(0, n);
  const ids = POW_MODELS.map((m) => m.id);
  const totals = ids
    .filter((id) => win.length > 0 && win.every((d) => d.perModel[id] != null))
    .map((id) => win.reduce((s, d) => s + d.perModel[id]!, 0));
  return {
    median: median(totals),
    min: totals.length ? Math.min(...totals) : null,
    max: totals.length ? Math.max(...totals) : null,
    models: totals.length,
  };
}

/**
 * Median across models of total SLR snow strictly in the trailing window `(now - hours, now]`.
 * Lets non-SNOTEL resorts report true *past* 24h snow (requires `past_days` data) instead of a
 * future forecast. Only models that cover the whole window count. `nowIso` overridable for tests.
 */
export function pastHoursMedian(models: PowModels, utcOffsetSec: number, hours: number, nowIso?: string): number | null {
  const now = nowIso ?? localNow(utcOffsetSec);
  const cutoff = new Date(Date.parse(now + ":00Z") - hours * 3600e3).toISOString().slice(0, 16);
  const totals: number[] = [];
  for (const h of Object.values(models) as PowHourly[]) {
    let sum = 0;
    let n = 0;
    let ok = true;
    for (let i = 0; i < h.time.length; i++) {
      const t = h.time[i];
      if (t <= cutoff || t > now) continue; // strictly within (now - hours, now]
      const v = hourSnow(h, i, "slr");
      if (v == null) {
        ok = false;
        break;
      }
      sum += v;
      n++;
    }
    if (ok && n >= hours) totals.push(sum); // require full coverage of the window
  }
  return median(totals);
}

function toClientDay(d: RichDay): PowcastDay {
  const r1 = (v: number | null) => (v == null ? null : Math.round(v * 10) / 10);
  return {
    key: d.key,
    median: r1(d.median),
    min: r1(d.min),
    max: r1(d.max),
    dayIn: d.median == null ? null : r1(d.median * (1 - d.nightShare)),
    nightIn: d.median == null ? null : r1(d.median * d.nightShare),
    liquidIn: r1(d.liquidIn),
    rainIn: r1(d.rainIn),
    ratio: d.median != null && d.liquidIn ? Math.round((d.median / d.liquidIn) * 10) / 10 : null,
    lowTempF: d.lowTempC == null ? null : C_TO_F(d.lowTempC),
    highTempF: d.highTempC == null ? null : C_TO_F(d.highTempC),
    maxGustMph: d.maxGust == null ? null : Math.round(d.maxGust),
    freezeMinFt: d.freezeMinFt == null ? null : Math.round(d.freezeMinFt / 100) * 100,
    freezeMaxFt: d.freezeMaxFt == null ? null : Math.round(d.freezeMaxFt / 100) * 100,
  };
}

/** Build both SLR and raw ski-day totals + 72h window spread for one elevation. */
export function elevationTotals(
  elevFt: number,
  models: PowModels,
  utcOffsetSec: number,
  days = 5,
  nowIso?: string,
): PowcastElevationTotals {
  const slrRich = dailyTotals(models, utcOffsetSec, "slr", nowIso);
  const rawRich = dailyTotals(models, utcOffsetSec, "raw", nowIso);
  return {
    elevFt,
    slr: slrRich.slice(0, days).map(toClientDay),
    raw: rawRich.slice(0, days).map(toClientDay),
    slrWindow: windowTotal(slrRich, 3),
    rawWindow: windowTotal(rawRich, 3),
  };
}

// ── SNOTEL ──

export interface SnotelPoint {
  date: string;
  value: number | null;
}

// Snow-depth sensors are noisy hour to hour: median-of-3 smooth, drop impossible values.
function smooth(pts: SnotelPoint[]): { t: number; date: string; v: number }[] {
  const clean = pts
    .filter((p) => p.value != null && p.value >= 0 && p.value < 400)
    .map((p) => ({ t: Date.parse(p.date.replace(" ", "T") + "Z"), date: p.date, v: p.value as number }));
  return clean.map((p, i) => {
    const w = clean
      .slice(Math.max(0, i - 1), i + 2)
      .map((x) => x.v)
      .sort((a, b) => a - b);
    return { ...p, v: w[Math.floor(w.length / 2)] };
  });
}

/** Largest rise inside the trailing `hours` window (each point vs. the lowest point before it). */
export function snotelRise(series: { t: number; v: number }[], hours: number): number | null {
  if (series.length < 2) return null;
  const last = series[series.length - 1];
  const win = series.filter((p) => p.t >= last.t - hours * 3600e3);
  if (!win.length) return null;
  let low = win[0].v;
  let best = 0;
  for (const p of win) {
    low = Math.min(low, p.v);
    best = Math.max(best, p.v - low);
  }
  return Math.round(best * 10) / 10;
}

function sumDays(daily: { newSnow: number | null }[], n: number): number | null {
  const vals = daily
    .slice(-n)
    .map((d) => d.newSnow)
    .filter((v): v is number => v != null);
  return vals.length ? Math.round(vals.reduce((a, b) => a + b, 0) * 10) / 10 : null;
}

/**
 * Validate an ultrasonic snow-depth rise against the co-located SWE (snow-water equivalent)
 * sensor so the "new snow" number is physically real:
 *  - no SWE pair → trust the depth rise as-is;
 *  - SWE barely moved (< 0.05″) with a small depth bump (≤ 2″) → ultrasonic/settlement noise, call it 0;
 *  - otherwise cap wind-drift/ranging spikes at the snow a realistic ~25:1 SLR could have produced
 *    (never below a 2″ floor, so genuine low-density dumps aren't clipped).
 */
export function validateSnotelRise(depthRise: number | null, sweRise: number | null): number | null {
  if (depthRise == null) return null;
  if (sweRise == null) return depthRise;
  if (sweRise < 0.05 && depthRise <= 2.0) return 0;
  return Math.round(Math.min(depthRise, Math.max(2.0, sweRise * 25)) * 10) / 10;
}

/** Per station-local day, the largest rise vs. the lowest preceding point (incl. the prior day's tail). */
function dailyRises(series: { date: string; v: number }[]): { date: string; rise: number | null }[] {
  const byDay = new Map<string, typeof series>();
  for (const p of series) {
    const day = p.date.slice(0, 10);
    byDay.set(day, [...(byDay.get(day) ?? []), p]);
  }
  const keys = [...byDay.keys()];
  return keys.map((date, i) => {
    const pts = byDay.get(date)!;
    const prev = i ? byDay.get(keys[i - 1])! : [];
    const seq = prev.length ? [prev[prev.length - 1], ...pts] : pts;
    let low = seq[0].v;
    let best = 0;
    for (const p of seq) {
      low = Math.min(low, p.v);
      best = Math.max(best, p.v - low);
    }
    return { date, rise: i || prev.length ? Math.round(best * 10) / 10 : null };
  });
}

/** Summarise raw SNOTEL hourly depth (SNWD) & SWE (WTEQ) series into a snapshot. */
export function summarizeSnotel(
  triplet: string,
  depthRaw: SnotelPoint[],
  sweRaw: SnotelPoint[],
  station?: { name?: string; elevFt?: number },
): SnotelSnapshot {
  const depth = smooth(depthRaw);
  const swe = smooth(sweRaw);
  const last = depth[depth.length - 1] ?? null;
  const lastSwe = swe[swe.length - 1] ?? null;

  // Each station-local day's new snow is its largest depth rise, validated against that same
  // day's SWE gain so sensor noise and wind-drift spikes don't inflate the 72h total.
  const sweByDay = new Map(dailyRises(swe).map((d) => [d.date, d.rise]));
  const daily = dailyRises(depth)
    .slice(-7)
    .map((d) => ({ date: d.date, newSnow: validateSnotelRise(d.rise, sweByDay.get(d.date) ?? null) }));

  return {
    triplet,
    name: station?.name ?? null,
    elevFt: station?.elevFt ?? null,
    depthIn: last ? Math.round(last.v) : null,
    sweIn: lastSwe ? Math.round(lastSwe.v * 10) / 10 : null,
    new24In: validateSnotelRise(snotelRise(depth, 24), snotelRise(swe, 24)),
    new72In: sumDays(daily, 3),
    swe24In: snotelRise(swe, 24),
    swe72In: snotelRise(swe, 72),
    lastReading: last?.date ?? null,
  };
}

// ── Slug → nearest SNOTEL station (triplet, name, elevation ft) ──

export interface SnotelStation {
  triplet: string;
  name: string;
  elevFt: number;
}

/** US-West Gapr slugs → nearest SNOTEL station, carried over from Powcast's resort seed. */
export const SNOTEL_BY_SLUG: Record<string, SnotelStation> = {
  "a-basin": { triplet: "505:CO:SNTL", name: "Grizzly Peak", elevFt: 11110 },
  "aspen-highlands": { triplet: "669:CO:SNTL", name: "North Lost Trail", elevFt: 9190 },
  "aspen-mountain": { triplet: "669:CO:SNTL", name: "North Lost Trail", elevFt: 9190 },
  "beaver-creek": { triplet: "1040:CO:SNTL", name: "Mccoy Park", elevFt: 9500 },
  "big-sky": { triplet: "590:MT:SNTL", name: "Lone Mountain", elevFt: 8820 },
  breckenridge: { triplet: "937:CO:SNTL", name: "Michigan Creek", elevFt: 10700 },
  "brighton-solitude": { triplet: "366:UT:SNTL", name: "Brighton", elevFt: 8790 },
  copper: { triplet: "415:CO:SNTL", name: "Copper Mountain", elevFt: 10500 },
  "crested-butte": { triplet: "380:CO:SNTL", name: "Butte", elevFt: 10190 },
  "crystal-mountain": { triplet: "642:WA:SNTL", name: "Morse Lake", elevFt: 5400 },
  "deer-valley": { triplet: "814:UT:SNTL", name: "Thaynes Canyon", elevFt: 9260 },
  heavenly: { triplet: "518:CA:SNTL", name: "Heavenly Valley", elevFt: 8540 },
  "jackson-hole": { triplet: "689:WY:SNTL", name: "Phillips Bench", elevFt: 8170 },
  keystone: { triplet: "505:CO:SNTL", name: "Grizzly Peak", elevFt: 11110 },
  kirkwood: { triplet: "1067:CA:SNTL", name: "Carson Pass", elevFt: 8360 },
  "mt-bachelor": { triplet: "815:OR:SNTL", name: "Three Creeks Meadow", elevFt: 5680 },
  "palisades-tahoe": { triplet: "784:CA:SNTL", name: "Palisades Tahoe", elevFt: 8010 },
  "park-city": { triplet: "814:UT:SNTL", name: "Thaynes Canyon", elevFt: 9260 },
  snowbasin: { triplet: "332:UT:SNTL", name: "Ben Lomond Peak", elevFt: 7690 },
  "snowbird-alta": { triplet: "766:UT:SNTL", name: "Snowbird", elevFt: 9170 },
  snowmass: { triplet: "669:CO:SNTL", name: "North Lost Trail", elevFt: 9190 },
  steamboat: { triplet: "457:CO:SNTL", name: "Dry Lake", elevFt: 8240 },
  "stevens-pass": { triplet: "791:WA:SNTL", name: "Stevens Pass", elevFt: 3940 },
  "sun-valley": { triplet: "895:ID:SNTL", name: "Chocolate Gulch", elevFt: 6310 },
  taos: { triplet: "1168:NM:SNTL", name: "Taos Powderhorn", elevFt: 11020 },
  telluride: { triplet: "1344:CO:SNTL", name: "Alta Lakes", elevFt: 11290 },
  vail: { triplet: "842:CO:SNTL", name: "Vail Mountain", elevFt: 10290 },
  "winter-park": { triplet: "1186:CO:SNTL", name: "Fool Creek", elevFt: 11130 },
};
