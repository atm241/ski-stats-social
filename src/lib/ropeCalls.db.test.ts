import { beforeEach, describe, expect, it, vi } from "vitest";
import { activity, setNotify } from "./activity";
import { prisma } from "./db";
import { setFavorite } from "./favorites";
import { atLocal, makeCalls, ropeCalls, settleCalls, tellSunday } from "./ropeCalls";
import { reportRope } from "./ropeReports";
import { answerWatch, checkWatches, runWatches, watchRun } from "./runWatches";
import { addDays } from "./skiPlansShared";
import { weekday } from "./snowReportShared";
import { makeUser, resetDb } from "./test/db";

const ZONE = "America/Denver";
const HOUR = 3_600_000;
const sky = vi.hoisted(() => ({ inPerHour: 0.05, gust: 15, depthIn: 60, start: 0, down: false }));
vi.mock("./summit", async (original) => ({
  ...(await original<typeof import("./summit")>()),
  summit: async () => {
    if (sky.down) throw new Error("no forecast");
    const time = Array.from({ length: 13 * 24 }, (_, i) => new Date(sky.start + i * 3_600_000).toISOString().slice(0, 16));
    const all = (v: number) => time.map(() => v);
    // precipitation at -8°C with no wind to pack it
    return { utcOffsetSec: -7 * 3600, depthIn: sky.depthIn, models: { gfs_seamless: { time, snow: all(sky.inPerHour), precip: all(sky.inPerHour / 14), tempC: all(-8), freezeFt: all(0), wind: all(0), gust: all(sky.gust) } } };
  },
}));

/** The latest Sunday that's over, so alerts' own age limits are the only thing that differs from real time. */
const SUNDAY = (() => {
  let d = new Date(Date.now() - 24 * HOUR).toLocaleDateString("en-CA", { timeZone: ZONE });
  while (weekday(d) !== "Sunday") d = addDays(d, -1);
  return d;
})();
const MONDAY = addDays(SUNDAY, 1);
const at = (date: string, hour: number) => atLocal(date, hour, ZONE);
const EVENING = at(SUNDAY, 20);
const user = (id: string) => prisma.user.findUniqueOrThrow({ where: { id } });

const BOWL = ["Rattler", "Alicante", "Iron Mask"];
/** Copper as we last read it. */
async function status(checkedAt: number, runs: { run: string; open?: boolean; since: number; sinceKnown?: boolean }[]) {
  await prisma.runStatus.deleteMany();
  await prisma.runStatus.createMany({ data: runs.map(({ since, ...r }) => ({ mountain: "copper", area: "Copper Bowl", open: false, sinceKnown: true, ...r, since: new Date(since), checkedAt: new Date(checkedAt) })) });
}
const opening = (run: string, openedAt: number, closedAt: number) => prisma.runOpening.create({ data: { mountain: "copper", area: "Copper Bowl", run, closedAt: new Date(closedAt), closedKnown: true, openedAt: new Date(openedAt) } });
const settled = async () => (await prisma.ropeCall.findMany({ where: { settledAt: { not: null } } })).map((c) => [c.date, c.opened, c.openedRuns]);

beforeEach(async () => {
  await resetDb();
  Object.assign(sky, { inPerHour: 0.05, gust: 15, depthIn: 60, down: false, start: Date.parse(`${addDays(SUNDAY, -8)}T00:00:00Z`) });
  const row = (n: string, s: string) => `| ${n} | Copper Bowl | ${s} | extreme | x | x | x |`;
  vi.stubGlobal("fetch", async () => new Response([...Array.from({ length: 60 }, (_, i) => row(`Filler ${i}`, "open")), ...BOWL.map((n) => row(n, "expected"))].join("\n")));
});

const shutSince = at(addDays(SUNDAY, -2), 12);

