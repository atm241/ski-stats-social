import "server-only";
import { announceCall } from "./activity";
import { prisma } from "./db";
import { listMountains } from "./mountain/registry";
import { BY_HOUR, type CallFacts, corrected, correction, MODEL, percent, rawChance, type Scorecard, scorecard, ZONE_RUNS } from "./ropeCallsShared";
import { FEEDS, FRESH_DAYS, localHour, readReport } from "./runOpenings";
import { checkWatches } from "./runWatches";
import { addDays } from "./skiPlansShared";
import { snowInches, weekday } from "./snowReportShared";
import { dateIn, morningGust, stormIn, summit } from "./summit";
import { pastHoursMedian } from "./weatherShared";

/**
 * Rope drop calls: every evening, the chance that each closed part of a mountain opens the next two
 * mornings. Each call is saved before the fact and settled against the resort's own trail report, so
 * the record shows whether they're any good. Only for mountains in FEEDS, since nowhere else can we
 * see what really happened.
 */

const MIN_MS = 60_000;
const HOUR_MS = 60 * MIN_MS;
const DAY_MS = 24 * HOUR_MS;
const CHECK_MS = 5 * MIN_MS;
/** Calls are made after the lifts and the report have settled for the day. */
const CALL_FROM = 20;
/** A run shut from this hour, all day, isn't just a late start or an early close. */
const OPEN_HOUR = 9;
/** From here on a change is about the next day. */
const EVENING_HOUR = 18;
const LEADS = [1, 2];
/** The report must have been read this recently. It's read hourly at night. */
const MAX_AGE_MS = 90 * MIN_MS;
/** Without a reading this long after the deadline, nobody will ever know. */
const GIVE_UP_MS = 6 * HOUR_MS;

/** Everyone we follow is in Mountain time, so one Sunday evening fits all. */
const HOME_ZONE = "America/Denver";
/** On Sunday, wait this long for a mountain that couldn't be read. */
const SEND_ANYWAY_HOUR = 21;
/** Below this there's no bet worth a notification. */
const WORTH_TELLING = 0.2;

/** The moment a clock at the mountain shows that hour. */
export function atLocal(date: string, hour: number, timeZone: string): number {
  const utc = Date.parse(`${date}T${String(hour).padStart(2, "0")}:00:00Z`);
  const shown = Date.parse(`${new Date(utc).toLocaleString("sv-SE", { timeZone }).replace(" ", "T")}Z`);
  return utc - (shown - utc);
}

async function latestStatus(mountain: string) {
  const rows = await prisma.runStatus.findMany({ where: { mountain } });
  const checkedAt = Math.max(0, ...rows.map((r) => r.checkedAt.getTime()));
  return { checkedAt, rows: rows.filter((r) => r.checkedAt.getTime() === checkedAt) }; // the rest left the report
}

/** Makes tonight's calls for one mountain, once. */
export async function makeCalls(mountain: string, now = Date.now()): Promise<void> {
  const feed = FEEDS[mountain];
  const today = dateIn(now, feed.timeZone);
  if (await prisma.ropeCall.count({ where: { mountain, madeOn: today } })) return;
  const { checkedAt, rows } = await latestStatus(mountain);
  if (now - checkedAt > MAX_AGE_MS) throw new Error("the trail report hasn't been read lately");

  const shutToday = rows.filter((r) => !r.open && r.since.getTime() <= atLocal(today, OPEN_HOUR, feed.timeZone));
  const areas = [...Map.groupBy(shutToday, (r) => r.area)].filter(([, runs]) => runs.length >= ZONE_RUNS);
  if (!areas.length) return;

  const [reported, weather, settled] = await Promise.all([
    readReport(feed),
    summit(mountain),
    prisma.ropeCall.findMany({ where: { model: MODEL, opened: { not: null } }, select: { rawChance: true, opened: true } }),
  ]);
  const expected = new Set(reported.filter((r) => r.expected).map((r) => `${r.area}|${r.run}`));
  const adjust = correction(settled.map((c) => ({ rawChance: c.rawChance, opened: c.opened! })));

  const calls = areas.flatMap(([area, runs]) => {
    // the area opens when its ZONE_RUNS-th run does; shut before we first looked means shut for long
    const shutSince = runs.map((r) => (r.sinceKnown ? r.since.getTime() : Math.min(r.since.getTime(), now - 14 * DAY_MS))).sort((a, b) => b - a)[ZONE_RUNS - 1];
    return LEADS.map((lead) => {
      const date = addDays(today, lead);
      const hours = Math.min(FRESH_DAYS * 24, Math.round((atLocal(date, BY_HOUR, feed.timeZone) - shutSince) / HOUR_MS));
      const snowIn = pastHoursMedian(weather.models, weather.utcOffsetSec, hours, `${date}T${BY_HOUR}:00`);
      const storm = stormIn(weather, date);
      const gustMph = morningGust(weather, date);
      if (snowIn == null || storm == null || gustMph == null) throw new Error("the forecast has gaps");
      const facts: CallFacts = { closedDays: (now - shutSince) / DAY_MS, expected: runs.filter((r) => expected.has(`${r.area}|${r.run}`)).length, snowIn, stormIn: storm, gustMph, lead };
      const raw = rawChance(facts);
      return { mountain, area, date, madeOn: today, chance: corrected(raw, adjust), rawChance: raw, model: MODEL, closedRuns: runs.length, expected: facts.expected, snowIn, stormIn: storm, gustMph };
    });
  });
  await prisma.ropeCall.createMany({ data: calls, skipDuplicates: true });
}

