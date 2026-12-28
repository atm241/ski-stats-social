import "server-only";
import { announceOpenings, type OpeningNews } from "./activity";
import { prisma } from "./db";
import { listMountains } from "./mountain/registry";
import { snowInches } from "./snowReportShared";
import { modelsFor, parseLocation } from "./weather";
import { pastHoursMedian } from "./weatherShared";

/**
 * Rope drops: which runs went from closed to open, and how much snow fell on each while it was closed.
 * Each mountain's own trail report is read every few minutes and compared with the last reading.
 */

interface ReportedRun {
  area: string;
  run: string;
  difficulty: string | null;
  open: boolean;
}
interface Feed {
  url: string;
  /** The page people can check for themselves. */
  page: string;
  source: string;
  /** When the report covers only one resort of a mountain that joins two. */
  only?: string;
  timeZone: string;
  parse: (text: string) => ReportedRun[];
}

/** Only reports the resort offers to software. Alta, Brighton, Solitude and Deer Valley forbid automated reading in their terms (checked 2026-12-28). */
const FEEDS: Record<string, Feed> = {
  copper: {
    url: "https://api.coppercolorado.com/api/v1/dor/agent-friendly/trails",
    page: "https://www.coppercolorado.com/the-mountain/trail-lift-info/winter-trail-report/",
    source: "Copper Mountain's trail report",
    timeZone: "America/Denver",
    parse: parseReport,
  },
  "snowbird-alta": {
    url: "https://api.snowbird.com/api/v1/dor/agent-friendly/trails",
    page: "https://www.snowbird.com/the-mountain/mountain-report/lift-trail-report/",
    source: "Snowbird's lift and trail report",
    only: "Snowbird",
    timeZone: "America/Denver",
    parse: parseReport,
  },
};

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
const CHECK_MS = 5 * 60_000;
/** Overnight, by the mountain's clock, once an hour is plenty. */
const DAY_FROM = 5;
const DAY_TO = 18;
const NIGHT_CHECK_MS = 55 * 60_000;
/** After a longer break we can't say when a run opened, so changes aren't reported as openings. */
const MAX_GAP_MS = 90 * 60_000;
const TIMEOUT_MS = 15_000;
/** Snow older than this has settled: it isn't counted as fresh. */
const FRESH_DAYS = 7;
/** Keep trying to work out the snow for this long. */
const SNOW_RETRY_MS = 3 * HOUR_MS;

/** Snow that fell on a closed run that's worth an alert, inches. Also in ACTIVITY_HINT. */
const ALERT_IN = 3;
const ALERT_FROM = 6;
/** An opening found overnight is told in the morning; after this it's old news. */
const ALERT_MAX_AGE_MS = 14 * HOUR_MS;

/** On the mountain's page: openings this recent, with some snow or after a real closure. */
const SHOWN_MS = 7 * DAY_MS;
const SHOWN_MIN_IN = 1;
const SHOWN_MIN_CLOSED_MS = 2 * DAY_MS;
const SHOWN_GROUPS = 6;
/** Runs in one area opened within this long of each other are one entry. */
const TOGETHER_MS = 3 * HOUR_MS;

// ── Reading reports ──

/** Parts of a report that aren't ski runs, or are features built on one. Snowbird's summer trails are in "Mineral Basin Trails" and the like. */
const SKIP_AREA = /^(Mountain Biking|Cross Country Skiing|Hiking|Woodward Mountain Park)$| Trails$/;
const DIFFICULTY: Record<string, string> = { easiest: "easy", more_difficult: "intermediate", most_difficult: "advanced", extreme: "expert", extreme_terrain: "expert" };

/** Copper and Snowbird share a format, a Markdown table: Name | Sector | Status | Difficulty | … Notes in the last column may run over several lines. */
export function parseReport(text: string): ReportedRun[] {
  const runs = new Map<string, ReportedRun>();
  for (const line of text.split("\n")) {
    if (!line.startsWith("| ")) continue;
    const [, run, area, status, level] = line.split("|").map((c) => c.trim());
    const difficulty = DIFFICULTY[level];
    if (!run || !area || !difficulty || SKIP_AREA.test(area)) continue; // no difficulty: the header, or the coaster
    runs.set(`${area}|${run}`, { area, run, difficulty, open: status.toLowerCase() === "open" });
  }
  if (runs.size < 50) throw new Error(`the trail report has changed: only ${runs.size} runs found`);
  return [...runs.values()];
}

async function readReport(feed: Feed): Promise<ReportedRun[]> {
  const res = await fetch(feed.url, { signal: AbortSignal.timeout(TIMEOUT_MS), cache: "no-store" });
  if (!res.ok) throw new Error(`trail report ${res.status}`);
  return feed.parse(await res.text());
}

// ── Checking ──

