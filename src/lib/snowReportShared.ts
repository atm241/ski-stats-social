/** Client-safe types and ordering for "where is it snowing" across the built mountains. */

export interface MountainSnow {
  slug: string;
  /** New snow over the past 24 hours, inches: measured at a nearby SNOTEL station or estimated by the models. */
  past24In: number | null;
  /** Forecast for the next three 6am-to-6am ski days (the first is what's left of today), inches. */
  next72In: number | null;
  next72MinIn: number | null;
  next72MaxIn: number | null;
  /** Forecast for each 6am-to-6am ski day, today first, inches. */
  days?: { date: string; snowIn: number | null }[];
  /** The forecast has snow falling this hour. */
  snowingNow: boolean;
}

export interface SnowReport {
  updatedAt: number;
  mountains: MountainSnow[];
}

export type SnowSort = "next" | "past" | "name";

export const SNOW_SORTS: { id: SnowSort; label: string }[] = [
  { id: "next", label: "Next 3 days" },
  { id: "past", label: "Past 24 hours" },
  { id: "name", label: "A–Z" },
];

/** Whole inches, as the mountain page shows them: "<1" for a dusting, "–" when unknown. */
export function snowInches(v: number | null): string {
  if (v == null) return "–";
  if (v < 0.5) return v > 0.05 ? "<1" : "0";
  return String(Math.round(v));
}

/** Snowiest first; mountains without data last; ties by name. Expects nothing about the input order. */
export function sortBySnow<T extends { slug: string; name: string }>(list: T[], snow: Map<string, MountainSnow>, sort: SnowSort): T[] {
  const amount = (m: T) => {
    const s = snow.get(m.slug);
    return (sort === "past" ? s?.past24In : s?.next72In) ?? -1;
  };
  return [...list].sort((a, b) => (sort === "name" ? 0 : amount(b) - amount(a)) || a.name.localeCompare(b.name));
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
