import { beforeEach, describe, expect, it, vi } from "vitest";
import { activity, setNotify, unreadCount } from "./activity";
import { prisma } from "./db";
import { favoritesFor, setFavorite } from "./favorites";
import { checkPowder } from "./powderAlerts";
import type { MountainSnow, SnowReport } from "./snowReportShared";
import { makeUser, resetDb, saveParkCityDay } from "./test/db";

const report = vi.hoisted(() => ({ current: null as SnowReport | null, asked: 0 }));
vi.mock("./snowReport", () => ({
  snowReport: async () => {
    report.asked++;
    return report.current;
  },
}));

const DAY = 86_400_000;
/** 10am on the mountain. */
const morning = () => Math.floor(Date.now() / DAY) * DAY + 10 * 3_600_000;
const user = (id: string) => prisma.user.findUniqueOrThrow({ where: { id } });
const told = async (id: string) => (await activity(await user(id))).map((n) => `${n.who} ${n.action}`);

function forecast(inches: Record<string, number>) {
  const mountains = Object.entries(inches).map(
    ([slug, next72In]): MountainSnow => ({
      slug,
      past24In: 0,
      next72In,
      next72MinIn: null,
      next72MaxIn: null,
      next7dIn: next72In,
      days: [
        { date: "2027-01-07", snowIn: 1 },
        { date: "2027-01-08", snowIn: next72In - 1 }, // a Friday
        { date: "2027-01-09", snowIn: 0 },
      ],
      utcOffsetSec: 0,
      snowingNow: false,
    }),
  );
  report.current = { updatedAt: Date.now(), mountains };
}

beforeEach(async () => {
  await resetDb();
  report.asked = 0;
});

describe("favorites", () => {
  it("are saved per person, and only for mountains we have", async () => {
    const [ann, bob] = [await makeUser("ann"), await makeUser("bob")];
    expect(await setFavorite(ann.id, "vail", true)).toBe(true);
    expect(await setFavorite(ann.id, "vail", true)).toBe(true);
    expect(await setFavorite(ann.id, "nowhere", true)).toBe(false);
    expect(await favoritesFor(ann.id)).toEqual({ favorites: ["vail"], suggested: [] });
    expect((await favoritesFor(bob.id)).favorites).toEqual([]);
    await setFavorite(ann.id, "vail", false);
    expect((await favoritesFor(ann.id)).favorites).toEqual([]);
  });

  it("suggests where you've skied until you have some", async () => {
    const ann = await makeUser("ann");
    await saveParkCityDay(ann.id);
    expect(await favoritesFor(ann.id)).toEqual({ favorites: [], suggested: ["park-city"] });
  });
});

describe("powder alerts", () => {
  it("tells people who starred a mountain that's due a lot, once per storm", async () => {
    const [ann, bob] = [await makeUser("ann"), await makeUser("bob")];
    await setFavorite(ann.id, "snowbird-alta", true);
    await setFavorite(ann.id, "vail", true);
    forecast({ "snowbird-alta": 14, vail: 3, taos: 20 });
    await checkPowder(morning());
    expect(await told(ann.id)).toEqual(["Snowbird & Alta is due about 14″"]);
    expect((await activity(await user(ann.id)))[0]).toMatchObject({ kind: "powder", mountain: "snowbird-alta", detail: "Over the next 3 days. Saturday morning looks best.", dayId: null });
    expect(await unreadCount(await user(ann.id))).toBe(1);
    expect(await told(bob.id)).toEqual([]);

    forecast({ "snowbird-alta": 18, vail: 9 });
    await checkPowder(morning() + DAY);
    expect((await told(ann.id)).sort()).toEqual(["Snowbird & Alta is due about 14″", "Vail is due about 9″"]);
  });

  it("waits for morning, and respects the switch", async () => {
    const ann = await makeUser("ann");
    await setFavorite(ann.id, "vail", true);
    forecast({ vail: 12 });
    await checkPowder(morning() - 7 * 3_600_000);
    expect(await prisma.notification.count()).toBe(0);
    await setNotify(await user(ann.id), "powder", false);
    await checkPowder(morning());
    expect(await prisma.notification.count()).toBe(0);
  });

  it("doesn't fetch a forecast when there's nobody to tell", async () => {
    await makeUser("ann");
    await checkPowder(morning());
    expect(report.asked).toBe(0);
  });
});
