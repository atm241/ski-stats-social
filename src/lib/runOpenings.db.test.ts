import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { activity, setNotify } from "./activity";
import { prisma } from "./db";
import { setFavorite } from "./favorites";
import { checkRuns, parseReport, runOpenings } from "./runOpenings";
import { makeUser, resetDb } from "./test/db";

const HOUR = 3_600_000;
const MIN = 60_000;
/** 10am in Colorado on the latest full day, so alerts' own age limits (which use the real clock) hold. */
const TEN = (() => {
  const day = new Date(Date.now() - 24 * HOUR).toLocaleDateString("en-CA", { timeZone: "America/Denver" });
  const noonUtc = Date.parse(`${day}T12:00:00Z`);
  const hour = Number(new Date(noonUtc).toLocaleString("en-US", { timeZone: "America/Denver", hour: "numeric", hourCycle: "h23" }));
  return noonUtc + (10 - hour) * HOUR;
})();

const FILLER = Array.from({ length: 60 }, (_, i) => `Filler ${i}`);
const BOWL = ["Rattler", "Alicante"];

/** Copper's table, as it really comes: notes that run onto a second line, bike trails, the coaster. */
function report(open: string[], fillerOpen = true) {
  const row = (name: string, area: string, isOpen: boolean, level = "most_difficult", notes = "N/A") => `| ${name} | ${area} | ${isOpen ? "open" : "closed"} | ${level} | not_groomed | size_rating, images | ${notes} |`;
  return [
    "Current status for Copper Colorado's trails is updated manually by on-site reporters.",
    "",
    "| Name | Sector | Status | Difficulty | Groom Status | Features | Additional Notes |",
    "|---|---|---|---|---|---|---|",
    ...FILLER.map((n) => row(n, "Center", fillerOpen, "more_difficult")),
    ...BOWL.map((n) => row(n, "Copper Bowl", open.includes(n))),
    row("Taco ", "Tucker Mountain", open.includes("Taco"), "extreme_terrain"),
    row("Rattler", "Mineral Basin Trails", true), // a summer trail, in Snowbird's
    row("Black Mamba", "Mountain Biking", open.includes("Black Mamba"), "most_difficult", "Must detour to Soil Test\nTech Trail"),
    row("Rocky Mountain Coaster", "Center", open.includes("Coaster"), "N/A"),
  ].join("\n");
}

const site = { report: "", inPerHour: 0.1, weatherDown: false };

/** The same steady snowfall for every hour Open-Meteo is asked about. */
function weather() {
  const start = Math.floor((TEN - 10 * 24 * HOUR) / HOUR) * HOUR;
  const time = Array.from({ length: 13 * 24 }, (_, i) => new Date(start + i * HOUR).toISOString().slice(0, 16));
  const all = (v: number) => time.map(() => v);
  const hourly = Object.fromEntries(
    Object.entries({ snowfall: site.inPerHour, precipitation: site.inPerHour / 10, rain: 0, temperature_2m: -8, relative_humidity_2m: 90, wind_speed_10m: 0, wind_gusts_10m: 0 }).map(([k, v]) => [`${k}_gfs_seamless`, all(v)]),
  );
  return { utc_offset_seconds: 0, hourly: { time, ...hourly } };
}

const at = async (t: number, open: string[], fillerOpen = true) => {
  site.report = report(open, fillerOpen);
  await checkRuns("copper", t);
};
/** Looks every hour with nothing changing, as the server does. */
const keepWatching = async (from: number, to: number, open: string[]) => {
  for (let t = from; t < to; t += HOUR) await at(t, open);
};
const told = async (id: string) => (await activity(await prisma.user.findUniqueOrThrow({ where: { id } }))).map((n) => `${n.who} ${n.action}`);

beforeEach(async () => {
  await resetDb();
  Object.assign(site, { inPerHour: 0.1, weatherDown: false });
  vi.stubGlobal("fetch", async (url: string) => {
    if (url.includes("coppercolorado")) return new Response(site.report);
    return site.weatherDown ? new Response("", { status: 429 }) : Response.json(weather());
  });
});
afterEach(() => void vi.unstubAllGlobals());

describe("trail reports", () => {
  it("gives ski runs, not bike trails or the coaster", () => {
    const runs = parseReport(report(["Taco"]));
    expect(runs).toHaveLength(63);
    expect(runs.find((r) => r.run === "Taco")).toEqual({ area: "Tucker Mountain", run: "Taco", difficulty: "expert", open: true, expected: false });
    expect(runs.find((r) => r.run === "Rattler")?.open).toBe(false);
  });

  it("is refused when it no longer looks like one", async () => {
    await at(TEN, []);
    site.report = "<html>Be right back</html>";
    await expect(checkRuns("copper", TEN + 5 * MIN)).rejects.toThrow("changed");
    expect(await prisma.runStatus.count({ where: { open: true } })).toBe(60);
  });
});

