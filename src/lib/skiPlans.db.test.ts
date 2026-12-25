import { beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "./db";
import { becomeFriends, setFollowing } from "./people";
import { blockUserByUsername } from "./safety";
import { localDate } from "./season";
import { clearSkiPlan, setSkiPlan, skiPlans } from "./skiPlans";
import { addDays } from "./skiPlansShared";
import { makeUser, resetDb, saveParkCityDay } from "./test/db";

vi.mock("./snowReport", () => ({ snowReport: async () => null })); // no weather over the network

beforeEach(resetDb);

const today = () => localDate(Date.now(), "America/Denver");
const seen = async (me: { id: string }) => (await skiPlans(me)).plans.map((p) => `${p.user.username} ${p.mountain}${p.mine ? " mine" : ""}`).sort();

describe("ski plans", () => {
  it("are seen by friends only, and never by anyone blocked or once someone is suspended", async () => {
    const [ann, bob, cat] = [await makeUser("ann"), await makeUser("bob"), await makeUser("cat")];
    await becomeFriends(ann.id, bob.id);
    await setFollowing(cat, "ann", true); // follows, but isn't followed back
    const date = addDays(today(), 2);
    expect(await setSkiPlan(ann.id, { date, mountain: "vail" })).toBeNull();
    await setSkiPlan(cat.id, { date, mountain: "taos" });

    expect(await seen(ann)).toEqual(["ann vail mine"]);
    expect(await seen(bob)).toEqual(["ann vail"]);
    expect(await seen(cat)).toEqual(["cat taos mine"]);
    expect((await skiPlans(bob)).friends).toBe(1);

    await prisma.user.update({ where: { id: ann.id }, data: { suspendedAt: new Date() } });
    expect(await seen(bob)).toEqual([]);
    await prisma.user.update({ where: { id: ann.id }, data: { suspendedAt: null } });
    await blockUserByUsername(bob.id, "ann");
    expect(await seen(bob)).toEqual([]);
    expect((await skiPlans(bob)).friends).toBe(0);
  });

  it("keep one mountain a day, and can be taken back", async () => {
    const ann = await makeUser("ann");
    const date = today();
    await setSkiPlan(ann.id, { date, mountain: "vail" });
    await setSkiPlan(ann.id, { date, mountain: "park-city" });
    expect(await seen(ann)).toEqual(["ann park-city mine"]);
    await clearSkiPlan(ann.id, date);
    expect(await seen(ann)).toEqual([]);
  });

  it("refuse days that are over or far off, and places we don't have", async () => {
    const ann = await makeUser("ann");
    const bad = [{ date: addDays(today(), -1), mountain: "vail" }, { date: addDays(today(), 15), mountain: "vail" }, { date: today(), mountain: "nowhere" }, { date: "2027-02-31", mountain: "vail" }, { date: "soon", mountain: "vail" }, {}];
    for (const input of bad) expect(await setSkiPlan(ann.id, input)).toEqual(expect.any(String));
    expect(await prisma.skiPlan.count()).toBe(0);
  });

  it("disappear once the day is over, and offer the mountains you ski most", async () => {
    const ann = await makeUser("ann");
    await saveParkCityDay(ann.id);
    await prisma.skiPlan.createMany({ data: [-1, -5].map((n) => ({ userId: ann.id, date: addDays(today(), n), mountainSlug: "vail" })) });
    const { plans, usual } = await skiPlans(ann);
    expect(plans).toEqual([]);
    expect(usual).toEqual(["park-city"]);
    await setSkiPlan(ann.id, { date: today(), mountain: "vail" });
    expect(await prisma.skiPlan.count()).toBe(2); // the oldest is deleted
  });
});