/** Writes down what happened, for every call whose morning is over. */
export async function settleCalls(mountain: string, now = Date.now()): Promise<void> {
  const { timeZone } = FEEDS[mountain];
  const waiting = await prisma.ropeCall.findMany({ where: { mountain, settledAt: null, date: { lte: dateIn(now, timeZone) } } });
  if (!waiting.length) return;
  const { checkedAt, rows } = await latestStatus(mountain);
  for (const [date, calls] of Map.groupBy(waiting, (c) => c.date)) {
    const deadline = atLocal(date, BY_HOUR, timeZone);
    if (now < deadline) continue;
    const known = checkedAt >= deadline;
    if (!known && now < deadline + GIVE_UP_MS) continue;

    const before = addDays(date, -1);
    const from = new Date(atLocal(before, EVENING_HOUR, timeZone));
    const openings = await prisma.runOpening.findMany({ where: { mountain, openedAt: { gt: from } } });
    const seen = new Set(openings.map((o) => `${o.area}|${o.run}|${o.openedAt.getTime()}`));
    for (const c of calls) {
      const inTime = openings.filter((o) => o.area === c.area && o.openedAt.getTime() <= deadline && o.closedAt.getTime() <= atLocal(before, OPEN_HOUR, timeZone));
      const openedRuns = new Set(inTime.map((o) => o.run)).size;
      // open now, but changed while we weren't looking: these may have opened in time
      const missed = rows.filter((r) => r.area === c.area && r.open && r.since > from && !seen.has(`${r.area}|${r.run}|${r.since.getTime()}`)).length;
      const opened = openedRuns >= ZONE_RUNS ? true : !known || openedRuns + missed >= ZONE_RUNS ? null : false;
      await prisma.ropeCall.update({ where: { id: c.id }, data: { opened, openedRuns, settledAt: new Date(now) } });
    }
  }
}

/** Sunday evening: tells people who starred a mountain we follow where Monday's or Tuesday's best bet is. */
export async function tellSunday(now = Date.now()): Promise<void> {
  const today = dateIn(now, HOME_ZONE);
  const calls = await prisma.ropeCall.findMany({ where: { madeOn: today, chance: { gte: WORTH_TELLING } }, orderBy: [{ chance: "desc" }, { date: "asc" }] });
  if (!calls.length) return;
  const stars = await prisma.favoriteMountain.findMany({
    where: { mountain: { in: calls.map((c) => c.mountain) }, user: { suspendedAt: null, NOT: { notifyOff: { has: "call" } } } },
    select: { userId: true, mountain: true },
  });
  for (const [userId, mine] of Map.groupBy(stars, (s) => s.userId)) {
    const best = calls.find((c) => mine.some((s) => s.mountain === c.mountain))!;
    await announceCall(userId, {
      key: `call:${today}`,
      mountain: best.mountain,
      snowIn: best.snowIn,
      action: `may open ${best.area} ${weekday(best.date)}`,
      detail: `${percent(best.chance)} chance by ${BY_HOUR} AM. About ${snowInches(best.snowIn)}″ of new snow on it by then.`,
    }).catch((e) => console.error("rope drop call failed", e));
  }
}

