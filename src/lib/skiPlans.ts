import "server-only";
import type { User } from "@/generated/prisma/client";
import { apiUser } from "./api";
import type { ApiSkiPlans } from "./apiTypes";
import { prisma } from "./db";
import { favoriteMountains } from "./favorites";
import { listMountains } from "./mountain/registry";
import { hiddenUserIds } from "./safety";
import { localDate, timezoneAt } from "./season";
import { addDays, PLAN_DAYS } from "./skiPlansShared";
import { snowReport } from "./snowReport";
import { friendIds } from "./social";

/**
 * "I'm skiing here that day", for you and your friends (people who follow each other). Nobody else
 * ever sees a plan, and it's gone once the day is over.
 */

/** Usually the snow is already in memory. If not, show the plans without it rather than wait. */
const SNOW_WAIT_MS = 1000;
/** Plans are deleted this long after the day, the next time their owner changes one. */
const KEEP_DAYS = 2;
const USUAL = 4;

/** Today where the mountain is. */
const todayAt = (m: { lat?: number; lon?: number }) => localDate(Date.now(), m.lat != null && m.lon != null ? timezoneAt(m.lat, m.lon) : "America/Denver");

/** Your plans and your friends', plus every mountain with its snow by day (for picking one). */
export async function skiPlans(me: Pick<User, "id">): Promise<ApiSkiPlans> {
  const [friends, hidden, mountains, report, usual] = await Promise.all([friendIds(me.id), hiddenUserIds(me.id), listMountains(), snowReport(SNOW_WAIT_MS), usualMountains(me.id)]);
  const crew = friends.filter((id) => !hidden.has(id));
  const rows = await prisma.skiPlan.findMany({
    where: { userId: { in: [me.id, ...crew] }, date: { gte: addDays(new Date().toISOString().slice(0, 10), -1) } },
    include: { user: true },
    orderBy: { date: "asc" },
  });
  const today = new Map(mountains.map((m) => [m.slug, todayAt(m)]));
  const snow = new Map(
    report?.mountains.map((m) => {
      const days = m.days ?? [];
      const past = days.length ? { [addDays(days[0].date, -1)]: m.past24In } : {};
      return [m.slug, { ...past, ...Object.fromEntries(days.map((d) => [d.date, d.snowIn])) }];
    }),
  );
  return {
    today: localDate(Date.now(), "America/Denver"),
    plans: rows
      .filter((p) => today.has(p.mountainSlug) && p.date >= today.get(p.mountainSlug)!)
      .map((p) => ({ date: p.date, mountain: p.mountainSlug, user: apiUser(p.user), mine: p.userId === me.id })),
    mountains: mountains.map((m) => ({ slug: m.slug, name: m.name, snow: snow.get(m.slug) ?? {} })),
    usual,
    friends: crew.length,
  };
}

/** Just the plans, for places that don't offer the whole list of mountains. */
export async function skiPlansOnly(me: Pick<User, "id">): Promise<ApiSkiPlans> {
  const all = await skiPlans(me);
  const used = new Set(all.plans.map((p) => p.mountain));
  return { ...all, mountains: all.mountains.filter((m) => used.has(m.slug)) };
}

/** Your favorites, then the mountains you ski most, to offer first. */
async function usualMountains(userId: string): Promise<string[]> {
  const [favorites, counts, mountains] = await Promise.all([
    favoriteMountains(userId),
    prisma.skiDay.groupBy({ by: ["resortName"], where: { userId, resortName: { not: null } }, _count: true }),
    listMountains(),
  ]);
  const days = new Map<string, number>();
  for (const c of counts) {
    const slug = mountains.find((m) => m.resorts.includes(c.resortName!))?.slug;
    if (slug) days.set(slug, (days.get(slug) ?? 0) + c._count);
  }
  const most = [...days].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([slug]) => slug);
  return [...new Set([...favorites, ...most])].slice(0, USUAL);
}

/** Marks a day, or moves it to another mountain. Returns what's wrong, or null. */
export async function setSkiPlan(userId: string, input: { date?: unknown; mountain?: unknown }): Promise<string | null> {
  const { date } = input;
  const mountain = (await listMountains()).find((m) => m.slug === input.mountain);
  if (!mountain) return "Pick a mountain.";
  if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date)) || addDays(date, 0) !== date) return "Pick a day.";
  const today = todayAt(mountain);
  if (date < today) return "That day is already over.";
  // one day of slack: your phone can be a day ahead of the mountain
  if (date > addDays(today, PLAN_DAYS)) return "You can mark days up to two weeks ahead.";
  await prisma.skiPlan.upsert({ where: { userId_date: { userId, date } }, create: { userId, date, mountainSlug: mountain.slug }, update: { mountainSlug: mountain.slug } });
  await prisma.skiPlan.deleteMany({ where: { userId, date: { lt: addDays(today, -KEEP_DAYS) } } });
  return null;
}

export async function clearSkiPlan(userId: string, date: unknown) {
  if (typeof date === "string") await prisma.skiPlan.deleteMany({ where: { userId, date } });
}