describe("rope drops", () => {
  it("shows what opened with the snow that fell while closed, and tells people who starred it once", async () => {
    const [ann, bob, cat] = [await makeUser("ann"), await makeUser("bob"), await makeUser("cat")];
    await setFavorite(ann.id, "copper", true);
    await setFavorite(cat.id, "copper", true);
    await setNotify(cat, "opening", false);
    await at(TEN - 49 * HOUR, BOWL);
    await at(TEN - 48 * HOUR, []);
    await keepWatching(TEN - 47 * HOUR, TEN, []);
    expect((await runOpenings("copper", TEN))?.groups).toEqual([]);

    await at(TEN, ["Rattler"]);
    await at(TEN + 5 * MIN, BOWL);
    const shown = (await runOpenings("copper", TEN + 6 * MIN))!;
    expect(shown).toMatchObject({ open: 62, total: 63, checked: "Today 10:05 AM" });
    expect(shown.groups).toHaveLength(1);
    expect(shown.groups[0]).toMatchObject({ area: "Copper Bowl", when: "Today 10:05 AM", atLeast: false });
    expect(shown.groups[0].runs.map((r) => r.name).sort()).toEqual(["Alicante", "Rattler"]);
    expect(shown.groups[0].snowIn).toBeGreaterThan(3);

    expect(await told(ann.id)).toEqual(["Copper Mountain opened Rattler"]);
    const [note] = await prisma.notification.findMany();
    expect(note.detail).toMatch(/^About \d+″ fell while it was closed\.$/);
    expect(await told(bob.id)).toEqual([]);
    expect(await told(cat.id)).toEqual([]);
  });

  it("says at least when it was closed before we first looked", async () => {
    const ann = await makeUser("ann");
    await setFavorite(ann.id, "copper", true);
    await keepWatching(TEN - 48 * HOUR, TEN, []);
    await at(TEN, BOWL);
    expect((await runOpenings("copper", TEN))!.groups[0].atLeast).toBe(true);
    expect(await told(ann.id)).toEqual(["Copper Mountain opened runs in Copper Bowl"]);
    expect((await prisma.notification.findFirstOrThrow()).detail).toMatch(/^At least \d+″ fell while they were closed\.$/);
  });

  it("stays quiet about a run that opens without new snow", async () => {
    const ann = await makeUser("ann");
    await setFavorite(ann.id, "copper", true);
    site.inPerHour = 0;
    await at(TEN - 20 * HOUR, BOWL);
    await keepWatching(TEN - 19 * HOUR, TEN, []);
    await at(TEN, BOWL);
    expect((await runOpenings("copper", TEN))!.groups).toEqual([]);
    expect(await told(ann.id)).toEqual([]);
  });

  it("doesn't take the morning reset, or a change after a long break, for rope drops", async () => {
    await keepWatching(TEN - 12 * HOUR, TEN, []);
    await at(TEN, [], false);
    await at(TEN + HOUR, [], true);
    expect(await prisma.runOpening.count()).toBe(0);
    await at(TEN + 6 * HOUR, BOWL);
    expect(await prisma.runOpening.count()).toBe(0);
    expect((await runOpenings("copper", TEN + 6 * HOUR))!.open).toBe(62);
  });

  it("waits for morning, and for the weather service", async () => {
    const ann = await makeUser("ann");
    await setFavorite(ann.id, "copper", true);
    const five = TEN - 5 * HOUR;
    await keepWatching(five - 48 * HOUR, five, []);
    site.weatherDown = true;
    await at(five, BOWL);
    site.weatherDown = false;
    await at(five + 30 * MIN, BOWL);
    expect(await told(ann.id)).toEqual([]);
    await at(five + 65 * MIN, BOWL);
    expect(await told(ann.id)).toEqual(["Copper Mountain opened runs in Copper Bowl"]);
  });

  it("drops a run from the list once it closes again", async () => {
    await keepWatching(TEN - 48 * HOUR, TEN, []);
    await at(TEN, BOWL);
    await at(TEN + HOUR, ["Rattler"]);
    expect((await runOpenings("copper", TEN + HOUR))!.groups[0].runs.map((r) => r.name)).toEqual(["Rattler"]);
  });
});
