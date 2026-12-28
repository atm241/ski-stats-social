import { beforeEach, expect, it } from "vitest";
import { activity, unreadCount } from "./activity";
import { prisma } from "./db";
import { setFavorite } from "./favorites";
import { setFollowing } from "./people";
import { removeRopeReport, reportRope, ropeReports } from "./ropeReports";
import { blockUserByUsername } from "./safety";
import { makeUser, resetDb } from "./test/db";

const RUN = "Alf's High Rustler";
const user = (id: string) => prisma.user.findUniqueOrThrow({ where: { id } });
const told = async (id: string) => (await activity(await user(id))).filter((n) => n.kind === "opening").map((n) => `${n.who} ${n.action}. ${n.detail}`);

beforeEach(resetDb);

it("tells friends and people who starred the mountain, once per run a day", async () => {
  const [ann, bob, cat, dan] = [await makeUser("ann"), await makeUser("bob"), await makeUser("cat"), await makeUser("dan")];
  await setFollowing(ann, "bob", true);
  await setFollowing(bob, "ann", true);
  await setFavorite(cat.id, "snowbird-alta", true);
  expect(await reportRope(ann.id, "snowbird-alta", RUN)).toEqual({ ok: true });
  expect(await reportRope(ann.id, "snowbird-alta", RUN)).toEqual({ ok: true });
  expect(await reportRope(dan.id, "snowbird-alta", RUN)).toEqual({ ok: true });
  for (const id of [bob.id, cat.id]) expect(await told(id)).toEqual([`Snowbird & Alta opened ${RUN}. Ann reported it.`]);
  expect(await told(dan.id)).toEqual([]);

  const [shown, ...rest] = await ropeReports("snowbird-alta", ann);
  expect(rest).toEqual([]);
  expect(shown).toMatchObject({ run: RUN, by: [{ username: "ann" }, { username: "dan" }] });
  expect(shown.mineId).not.toBeNull();
  expect(await ropeReports("snowbird-alta", null)).toEqual([]);
});

it("can be taken back, only by whoever reported it", async () => {
  const [ann, cat] = [await makeUser("ann"), await makeUser("cat")];
  await setFavorite(cat.id, "deer-valley", true);
  await reportRope(ann.id, "deer-valley", "Stein's Way");
  const [{ mineId }] = await ropeReports("deer-valley", ann);
  expect(await removeRopeReport(cat.id, "deer-valley", mineId!)).toBe(false);
  expect(await unreadCount(await user(cat.id))).toBe(1);
  expect(await removeRopeReport(ann.id, "deer-valley", mineId!)).toBe(true);
  expect(await ropeReports("deer-valley", cat)).toEqual([]);
  expect(await told(cat.id)).toEqual([]);
});

it("takes only runs on the map, and hides people you've blocked", async () => {
  const [ann, cat] = [await makeUser("ann"), await makeUser("cat")];
  await setFavorite(cat.id, "snowbird-alta", true);
  expect(await reportRope(ann.id, "brighton-solitude", "Free beer")).toHaveProperty("error");
  expect(await reportRope(ann.id, "nowhere", RUN)).toHaveProperty("error");
  await blockUserByUsername(cat.id, "ann");
  await reportRope(ann.id, "snowbird-alta", RUN);
  expect(await ropeReports("snowbird-alta", cat)).toEqual([]);
  expect(await told(cat.id)).toEqual([]);
});
