import "server-only";
import { listMountains } from "./mountain/registry";
import { BY_HOUR } from "./ropeCallsShared";
import { FRESH_DAYS } from "./runOpenings";
import { fetchSnotel, summitHours } from "./weather";
import { median, pastHoursMedian, type PowHourly, type PowModels, SNOTEL_BY_SLUG } from "./weatherShared";

/** Weather on top of a mountain over the past week and the next two mornings, for calling rope drops. */

export interface Summit {
  models: PowModels;
  utcOffsetSec: number;
  /** Snow on the ground at the nearest station, inches. */
  depthIn: number | null;
}

const TTL_MS = 60 * 60_000;
/** Today and the next three days: the second morning, with a spare. */
const FORECAST_DAYS = 4;
const cache = new Map<string, { at: number; summit: Promise<Summit> }>();

/** Throws when there's no forecast. Kept for an hour. */
export function summit(slug: string): Promise<Summit> {
  const hit = cache.get(slug);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.summit;
  const fresh = load(slug);
  cache.set(slug, { at: Date.now(), summit: fresh });
  fresh.catch(() => cache.delete(slug));
  return fresh;
}

async function load(slug: string): Promise<Summit> {
  const m = (await listMountains()).find((x) => x.slug === slug);
  if (m?.lat == null || m.lon == null || m.summitM == null) throw new Error(`no position for ${slug}`);
  const station = SNOTEL_BY_SLUG[slug];
  const [hours, snotel] = await Promise.all([summitHours({ lat: m.lat, lon: m.lon, summitM: m.summitM }, FRESH_DAYS + 1, FORECAST_DAYS), station ? fetchSnotel(station.triplet, station).catch(() => null) : null]);
  return { ...hours, depthIn: snotel?.depthIn ?? null };
}

/** Snow from 6pm the evening before to 11am, inches. */
export const stormIn = (s: Summit, date: string) => pastHoursMedian(s.models, s.utcOffsetSec, BY_HOUR + 6, `${date}T${BY_HOUR}:00`);

/** The models' median of the strongest gust from 6am to 11am, mph. */
export function morningGust(s: Summit, date: string): number | null {
  const most = (Object.values(s.models) as PowHourly[]).flatMap((h) => {
    const gusts = h.gust.filter((g, i): g is number => g != null && h.time[i] > `${date}T06:00` && h.time[i] <= `${date}T${BY_HOUR}:00`);
    return gusts.length ? [Math.max(...gusts)] : [];
  });
  return median(most);
}

/** The date at a place, YYYY-MM-DD. */
export const dateIn = (t: number, timeZone: string) => new Date(t).toLocaleDateString("en-CA", { timeZone });