/** Settles and makes calls for as long as the server runs. */
export function startRopeCalls() {
  let watched = "";
  let told = "";
  const warn = (what: string) => (e: unknown) => {
    console.warn(`${what}:`, e instanceof Error ? e.message : e);
    return false;
  };
  const check = async () => {
    const now = Date.now();
    let allMade = true;
    for (const [slug, { timeZone }] of Object.entries(FEEDS)) {
      await settleCalls(slug, now).catch(warn(`couldn't settle rope drop calls for ${slug}`));
      if (localHour(now, timeZone) < CALL_FROM) continue;
      const made = await makeCalls(slug, now).then(() => true, warn(`couldn't make rope drop calls for ${slug}`));
      allMade &&= made;
    }
    const hour = localHour(now, HOME_ZONE);
    const today = dateIn(now, HOME_ZONE);
    if (hour < CALL_FROM) return;
    if (told !== today && weekday(today) === "Sunday" && (allMade || hour >= SEND_ANYWAY_HOUR)) {
      await tellSunday(now);
      told = today;
    }
    if (watched !== today) {
      await checkWatches(now);
      watched = today;
    }
  };
  const run = () => void check().catch((e) => console.error("rope drop calls failed", e));
  setTimeout(run, 120_000).unref(); // after the first trail report
  setInterval(run, CHECK_MS).unref();
}

// ── Showing ──

export interface CallView {
  mountain: string;
  /** The resort, where a mountain joins two and we read one. */
  name: string;
  area: string;
  date: string;
  chance: number;
  closedRuns: number;
  expected: number;
  snowIn: number;
  stormIn: number;
  gustMph: number;
}
export interface PastCall {
  name: string;
  area: string;
  date: string;
  chance: number;
  opened: boolean;
}
export interface RopeCallsData {
  days: { date: string; calls: CallView[] }[];
  score: Scorecard;
  /** Lately: what we gave a real chance, and what opened anyway. */
  past: PastCall[];
}

const PAST_ROWS = 10;

export async function ropeCalls(now = Date.now()): Promise<RopeCallsData> {
  const today = dateIn(now, HOME_ZONE);
  // after the deadline today's calls belong to the record
  const from = localHour(now, HOME_ZONE) < BY_HOUR ? today : addDays(today, 1);
  const [mountains, coming, settled, recent] = await Promise.all([
    listMountains(),
    prisma.ropeCall.findMany({ where: { date: { gte: from }, settledAt: null }, orderBy: { madeOn: "desc" } }),
    prisma.ropeCall.findMany({ where: { opened: { not: null } }, select: { chance: true, opened: true } }),
    prisma.ropeCall.findMany({
      where: { OR: [{ opened: true }, { opened: false, chance: { gte: WORTH_TELLING } }] },
      distinct: ["mountain", "area", "date"],
      orderBy: [{ date: "desc" }, { mountain: "asc" }, { area: "asc" }, { madeOn: "desc" }],
      take: PAST_ROWS,
    }),
  ]);
  const name = (slug: string) => FEEDS[slug]?.only ?? mountains.find((m) => m.slug === slug)?.name ?? slug;
  // the newest call for each area and day is the one that stands
  const latest = [...Map.groupBy(coming, (c) => `${c.mountain}|${c.area}|${c.date}`).values()].map(([c]) => c);
  const days = [...Map.groupBy(latest, (c) => c.date)].sort(([a], [b]) => a.localeCompare(b));
  return {
    days: days.map(([date, calls]) => ({
      date,
      calls: calls
        .sort((a, b) => b.chance - a.chance || b.snowIn - a.snowIn)
        .map(({ mountain, area, chance, closedRuns, expected, snowIn, stormIn, gustMph }) => ({ mountain, name: name(mountain), area, date, chance, closedRuns, expected, snowIn, stormIn, gustMph })),
    })),
    score: scorecard(settled.map((c) => ({ chance: c.chance, opened: c.opened! }))),
    past: recent.map((c) => ({ name: name(c.mountain), area: c.area, date: c.date, chance: c.chance, opened: c.opened! })),
  };
}