describe("making calls", () => {
  it("calls the next two mornings once, for areas shut all day", async () => {
    await status(EVENING, BOWL.map((run) => ({ run, since: shutSince })));
    await makeCalls("copper", EVENING);
    await makeCalls("copper", EVENING + HOUR);
    const calls = await prisma.ropeCall.findMany({ orderBy: { date: "asc" } });
    expect(calls.map((c) => c.date)).toEqual([MONDAY, addDays(SUNDAY, 2)]);
    expect(calls[0]).toMatchObject({ area: "Copper Bowl", closedRuns: 3, expected: 3, gustMph: 15 });
    expect(calls[0].chance).toBeGreaterThan(calls[1].chance);
    expect(calls[1].snowIn).toBeGreaterThan(calls[0].snowIn);
  });

  it("skips an area that only closed this afternoon, or has too few runs shut", async () => {
    await status(EVENING, [...BOWL.slice(0, 2).map((run) => ({ run, since: shutSince })), { run: "Iron Mask", since: at(SUNDAY, 15) }]);
    await makeCalls("copper", EVENING);
    expect(await prisma.ropeCall.count()).toBe(0);
  });

  it("waits for a fresh trail report and a forecast instead of guessing", async () => {
    await status(EVENING - 3 * HOUR, BOWL.map((run) => ({ run, since: shutSince })));
    await expect(makeCalls("copper", EVENING)).rejects.toThrow("lately");
    await status(EVENING, BOWL.map((run) => ({ run, since: shutSince })));
    sky.down = true;
    await expect(makeCalls("copper", EVENING)).rejects.toThrow("forecast");
    expect(await prisma.ropeCall.count()).toBe(0);
  });
});

describe("settling", () => {
  beforeEach(async () => {
    await status(EVENING, BOWL.map((run) => ({ run, since: shutSince })));
    await makeCalls("copper", EVENING);
  });
  const nine = at(MONDAY, 9);
  const noon = at(MONDAY, 12);

  it("counts 3 runs open by 11, and only the day that's over", async () => {
    await status(at(MONDAY, 10), BOWL.map((run) => ({ run, open: true, since: nine })));
    for (const run of BOWL) await opening(run, nine, shutSince);
    await settleCalls("copper", at(MONDAY, 10));
    expect(await settled()).toEqual([]);
    await prisma.runStatus.updateMany({ data: { checkedAt: new Date(noon) } });
    await settleCalls("copper", noon);
    expect(await settled()).toEqual([[MONDAY, true, 3]]);
    // open since Monday isn't news on Tuesday
    const tuesday = at(addDays(MONDAY, 1), 12);
    await prisma.runStatus.updateMany({ data: { checkedAt: new Date(tuesday) } });
    await settleCalls("copper", tuesday);
    expect((await settled()).sort()).toEqual([
      [MONDAY, true, 3],
      [addDays(MONDAY, 1), false, 0],
    ]);
  });

  it("doesn't count late openings, or runs that were open the day before", async () => {
    await status(noon, BOWL.map((run) => ({ run, open: true, since: run === "Rattler" ? at(MONDAY, 11) + 1 : nine })));
    await opening("Rattler", at(MONDAY, 11) + 1, shutSince);
    await opening("Alicante", nine, shutSince);
    await opening("Iron Mask", nine, at(SUNDAY, 16));
    await settleCalls("copper", noon);
    expect(await settled()).toEqual([[MONDAY, false, 1]]);
  });

  it("leaves a call out of the record when nobody was looking", async () => {
    await status(noon, BOWL.map((run) => ({ run, open: true, since: noon, sinceKnown: false })));
    await settleCalls("copper", noon);
    expect(await settled()).toEqual([[MONDAY, null, 0]]);
  });

  it("gives up after a day without a reading", async () => {
    await settleCalls("copper", noon);
    expect(await settled()).toEqual([]);
    await settleCalls("copper", at(MONDAY, 18));
    expect(await settled()).toEqual([[MONDAY, null, 0]]);
  });

  it("shows calls until they're over, then the record", async () => {
    expect((await ropeCalls(EVENING)).days.map((d) => [d.date, d.calls.length])).toEqual([
      [MONDAY, 1],
      [addDays(MONDAY, 1), 1],
    ]);
    await status(noon, BOWL.map((run) => ({ run, since: shutSince })));
    await settleCalls("copper", noon);
    const later = await ropeCalls(noon);
    expect(later.days.map((d) => d.date)).toEqual([addDays(MONDAY, 1)]);
    expect(later.score).toMatchObject({ calls: 1, opened: 0 });
    expect(later.past).toMatchObject([{ name: "Copper Mountain", area: "Copper Bowl", date: MONDAY, opened: false }]);
  });
});

