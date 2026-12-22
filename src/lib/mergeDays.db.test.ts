import { beforeEach, describe, expect, it } from "vitest";
import { processGpx, type ProcessedDay } from "./analysis/process";
import type { TrackPoint } from "./analysis/types";
import { saveDay } from "./days";
import { prisma } from "./db";
import { ingestFile } from "./ingest";
import { mergeSameDaySessions } from "./mergeDays";
import { unpackPoints } from "./recording";
import { toGpx } from "./sample/generate";
import { setRunLike } from "./runs";
import { makeUser, parkCityDay, resetDb } from "./test/db";

beforeEach(resetDb);

const full = parkCityDay();
const slice = (from: number, to: number): TrackPoint[] => full.points.slice(Math.floor(full.points.length * from), Math.floor(full.points.length * to));
const processed = (pts: TrackPoint[]) => processGpx(toGpx(pts)).days[0];

async function save(userId: string, d: ProcessedDay) {
  const out = await saveDay(userId, d, "test", "a.gpx");
  if (out.status !== "saved") throw new Error("not saved");
  return out.day;
}

/** Gives a day one of everything people can attach to it. */
async function decorate(dayId: string, ownerId: string, fan: string, caption: string) {
  await prisma.dayPhoto.create({ data: { dayId, userId: ownerId, mimeType: "image/png", bytes: new Uint8Array([1]) } });
  await prisma.dayLike.create({ data: { dayId, userId: fan } });
  await prisma.comment.create({ data: { dayId, userId: fan, body: "nice" } });
  await prisma.shareLink.create({ data: { dayId, ownerId, code: `code-${dayId}` } });
  await prisma.skiDay.update({ where: { id: dayId }, data: { caption } });
}

const likedRuns = (dayId: string) => prisma.run.findMany({ where: { dayId, likeCount: { gt: 0 } }, include: { likes: true } });

describe("merging two sessions", () => {
  // The later session is the one merged into, so its runs all get new numbers
  it.each([["morning", 0], ["afternoon", 1]] as const)("keeps everything from both when merging into the %s", async (_, primary) => {
    const [me, fan, other] = [await makeUser("me"), await makeUser("fan"), await makeUser("other")];
    const days = [await save(me.id, processed(slice(0, 0.5))), await save(me.id, processed(slice(0.5, 1)))];
    await decorate(days[0].id, me.id, fan.id, "Morning laps.");
    await decorate(days[1].id, me.id, fan.id, "Afternoon pow.");
    await prisma.dayLike.create({ data: { dayId: days[1].id, userId: other.id } });
    const likes = await Promise.all(days.map((d) => prisma.run.findFirstOrThrow({ where: { dayId: d.id }, orderBy: { index: "desc" } })));
    for (const r of likes) await setRunLike(fan.id, r.id, true);
    await prisma.skiDay.update({ where: { id: days[0].id }, data: { visibility: "private" } });
    const history = await prisma.upload.create({ data: { userId: me.id, source: "web", fileName: "b.gpx", status: "imported", message: "", dayIds: JSON.stringify([days[1 - primary].id]) } });

    const r = await mergeSameDaySessions(me.id, days[primary].id, days[1 - primary].id);
    if (!r.ok) throw new Error(r.error);
    const id = r.day.id;

    expect(await prisma.skiDay.count()).toBe(1);
    expect(await prisma.dayPhoto.count({ where: { dayId: id } })).toBe(2);
    expect(await prisma.dayLike.count({ where: { dayId: id } })).toBe(2); // fan liked both sessions: one kudos
    expect(await prisma.comment.count({ where: { dayId: id } })).toBe(2);
    expect(await prisma.shareLink.count({ where: { dayId: id } })).toBe(2);
    expect(r.day.caption).toBe("Morning laps. Afternoon pow.");
    expect(r.day.visibility).toBe("private");
    expect(JSON.parse((await prisma.upload.findUniqueOrThrow({ where: { id: history.id } })).dayIds)).toEqual([id]);

    const liked = await likedRuns(id);
    expect(liked.map((x) => x.startedAt.getTime()).sort()).toEqual(likes.map((x) => x.startedAt.getTime()).sort());
    expect(liked.every((x) => x.likeCount === 1 && x.likes.length === 1)).toBe(true);
  });

  it("matches the stats of the day recorded in one go", async () => {
    const me = await makeUser();
    const [a, b] = [await save(me.id, processed(slice(0, 0.5))), await save(me.id, processed(slice(0.5, 1)))];
    const r = await mergeSameDaySessions(me.id, a.id, b.id);
    if (!r.ok) throw new Error(r.error);
    const whole = processed(full.points).stats;
    expect(r.day.verticalM).toBeCloseTo(whole.verticalM, 0);
    expect(r.day.maxSpeedMps).toBeCloseTo(whole.maxSpeedMps, 1);
    expect(r.day.runCount).toBe(whole.runCount);
  });

  it("still merges days saved before full recordings were kept, without inventing a top speed", async () => {
    const me = await makeUser();
    const [a, b] = [await save(me.id, processed(slice(0, 0.5))), await save(me.id, processed(slice(0.5, 1)))];
    await prisma.dayRecording.deleteMany();
    const r = await mergeSameDaySessions(me.id, a.id, b.id);
    if (!r.ok) throw new Error(r.error);
    expect(r.day.maxSpeedMps).toBe(Math.max(a.maxSpeedMps, b.maxSpeedMps));
  });
});

