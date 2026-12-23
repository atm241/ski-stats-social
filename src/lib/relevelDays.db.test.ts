import { beforeEach, describe, expect, it } from "vitest";
import { analyzeDay } from "./analysis/analyze";
import { downsample, processGpx, type ProcessedDay } from "./analysis/process";
import type { TrackPoint } from "./analysis/types";
import { analysisColumns, refreshSeasonTotal, saveDay } from "./days";
import { prisma } from "./db";
import { mergeSameDaySessions } from "./mergeDays";
import { unpackPoints } from "./recording";
import { relevelDays } from "./relevelDays";
import { setRunLike } from "./runs";
import { toGpx } from "./sample/generate";
import { makeUser, parkCityDay, resetDb, saveParkCityDay } from "./test/db";

beforeEach(resetDb);

const good = parkCityDay();
const cut = good.points.length >> 1;
/** The same day, with the watch paused at lunch and its altitude 489 m too high from then on. */
const brokenPoints: TrackPoint[] = good.points.map((p, i) => (i < cut ? p : { ...p, t: p.t + 3600_000, ele: p.ele + 489 }));
const processed = (pts: TrackPoint[]): ProcessedDay => processGpx(toGpx(pts)).days[0];
const near = (a: number, b: number, share = 0.05) => expect(Math.abs(a - b)).toBeLessThan(b * share);

async function save(userId: string, d: ProcessedDay) {
  const out = await saveDay(userId, d, "test");
  if (out.status !== "saved") throw new Error("not saved");
  return out.day;
}

/** Puts a day back to how it was saved before altitude was checked. */
async function saveUnchecked(userId: string, keepRecording: boolean) {
  const { id } = await save(userId, processed(brokenPoints));
  const pts = processed(brokenPoints).points;
  const day = await prisma.skiDay.update({ where: { id }, data: analysisColumns(analyzeDay(pts), downsample(pts)) });
  if (!keepRecording) await prisma.dayRecording.delete({ where: { dayId: id } });
  await refreshSeasonTotal(userId, day.seasonKey);
  return day;
}

describe("altitude jumps", () => {
  it("are corrected when a day is saved, keeping the recording as it was", async () => {
    const day = await save((await makeUser()).id, processed(brokenPoints));
    expect(Math.abs(day.peakEleM - good.stats.peakEleM)).toBeLessThan(25);
    near(day.verticalM, good.stats.verticalM);
    const { points } = await prisma.dayRecording.findUniqueOrThrow({ where: { dayId: day.id } });
    expect(unpackPoints(points).at(-1)!.ele).toBeCloseTo(brokenPoints.at(-1)!.ele, 0);
    expect((await relevelDays({ apply: false })).changed).toEqual([]);
  });

  it("are corrected when sessions are merged", async () => {
    const me = await makeUser();
    const [a, b] = [await save(me.id, processed(brokenPoints.slice(0, cut))), await save(me.id, processed(brokenPoints.slice(cut)))];
    const r = await mergeSameDaySessions(me.id, a.id, b.id);
    if (!r.ok) throw new Error(r.error);
    expect(Math.abs(r.day.peakEleM - good.stats.peakEleM)).toBeLessThan(25);
  });

  it.each([["full recording", true], ["thinned track", false]])("in saved days are corrected from the %s", async (_, keepRecording) => {
    const [me, fan] = [await makeUser(), await makeUser()];
    const old = await saveUnchecked(me.id, keepRecording);
    const run = await prisma.run.findFirstOrThrow({ where: { dayId: old.id } });
    await setRunLike(fan.id, run.id, true);
    expect(old.peakEleM).toBeGreaterThan(good.stats.peakEleM + 200);

    const preview = await relevelDays({ apply: false });
    expect(preview.changed.map((c) => c.id)).toEqual([old.id]);
    expect((await prisma.skiDay.findUniqueOrThrow({ where: { id: old.id } })).peakEleM).toBe(old.peakEleM);

    await relevelDays({ apply: true });
    const day = await prisma.skiDay.findUniqueOrThrow({ where: { id: old.id } });
    expect(Math.abs(day.peakEleM - good.stats.peakEleM)).toBeLessThan(25);
    near(day.verticalM, good.stats.verticalM);
    near(day.distanceM, good.stats.distanceM);
    near(day.maxSpeedMps, old.maxSpeedMps, 0.01);
    expect([day.runCount, day.liftCount]).toEqual([good.stats.runCount, good.stats.liftCount]);
    expect((await prisma.seasonTotal.findFirstOrThrow({ where: { userId: me.id } })).verticalM).toBeCloseTo(day.verticalM);
    expect(await prisma.runLike.count({ where: { run: { dayId: day.id } } })).toBe(1);

    expect((await relevelDays({ apply: true })).changed).toEqual([]);
  });

  it("leaves good days alone", async () => {
    await saveParkCityDay((await makeUser()).id);
    expect(await relevelDays({ apply: true })).toEqual({ checked: 1, changed: [] });
  });
});