it("tells people on Sunday about the best bet at a favorite, once", async () => {
  const [ann, bob, cat] = [await makeUser("ann"), await makeUser("bob"), await makeUser("cat")];
  await setFavorite(ann.id, "copper", true);
  await setFavorite(cat.id, "copper", true);
  await setNotify(cat, "call", false);
  await status(EVENING, BOWL.map((run) => ({ run, since: shutSince })));
  await makeCalls("copper", EVENING);
  await tellSunday(EVENING);
  await tellSunday(EVENING);
  const [note, ...rest] = await activity(await user(ann.id));
  expect(rest).toEqual([]);
  expect(note).toMatchObject({ kind: "call", who: "Copper Mountain", action: "may open Copper Bowl Monday", mountain: "copper" });
  expect(note.detail).toMatch(/^\d+% chance by 11 AM\. About \d+″ of new snow on it by then\.$/);
  expect(await activity(await user(bob.id))).toEqual([]);
  expect(await prisma.notification.count({ where: { userId: cat.id } })).toBe(0);
});

describe("watched runs", () => {
  const DALY = ["deer-valley", "Daly Chute 5"] as const;

  it("have to be real runs whose status we can't read", async () => {
    const ann = await makeUser("ann");
    expect(await watchRun(ann.id, "deer-valley", "Nope", 50)).toHaveProperty("error");
    expect(await watchRun(ann.id, ...DALY, 0)).toHaveProperty("error");
    expect(await watchRun(ann.id, ...DALY, 50)).toEqual({ ok: true });
    expect(await watchRun(ann.id, ...DALY, 55)).toEqual({ ok: true });
    expect(await prisma.runWatch.findMany()).toMatchObject([{ depthIn: 55 }]);
  });

  it("are announced when ready, once a storm, and scored by the watcher", async () => {
    const [ann, bob] = [await makeUser("ann"), await makeUser("bob")];
    await watchRun(ann.id, ...DALY, 50);
    Object.assign(sky, { depthIn: 40, inPerHour: 0.1 });
    await checkWatches(EVENING);
    expect((await runWatches(ann, EVENING))[0]).toMatchObject({ why: ["40″ on the ground nearby, waiting for 50″"], said: 0 });
    sky.depthIn = 60;
    await checkWatches(EVENING);
    await checkWatches(EVENING + 24 * HOUR);
    const notes = await activity(await user(ann.id));
    expect(notes.map((n) => `${n.who} ${n.action}`)).toEqual(["Deer Valley Resort may open Daly Chute 5 tomorrow"]);
    expect((await runWatches(ann, EVENING))[0].ask).toEqual([]);

    const [w] = await runWatches(ann, at(MONDAY, 12));
    expect(w.ask).toMatchObject([{ date: MONDAY }]);
    await answerWatch(bob.id, w.ask[0].id, true);
    expect((await runWatches(ann, at(MONDAY, 12)))[0].opened).toBe(0);
    await answerWatch(ann.id, w.ask[0].id, false);
    expect((await runWatches(ann, at(MONDAY, 12)))[0]).toMatchObject({ ask: [], said: 1, opened: 0, stayedShut: 1 });
  });

  it("are settled by anyone's rope drop report that day", async () => {
    const [ann, bob] = [await makeUser("ann"), await makeUser("bob")];
    await watchRun(ann.id, ...DALY, 50);
    const today = new Date().toLocaleDateString("en-CA", { timeZone: ZONE });
    const { id } = await prisma.runWatch.findFirstOrThrow();
    await prisma.runWatchCall.create({ data: { watchId: id, date: today, depthIn: 60, snowIn: 8, gustMph: 10 } });
    await reportRope(bob.id, ...DALY);
    expect((await runWatches(ann))[0]).toMatchObject({ said: 1, opened: 1, ask: [] });
  });
});
