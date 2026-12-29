import "server-only";
import type { User } from "@/generated/prisma/client";
import { announceCall } from "./activity";
import { runCatalog } from "./completion";
import { prisma } from "./db";
import { listMountains, loadMountain } from "./mountain/registry";
import { notReady } from "./ropeCallsShared";
import { placeOf } from "./ropeReports";
import { hiddenUserIds } from "./safety";
import { addDays } from "./skiPlansShared";
import { snowInches } from "./snowReportShared";
import { dateIn, morningGust, stormIn, type Summit, summit } from "./summit";
import { pastHoursMedian } from "./weatherShared";

/**
 * Runs people watch at mountains whose status we can't read, such as Daly Chute 5. The evening before,
 * we say when the weather looks right. Whether it opened comes from the watcher or a rope drop report.
 */

const MAX_WATCHES = 10;
/** One alert per storm. */
const QUIET_DAYS = 4;
const FRESH_HOURS = 72;
const ASK_ROWS = 3;

const localDate = (t: number, s: Summit) => new Date(t + s.utcOffsetSec * 1000).toISOString().slice(0, 10);

/** What tomorrow looks like for a watched run. */
function outlook(s: Summit, needsIn: number, now: number) {
  const date = addDays(localDate(now, s), 1);
  const freshIn = pastHoursMedian(s.models, s.utcOffsetSec, FRESH_HOURS, `${date}T06:00`);
  const storm = stormIn(s, date);
  const gustMph = morningGust(s, date);
  if (freshIn == null || storm == null || gustMph == null) return null;
  return { date, freshIn, gustMph, depthIn: s.depthIn, why: notReady({ depthIn: s.depthIn, needsIn, freshIn, stormIn: storm, gustMph }) };
}

/** Tells people whose run looks ready for tomorrow, and saves that we said so. */
export async function checkWatches(now = Date.now()): Promise<void> {
  const watches = await prisma.runWatch.findMany({ where: { user: { suspendedAt: null, NOT: { notifyOff: { has: "call" } } } }, include: { calls: { orderBy: { date: "desc" }, take: 1 } } });
  for (const [mountain, list] of Map.groupBy(watches, (w) => w.mountain)) {
    const s = await summit(mountain).catch(() => null);
    for (const w of list) {
      const o = s && outlook(s, w.depthIn, now);
      if (!o || o.why.length || (w.calls[0] && w.calls[0].date > addDays(o.date, -QUIET_DAYS))) continue;
      const { count } = await prisma.runWatchCall.createMany({ data: { watchId: w.id, date: o.date, depthIn: o.depthIn!, snowIn: o.freshIn, gustMph: o.gustMph }, skipDuplicates: true });
      if (!count) continue;
      await announceCall(w.userId, {
        key: `watch:${w.id}:${o.date}`,
        mountain,
        snowIn: o.freshIn,
        action: `may open ${w.run} tomorrow`,
        detail: `${snowInches(o.freshIn)}″ in 3 days, ${o.depthIn}″ on the ground nearby and gusts to ${Math.round(o.gustMph)} mph.`,
      }).catch((e) => console.error("run watch alert failed", e));
    }
  }
}

/** Fills in the answers rope drop reports already give. */
async function settleFromReports(me: Pick<User, "id">) {
  const open = await prisma.runWatchCall.findMany({ where: { opened: null, watch: { userId: me.id } }, include: { watch: true } });
  if (!open.length) return;
  const hidden = await hiddenUserIds(me.id);
  for (const c of open) {
    const reports = await prisma.ropeReport.findMany({
      where: { mountain: c.watch.mountain, run: c.watch.run, userId: { notIn: [...hidden] }, createdAt: { gte: new Date(`${c.date}T00:00:00Z`), lt: new Date(`${addDays(c.date, 2)}T00:00:00Z`) } },
      select: { createdAt: true },
    });
    const place = await placeOf(c.watch.mountain);
    if (place && reports.some((r) => dateIn(r.createdAt.getTime(), place.timeZone) === c.date)) await prisma.runWatchCall.update({ where: { id: c.id }, data: { opened: true } });
  }
}

export interface WatchView {
  id: string;
  mountain: string;
  mountainName: string;
  run: string;
  difficulty: string | null;
  depthIn: number;
  /** Why it doesn't look ready for tomorrow; empty when it does. Null when there's no forecast. */
  why: string[] | null;
  /** Days we said it looked ready and don't know how it went. */
  ask: { id: string; date: string }[];
  said: number;
  opened: number;
  stayedShut: number;
}

export async function runWatches(me: Pick<User, "id"> | null, now = Date.now()): Promise<WatchView[]> {
  if (!me) return [];
  await settleFromReports(me);
  const [watches, mountains] = await Promise.all([prisma.runWatch.findMany({ where: { userId: me.id }, include: { calls: { orderBy: { date: "desc" } } }, orderBy: { createdAt: "asc" } }), listMountains()]);
  return Promise.all(
    watches.map(async (w) => {
      const [s, data] = await Promise.all([summit(w.mountain).catch(() => null), loadMountain(w.mountain)]);
      const today = s ? localDate(now, s) : new Date(now).toISOString().slice(0, 10);
      return {
        id: w.id,
        mountain: w.mountain,
        mountainName: mountains.find((m) => m.slug === w.mountain)?.name ?? w.mountain,
        run: w.run,
        difficulty: runCatalog(data).get(w.run) ?? null,
        depthIn: w.depthIn,
        why: (s && outlook(s, w.depthIn, now)?.why) ?? null,
        ask: w.calls.filter((c) => c.opened == null && c.date <= today).slice(0, ASK_ROWS).map(({ id, date }) => ({ id, date })),
        said: w.calls.length,
        opened: w.calls.filter((c) => c.opened).length,
        stayedShut: w.calls.filter((c) => c.opened === false).length,
      };
    }),
  );
}

// ── Changing ──

export type WatchResult = { error: string } | { ok: true };

/** Starts watching a run, or changes how much snow it needs. */
export async function watchRun(userId: string, mountain: string, run: string, depthIn: number): Promise<WatchResult> {
  if (!(await listMountains()).some((m) => m.slug === mountain) || !runCatalog(await loadMountain(mountain)).has(run)) return { error: "Pick a run from the list." };
  if (!Number.isInteger(depthIn) || depthIn < 1 || depthIn > 300) return { error: "Enter a snow depth from 1 to 300 inches." };
  if (await prisma.runStatus.count({ where: { mountain, run } })) return { error: "We follow that run already. Star the mountain to hear when it opens." };
  const key = { userId_mountain_run: { userId, mountain, run } };
  if (!(await prisma.runWatch.findUnique({ where: key })) && (await prisma.runWatch.count({ where: { userId } })) >= MAX_WATCHES) return { error: `You can watch up to ${MAX_WATCHES} runs.` };
  await prisma.runWatch.upsert({ where: key, create: { userId, mountain, run, depthIn }, update: { depthIn } });
  return { ok: true };
}

export const unwatchRun = (userId: string, id: string) => prisma.runWatch.deleteMany({ where: { id, userId } });

/** The watcher says whether it opened that day. */
export const answerWatch = (userId: string, callId: string, opened: boolean) => prisma.runWatchCall.updateMany({ where: { id: callId, watch: { userId } }, data: { opened } });