/** Reads one mountain's report, saves what changed, and tells people what opened. */
export async function checkRuns(slug: string, now = Date.now()): Promise<void> {
  const reported = await readReport(FEEDS[slug]);
  const at = new Date(now);
  const before = new Map((await prisma.runStatus.findMany({ where: { mountain: slug } })).map((r) => [`${r.area}|${r.run}`, r]));
  const last = Math.max(0, ...[...before.values()].map((r) => r.checkedAt.getTime()));
  const watching = now - last <= MAX_GAP_MS;

  const changed = reported.filter((r) => before.get(`${r.area}|${r.run}`)?.open !== r.open);
  const opened = changed.flatMap((r) => {
    const was = before.get(`${r.area}|${r.run}`);
    return r.open && was ? [{ ...r, closedAt: was.since, closedKnown: was.sinceKnown }] : [];
  });
  // Most of the mountain at once is the report being reset for a new day, not ropes dropping.
  const reset = opened.length > reported.length / 2;
  const openings = watching && !reset ? opened : [];

  await prisma.$transaction([
    ...changed.map(({ area, run, open, difficulty }) => {
      const state = { open, difficulty, since: at, sinceKnown: watching && before.has(`${area}|${run}`), checkedAt: at };
      return prisma.runStatus.upsert({ where: { mountain_area_run: { mountain: slug, area, run } }, create: { mountain: slug, area, run, ...state }, update: state });
    }),
    prisma.runStatus.updateMany({ where: { mountain: slug, OR: reported.map(({ area, run }) => ({ area, run })) }, data: { checkedAt: at } }),
    prisma.runOpening.createMany({ data: openings.map(({ area, run, difficulty, closedAt, closedKnown }) => ({ mountain: slug, area, run, difficulty, closedAt, closedKnown, openedAt: at })) }),
  ]);

  await addSnow(slug, now).catch((e) => console.warn("couldn't work out snow on opened runs:", e instanceof Error ? e.message : e));
  await tell(slug, now);
}

/** Estimates the snow that fell on newly opened runs while they were closed, with one forecast request for all of them. */
async function addSnow(slug: string, now: number) {
  const openings = await prisma.runOpening.findMany({ where: { mountain: slug, snowIn: null, openedAt: { gt: new Date(now - SNOW_RETRY_MS) } } });
  if (!openings.length) return;
  const place = (await listMountains()).find((m) => m.slug === slug);
  if (place?.lat == null || place.lon == null || place.summitM == null) return;
  const q = new URLSearchParams({
    latitude: String(place.lat),
    longitude: String(place.lon),
    elevation: String(place.summitM),
    hourly: "snowfall,precipitation,rain,temperature_2m,relative_humidity_2m,wind_speed_10m,wind_gusts_10m",
    models: modelsFor(place.lat, place.lon).join(","),
    past_days: String(FRESH_DAYS + 1),
    forecast_days: "1",
    timezone: "auto",
    precipitation_unit: "inch",
    wind_speed_unit: "mph",
  });
  const res = await fetch(`https://api.open-meteo.com/v1/forecast?${q}`, { signal: AbortSignal.timeout(TIMEOUT_MS), cache: "no-store" });
  if (!res.ok) throw new Error(`Open-Meteo ${res.status}`);
  const { parsed, utcOffsetSec } = parseLocation(await res.json(), place.summitM);
  // runs closed and opened together share an answer
  const groups = Map.groupBy(openings, (o) => `${o.closedAt.getTime()}:${o.openedAt.getTime()}`);
  for (const group of groups.values()) {
    const [{ closedAt, openedAt }] = group;
    const hours = Math.min(FRESH_DAYS * 24, Math.round((openedAt.getTime() - closedAt.getTime()) / HOUR_MS));
    const local = new Date(openedAt.getTime() + utcOffsetSec * 1000).toISOString().slice(0, 16);
    const snow = hours ? pastHoursMedian(parsed.models, utcOffsetSec, hours, local) : 0;
    if (snow != null) await prisma.runOpening.updateMany({ where: { id: { in: group.map((o) => o.id) } }, data: { snowIn: Math.round(snow * 10) / 10 } });
  }
}

/** Tells people who starred the mountain about runs that opened with snow on them, one entry for each part of it. */
async function tell(slug: string, now: number) {
  const { timeZone } = FEEDS[slug];
  const hour = localHour(now, timeZone);
  if (hour < ALERT_FROM || hour >= DAY_TO) return;
  const waiting = await prisma.runOpening.findMany({ where: { mountain: slug, handledAt: null, snowIn: { not: null } }, orderBy: { openedAt: "asc" } });
  if (!waiting.length) return;
  const open = await openRuns(slug);
  const byArea = Map.groupBy(
    waiting.filter((o) => o.snowIn! >= ALERT_IN && now - o.openedAt.getTime() <= ALERT_MAX_AGE_MS && open.has(`${o.area}|${o.run}`)),
    (o) => o.area,
  );
  const news = [...byArea].map(([area, list]): OpeningNews => {
    const most = list.reduce((a, b) => (b.snowIn! > a.snowIn! ? b : a));
    const one = new Set(list.map((o) => o.run)).size === 1;
    return {
      mountain: slug,
      area,
      snowIn: most.snowIn!,
      action: one ? `opened ${most.run}` : `opened runs in ${area}`,
      detail: `${isAtLeast(most) ? "At least" : "About"} ${snowInches(most.snowIn)}″ fell while ${one ? "it was" : "they were"} closed.`,
    };
  });
  if (news.length) {
    const fans = await prisma.favoriteMountain.findMany({ where: { mountain: slug, user: { suspendedAt: null, NOT: { notifyOff: { has: "opening" } } } }, select: { userId: true } });
    const today = new Date(now).toLocaleDateString("en-CA", { timeZone });
    for (const { userId } of fans) await announceOpenings(userId, news, today).catch((e) => console.error("opening alert failed", e));
  }
  await prisma.runOpening.updateMany({ where: { id: { in: waiting.map((o) => o.id) } }, data: { handledAt: new Date(now) } });
}

