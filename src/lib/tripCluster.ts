/**
 * Pure multi-day trip clustering: groups consecutive ski days (at most 1 rest day between them,
 * i.e. calendar gap <= 2 days) in the same resort or country into editable Trip Chapters.
 */

export interface ClusterableDay {
  id: string;
  localDate: string;
  resortName: string | null;
  resortCountry: string | null;
  verticalM: number;
  visibility: string;
}

export interface TripCluster {
  dayIds: string[];
  startDate: string;
  endDate: string;
  primaryResort: string | null;
  title: string;
  visibility: string;
}

/** Whole calendar days between two YYYY-MM-DD strings. */
export function calendarGapDays(a: string, b: string): number {
  return Math.round(Math.abs(Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86_400_000);
}

/** True when two ski days belong to the same geographic trip (same resort, same country, or both backcountry). */
export function sameTripRegion(a: Pick<ClusterableDay, "resortName" | "resortCountry">, b: Pick<ClusterableDay, "resortName" | "resortCountry">): boolean {
  if (a.resortName && b.resortName && a.resortName === b.resortName) return true;
  if (a.resortCountry && b.resortCountry) return a.resortCountry === b.resortCountry;
  // Backcountry + resort in adjacent days can still be one mountain trip
  if (!a.resortName || !b.resortName) return true;
  return false;
}

const SHORT_MONTH = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Formats a compact date range like "Mar 6–12" or "Feb 28 – Mar 2". */
export function formatDateRange(startDate: string, endDate: string): string {
  const [, sm, sd] = startDate.split("-").map(Number);
  const [, em, ed] = endDate.split("-").map(Number);
  if (startDate === endDate) return `${SHORT_MONTH[sm - 1]} ${sd}`;
  if (sm === em) return `${SHORT_MONTH[sm - 1]} ${sd}–${ed}`;
  return `${SHORT_MONTH[sm - 1]} ${sd} – ${SHORT_MONTH[em - 1]} ${ed}`;
}

/** Generates a clean default title for a clustered trip. */
export function defaultTripTitle(days: ClusterableDay[], primaryResort: string | null): string {
  const sorted = [...days].sort((a, b) => a.localDate.localeCompare(b.localDate) || a.id.localeCompare(b.id));
  const startDate = sorted[0].localDate;
  const endDate = sorted[sorted.length - 1].localDate;
  const uniqueResorts = [...new Set(sorted.map((d) => d.resortName).filter(Boolean))] as string[];
  const label =
    uniqueResorts.length === 1
      ? uniqueResorts[0]
      : uniqueResorts.length > 1
        ? `${primaryResort ?? uniqueResorts[0]} + ${uniqueResorts.length - 1} more`
        : "Backcountry trip";
  return `${label} · ${formatDateRange(startDate, endDate)}`;
}

/**
 * Keeps auto-generated trip titles in sync when new days extend a trip's date range,
 * while preserving any custom title the skier typed by hand.
 */
export function refreshAutoTripTitle(
  currentTitle: string,
  prevDays: ClusterableDay[],
  prevPrimaryResort: string | null,
  nextDays: ClusterableDay[],
  nextPrimaryResort: string | null,
): string {
  if (!prevDays.length) return defaultTripTitle(nextDays, nextPrimaryResort);
  const prevAuto = defaultTripTitle(prevDays, prevPrimaryResort);
  return currentTitle === prevAuto ? defaultTripTitle(nextDays, nextPrimaryResort) : currentTitle;
}

/** Picks the resort with the most days (tie-broken by vertical) as the trip's primary resort. */
export function pickPrimaryResort(days: ClusterableDay[]): string | null {
  const byResort = new Map<string, { days: number; vert: number }>();
  for (const d of days) {
    if (!d.resortName) continue;
    const cur = byResort.get(d.resortName) ?? { days: 0, vert: 0 };
    cur.days++;
    cur.vert += d.verticalM;
    byResort.set(d.resortName, cur);
  }
  let best: string | null = null;
  let bestScore: { days: number; vert: number } | null = null;
  for (const [name, s] of byResort) {
    if (!bestScore || s.days > bestScore.days || (s.days === bestScore.days && s.vert > bestScore.vert)) {
      best = name;
      bestScore = s;
    }
  }
  return best;
}

/**
 * Groups days into trips of 2+ distinct calendar dates (or 2+ days) separated by <= 1 rest day
 * (calendarGapDays <= 2) within the same region. Standalone 1-day outings are left ungrouped.
 */
export function clusterTripDays(days: ClusterableDay[]): TripCluster[] {
  if (days.length < 2) return [];
  const sorted = [...days].sort((a, b) => a.localDate.localeCompare(b.localDate) || a.id.localeCompare(b.id));
  const groups: ClusterableDay[][] = [];

  for (const d of sorted) {
    const cur = groups.at(-1);
    const prev = cur?.at(-1);
    if (cur && prev && calendarGapDays(prev.localDate, d.localDate) <= 2 && sameTripRegion(prev, d)) {
      cur.push(d);
    } else {
      groups.push([d]);
    }
  }

  const visRank: Record<string, number> = { public: 2, friends: 1, private: 0 };
  return groups
    .filter((g) => new Set(g.map((d) => d.localDate)).size >= 2)
    .map((g) => {
      const primaryResort = pickPrimaryResort(g);
      // Most permissive visible level among days so a trip with public days stays visible as public, or friends if friends-only
      const visibility = g.reduce((best, d) => ((visRank[d.visibility] ?? 0) > (visRank[best] ?? 0) ? d.visibility : best), g[0].visibility);
      return {
        dayIds: g.map((d) => d.id),
        startDate: g[0].localDate,
        endDate: g[g.length - 1].localDate,
        primaryResort,
        title: defaultTripTitle(g, primaryResort),
        visibility,
      };
    });
}
