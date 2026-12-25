/** Who's skiing where in the next two weeks. Dependency-free: the phone app imports it as `@shared/skiPlansShared`. */
import type { ApiPlanMountain, ApiSkiPlan, ApiSkiPlans, ApiUser } from "./apiTypes";
import { prettyDate } from "./format";
import { snowInches } from "./snowReportShared";

/** How far ahead you can mark a day, today included. */
export const PLAN_DAYS = 14;

export function addDays(date: string, n: number): string {
  return new Date(Date.parse(`${date}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
}

/** Today's date on this device. */
export function localToday(now = new Date()): string {
  const two = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
}

/** The days you can mark, today first. */
export const planDates = (today: string) => Array.from({ length: PLAN_DAYS }, (_, i) => addDays(today, i));

const weekday = (date: string) => new Date(`${date}T12:00:00Z`).getUTCDay();

/** Today if it's the weekend, otherwise the coming Saturday: the day people most likely mean. */
export const nextWeekendDay = (today: string) => (weekday(today) === 0 ? today : addDays(today, 6 - weekday(today)));

/** "Today", "Tomorrow", then "Sat, Jan 2". */
export function planDayLabel(date: string, today: string): string {
  if (date === today) return "Today";
  if (date === addDays(today, 1)) return "Tomorrow";
  return prettyDate(date, { weekday: "short", month: "short", day: "numeric" });
}

export interface PlanPlace {
  slug: string;
  name: string;
  /** what to expect for snow, or null when it's too far off or unknown */
  snow: string | null;
  /** you first, then friends by name */
  people: ApiUser[];
  mine: boolean;
}

export interface PlanDay {
  date: string;
  /** most people first */
  places: PlanPlace[];
}

/** Plans by day, then by mountain. Days that are over are left out. */
export function plansByDay({ plans, mountains }: Pick<ApiSkiPlans, "plans" | "mountains">, today: string): PlanDay[] {
  const bySlug = new Map(mountains.map((m) => [m.slug, m]));
  const days = new Map<string, Map<string, ApiSkiPlan[]>>();
  for (const p of plans) {
    if (p.date < today || !bySlug.has(p.mountain)) continue;
    const places = days.get(p.date) ?? new Map<string, ApiSkiPlan[]>();
    places.set(p.mountain, [...(places.get(p.mountain) ?? []), p]);
    days.set(p.date, places);
  }
  return [...days]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, places]) => ({
      date,
      places: [...places]
        .map(([slug, going]) => ({
          slug,
          name: bySlug.get(slug)!.name,
          snow: planSnow(bySlug.get(slug)!.snow, date, today),
          people: going.sort((a, b) => Number(b.mine) - Number(a.mine) || a.user.displayName.localeCompare(b.user.displayName)).map((p) => p.user),
          mine: going.some((p) => p.mine),
        }))
        .sort((a, b) => b.people.length - a.people.length || a.name.localeCompare(b.name)),
    }));
}

/** "You, Alex and Priya", or "You, Alex and 3 more". */
export function goingText({ people, mine }: Pick<PlanPlace, "people" | "mine">): string {
  const names = people.map((u, i) => (mine && i === 0 ? "You" : u.displayName));
  const parts = names.length > 3 ? [...names.slice(0, 2), `${names.length - 2} more`] : names;
  return parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
}

/**
 * "8″ by morning, 3″ more that day", or null when there's no forecast that far ahead. `snow` counts
 * from 6am to 6am, so what you'd ski first thing is in the day before.
 */
export function planSnow(snow: ApiPlanMountain["snow"], date: string, today: string): string | null {
  const before = snow[addDays(date, -1)] ?? null;
  const during = snow[date] ?? null;
  if (before == null && during == null) return null;
  const inches = (v: number | null) => (v != null && v >= 0.5 ? `${snowInches(v)}″` : null);
  const [b, d] = [inches(before), inches(during)];
  const fresh = b && (date === today ? `${b} in the past day` : `${b} by morning`);
  if (fresh && d) return `${fresh}, ${d} more ${date === today ? "today" : "that day"}`;
  return fresh ?? (d ? `${d} during the day` : "No new snow");
}

/** For the top of the feed: the first few places people are going in the next week. */
export function soonPlaces(data: Pick<ApiSkiPlans, "plans" | "mountains">, today: string, take = 3) {
  const all = plansByDay(data, today)
    .filter((d) => d.date < addDays(today, 7))
    .flatMap((d) => d.places.map((p) => ({ ...p, date: d.date })));
  return { shown: all.slice(0, take), more: Math.max(0, all.length - take) };
}