/** More fell than we counted: it was closed before we first looked, or for longer than snow stays fresh. */
const isAtLeast = (o: { closedAt: Date; closedKnown: boolean; openedAt: Date }) => !o.closedKnown || o.openedAt.getTime() - o.closedAt.getTime() > FRESH_DAYS * DAY_MS;

const localHour = (t: number, timeZone: string) => Number(new Date(t).toLocaleString("en-US", { timeZone, hour: "numeric", hourCycle: "h23" }));

const openRuns = async (slug: string) => new Set((await prisma.runStatus.findMany({ where: { mountain: slug, open: true }, select: { area: true, run: true } })).map((r) => `${r.area}|${r.run}`));

/** Checks every mountain with a report for as long as the server runs. */
export function startRunChecks() {
  const lastTry = new Map<string, number>();
  const check = async () => {
    for (const [slug, feed] of Object.entries(FEEDS)) {
      const now = Date.now();
      const hour = localHour(now, feed.timeZone);
      if ((hour < DAY_FROM || hour >= DAY_TO) && now - (lastTry.get(slug) ?? 0) < NIGHT_CHECK_MS) continue;
      lastTry.set(slug, now);
      await checkRuns(slug).catch((e) => console.warn(`run check failed for ${slug}:`, e instanceof Error ? e.message : e));
    }
  };
  setTimeout(check, 30_000).unref();
  setInterval(check, CHECK_MS).unref();
}

// ── Showing ──

export interface OpeningGroup {
  area: string;
  runs: { name: string; difficulty: string | null }[];
  /** When the last of them opened, by the mountain's clock: "Today 10:40 AM". */
  when: string;
  snowIn: number | null;
  /** More than `snowIn` fell. */
  atLeast: boolean;
}
export interface RunOpeningsData {
  open: number;
  total: number;
  checked: string;
  page: string;
  source: string;
  only: string | null;
  groups: OpeningGroup[];
}

/** What opened here lately and is still open, newest first. Null when we don't follow this mountain's report, or haven't yet. */
export async function runOpenings(slug: string, now = Date.now()): Promise<RunOpeningsData | null> {
  const feed = FEEDS[slug];
  if (!feed) return null;
  const [status, rows] = await Promise.all([
    prisma.runStatus.findMany({ where: { mountain: slug } }),
    prisma.runOpening.findMany({ where: { mountain: slug, openedAt: { gt: new Date(now - SHOWN_MS) } }, orderBy: { openedAt: "desc" } }),
  ]);
  if (!status.length) return null;
  const checkedAt = Math.max(...status.map((r) => r.checkedAt.getTime()));
  const current = status.filter((r) => r.checkedAt.getTime() === checkedAt); // the rest left the report
  const open = new Set(current.filter((r) => r.open).map((r) => `${r.area}|${r.run}`));

  const groups: (typeof rows)[] = [];
  for (const o of rows) {
    // the latest opening of a run is the one that counts
    if (!open.delete(`${o.area}|${o.run}`)) continue;
    if ((o.snowIn ?? 0) < SHOWN_MIN_IN && o.openedAt.getTime() - o.closedAt.getTime() < SHOWN_MIN_CLOSED_MS) continue;
    const group = groups.find(([g]) => g.area === o.area && g.openedAt.getTime() - o.openedAt.getTime() <= TOGETHER_MS);
    if (group) group.push(o);
    else groups.push([o]);
  }
  return {
    open: current.filter((r) => r.open).length,
    total: current.length,
    checked: clock(checkedAt, now, feed.timeZone),
    page: feed.page,
    source: feed.source,
    only: feed.only ?? null,
    groups: groups.slice(0, SHOWN_GROUPS).map((list) => {
      const most = list.reduce((a, b) => ((b.snowIn ?? -1) > (a.snowIn ?? -1) ? b : a));
      return {
        area: list[0].area,
        runs: list.map((o) => ({ name: o.run, difficulty: o.difficulty })),
        when: clock(list[0].openedAt.getTime(), now, feed.timeZone),
        snowIn: most.snowIn,
        atLeast: most.snowIn != null && isAtLeast(most),
      };
    }),
  };
}

export function clock(t: number, now: number, timeZone: string) {
  const day = (x: number) => new Date(x).toLocaleDateString("en-CA", { timeZone });
  const time = new Date(t).toLocaleTimeString("en-US", { timeZone, hour: "numeric", minute: "2-digit" });
  return `${day(t) === day(now) ? "Today" : new Date(t).toLocaleDateString("en-US", { timeZone, weekday: "long" })} ${time}`;
}