describe("uploading a longer copy of a saved day", () => {
  const upload = (userId: string, pts: TrackPoint[]) => ingestFile(userId, "day.gpx", Buffer.from(toGpx(pts)), "web");

  it("updates the day in place and keeps what's attached to it", async () => {
    const [me, fan] = [await makeUser("me"), await makeUser("fan")];
    const half = (await upload(me.id, slice(0, 0.5))).saved[0];
    await decorate(half.id, me.id, fan.id, "Half day");
    const run = await prisma.run.findFirstOrThrow({ where: { dayId: half.id } });
    await setRunLike(fan.id, run.id, true);

    const again = await upload(me.id, full.points);
    expect(again.saved[0].id).toBe(half.id);
    expect(again.saved[0].verticalM).toBeGreaterThan(half.verticalM * 1.5);
    expect(again.notes[0]).toContain("updated your earlier upload");
    expect(await prisma.skiDay.count()).toBe(1);
    expect(await prisma.dayPhoto.count({ where: { dayId: half.id } })).toBe(1);
    expect((await likedRuns(half.id)).map((r) => r.startedAt)).toEqual([run.startedAt]);
    expect((await prisma.seasonTotal.findFirstOrThrow({ where: { userId: me.id } })).verticalM).toBeCloseTo(again.saved[0].verticalM, 3);
    const rec = await prisma.dayRecording.findUniqueOrThrow({ where: { dayId: half.id } });
    expect(unpackPoints(rec.points)).toHaveLength(full.points.length);
  });

  it("never replaces a longer day with a shorter one", async () => {
    const me = await makeUser();
    await upload(me.id, full.points);
    const r = await upload(me.id, slice(0, 0.5));
    expect(r.saved).toHaveLength(0);
    expect(r.notes[0]).toContain("already uploaded");
  });

  it("treats a longer recording from another device as a duplicate", async () => {
    const me = await makeUser();
    const first = (await upload(me.id, slice(0, 0.5))).saved[0];
    const otherDevice = full.points.map((p) => ({ ...p, lat: p.lat + 0.00008 })); // about 9 m off
    const r = await upload(me.id, otherDevice);
    expect(r.saved).toHaveLength(0);
    expect((await prisma.skiDay.findFirstOrThrow()).verticalM).toBe(first.verticalM);
  });
});
