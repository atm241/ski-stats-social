/** Client-safe types and ordering for "where is it snowing" across the built mountains. */
import { REGIONS, regionOf } from "./mountain/regions";

/** Snow from 6am on `date` to 6am the next morning. */
export interface SnowDay {
  date: string;
  snowIn: number | null;
}

export interface MountainSnow {
  slug: string;
  /** New snow over the past 24 hours, inches: measured at a nearby SNOTEL station or estimated by the models. */
  past24In: number | null;
  /** Forecast for the next three 6am-to-6am ski days (the first is what's left of today), inches. */
  next72In: number | null;
  next72MinIn: number | null;
  next72MaxIn: number | null;
  /** Forecast for the next seven ski days, inches. */
  next7dIn: number | null;
  /** The same, one ski day at a time; the first is what's left of today. */
  days: SnowDay[];
  /** The mountain's clock, seconds ahead of UTC. */
  utcOffsetSec: number;
  /** The forecast has snow falling this hour. */
  snowingNow: boolean;
}

export interface SnowReport {
  updatedAt: number;
  mountains: MountainSnow[];
}

type Later<T, K extends keyof T> = Omit<T, K> & Partial<Pick<T, K>>;

/**
 * What the site sends, as the iPhone app must read it: the app can be newer than the site, and
 * these fields came later than the endpoints did.
 */
export type SentReport = { updatedAt: number; mountains: Later<MountainSnow, "next7dIn" | "days" | "utcOffsetSec">[] };
export const readReport = (r: SentReport): SnowReport => ({ ...r, mountains: r.mountains.map((m) => ({ ...m, next7dIn: m.next7dIn ?? null, days: m.days ?? [], utcOffsetSec: m.utcOffsetSec ?? 0 })) });
export const readMountain = <T extends { slug: string; region?: string }>(m: T): T & { region: string } => ({ ...m, region: m.region ?? regionOf(m.slug) });

/** "region" groups the list; the others rank every mountain together. */
export type SnowSort = "region" | "next" | "week" | "past";

export const SNOW_SORTS: { id: SnowSort; label: string; long: string }[] = [
  { id: "region", label: "Region", long: "Group by region" },
  { id: "next", label: "3 days", long: "Most snow in the next 3 days" },
  { id: "week", label: "7 days", long: "Most snow in the next 7 days" },
  { id: "past", label: "Past 24h", long: "Most snow in the past 24 hours" },
];

/** Whole inches, as the mountain page shows them: "<1" for a dusting, "–" when unknown. */
export function snowInches(v: number | null): string {
  if (v == null) return "–";
  if (v < 0.5) return v > 0.05 ? "<1" : "0";
  return String(Math.round(v));
}

/** The total a sort ranks by. Regions rank by the next three days within each. */
export function snowTotal(s: MountainSnow | undefined, sort: SnowSort): number | null {
  return (sort === "past" ? s?.past24In : sort === "week" ? s?.next7dIn : s?.next72In) ?? null;
}

/** Snowiest first; mountains without data last; ties by name. */
export function sortBySnow<T extends { slug: string; name: string }>(list: T[], snow: Map<string, MountainSnow>, sort: SnowSort): T[] {
  const amount = (m: T) => snowTotal(snow.get(m.slug), sort) ?? -1;
  return [...list].sort((a, b) => amount(b) - amount(a) || a.name.localeCompare(b.name));
}

export interface MountainGroup<T> {
  title: string;
  mountains: T[];
}

/** The list as it's shown: favorites, then everything else, by region or all together. A search looks through everything at once. */
export function mountainGroups<T extends { slug: string; name: string; region: string }>(
  list: T[],
  { snow, sort, favorites, searching }: { snow: Map<string, MountainSnow>; sort: SnowSort; favorites: Set<string>; searching: boolean },
): MountainGroup<T>[] {
  const sorted = sortBySnow(list, snow, sort);
  if (searching) return [{ title: "Results", mountains: sorted }].filter((g) => g.mountains.length);
  const rest = sorted.filter((m) => !favorites.has(m.slug));
  const groups =
    sort === "region"
      ? REGIONS.map((title) => ({ title, mountains: rest.filter((m) => m.region === title) }))
      : [{ title: favorites.size ? "Everywhere else" : "All mountains", mountains: rest }];
  return [{ title: "Favorites", mountains: sorted.filter((m) => favorites.has(m.slug)) }, ...groups].filter((g) => g.mountains.length);
}

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const dayAfter = (date: string) => new Date(Date.parse(`${date}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
export const weekday = (date: string) => WEEKDAYS[new Date(`${date}T12:00:00Z`).getUTCDay()];

/** The morning after the snowiest ski day: when to be on the first chair. Null when no day brings `minIn`. */
export function bestMorning(days: SnowDay[], minIn: number): { date: string; snowIn: number } | null {
  let best: SnowDay | null = null;
  for (const d of days) if ((d.snowIn ?? 0) >= Math.max(minIn, (best?.snowIn ?? 0) + 0.01)) best = d;
  return best && { date: dayAfter(best.date), snowIn: best.snowIn! };
}

/** "Snowing now at Alta, Vail and 3 more." */
export function snowingNowText(names: string[]): string | null {
  if (!names.length) return null;
  const shown = names.slice(0, 3);
  const rest = names.length - shown.length;
  const parts = rest ? [...shown, `${rest} more`] : shown;
  const list = parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
  return `Snowing now at ${list}`;
}

export function updatedAgo(updatedAt: number, now = Date.now()): string {
  const min = Math.max(0, Math.round((now - updatedAt) / 60_000));
  if (min < 2) return "just now";
  if (min < 60) return `${min} minutes ago`;
  const h = Math.round(min / 60);
  return h === 1 ? "1 hour ago" : `${h} hours ago`;
}
