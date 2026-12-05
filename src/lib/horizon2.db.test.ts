import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "./db";
import { dayDetail, WITH_TRACK } from "./dayRecord";
import { loadMountain } from "./mountain/registry";
import { becomeFriends } from "./people";
import { createConditionPulse, createLineCard, mountainLineCards, mountainPulses } from "./pulses";
import { createCrewSession, getCrewSession, leaveCrewSession, upsertCrewPing } from "./radar";
import { makeUser, resetDb, saveParkCityDay } from "./test/db";

beforeEach(resetDb);

describe("Horizon 2: Snow Pulses, Freeride Line Cards & Semantic Crew Radar", () => {
  it("enforces stash privacy and strict 48h GPS on-snow verification on Snow Pulses", async () => {
    const [owner, friend, stranger] = [await makeUser("owner"), await makeUser("friend"), await makeUser("stranger")];
    await becomeFriends(owner.id, friend.id);

    // Owner has not skied Park City in last 48h -> verifiedOnSnow must be false
    const p1 = await createConditionPulse(owner.id, "park-city", {
      zone: "McConkey's Bowl",
      tag: "powder",
      snowDepthCm: 25,
      visibility: "friends",
      notes: "Deep stash in the trees",
    });
    expect("pulse" in p1).toBe(true);
    if (!("pulse" in p1) || !p1.pulse) return;
    expect(p1.pulse.verifiedOnSnow).toBe(false);

    // Friends see crew-only stash; strangers and signed-out viewers do not
    expect(await mountainPulses("park-city", friend)).toHaveLength(1);
    expect(await mountainPulses("park-city", stranger)).toHaveLength(0);
    expect(await mountainPulses("park-city", null)).toHaveLength(0);

    // Give owner a Park City SkiDay ended 2 hours ago -> next pulse gets verifiedOnSnow = true!
    const day = await saveParkCityDay(owner.id);
    await prisma.skiDay.update({ where: { id: day.id }, data: { endedAt: new Date(Date.now() - 2 * 3600_000) } });

    const p2 = await createConditionPulse(owner.id, "park-city", {
      zone: "McConkey's Bowl",
      tag: "chalk",
      visibility: "public",
    });
    expect("pulse" in p2).toBe(true);
    if ("pulse" in p2 && p2.pulse) expect(p2.pulse.verifiedOnSnow).toBe(true);
  });

  it("extracts real LiDAR pitch & aspect for Line Cards and respects private stashes", async () => {
    const [owner, stranger] = [await makeUser("owner"), await makeUser("stranger")];
    const c1 = await createLineCard(owner.id, "park-city", {
      name: "McConkey's Main Line",
      trailRef: "McConkey's Bowl",
      visibility: "public",
      notes: "Enter skier's right off the ridge",
    });
    const c2 = await createLineCard(owner.id, "park-city", {
      name: "Secret Aspen Glade",
      visibility: "private",
    });
    expect("card" in c1 && "card" in c2).toBe(true);
    if ("card" in c1 && c1.card) {
      expect(c1.card.maxPitchDeg).toBeGreaterThan(15);
      expect(c1.card.verticalM).toBeGreaterThan(50);
    }
    expect(await mountainLineCards("park-city", owner)).toHaveLength(2);
    expect(await mountainLineCards("park-city", stranger)).toHaveLength(1);
  });

  it("projects live Crew Radar pings onto Park City trails and supports shouts & leaving", async () => {
    const [dana, alex] = [await makeUser("dana"), await makeUser("alex")];
    const session = await createCrewSession(dana.id, "park-city", "Pow Crew");
    const mt = await loadMountain("park-city");
    const run = mt.runs.find((r) => r.name && r.coords.length >= 4)!;
    const mid = run.coords[Math.floor(run.coords.length * 0.6)];

    const pingRes = await upsertCrewPing(alex.id, session.code, {
      lat: mid[1],
      lon: mid[0],
      speedMps: 12,
      shout: "Hold chair!",
    });
    expect("ping" in pingRes).toBe(true);

    const view = await getCrewSession(session.code, dana);
    expect(view?.members).toHaveLength(1);
    expect(view?.members[0].trailName).toBeTruthy();
    expect(view?.members[0].shout).toBe("Hold chair!");

    await leaveCrewSession(alex.id, session.code);
    const after = await getCrewSession(session.code, dana);
    expect(after?.members).toHaveLength(0);
  });

  it("persists and parses measured IMU tricks on SkiDay", async () => {
    const u = await makeUser("parkrat");
    const day = await saveParkCityDay(u.id);
    const sample = [{ tSec: 42.5, lat: 40.65, lon: -111.51, airtimeS: 0.9, airHeightM: 1.0, spinDeg: 360, landingG: 2.5, label: "360 · 0.9s air" }];
    await prisma.skiDay.update({ where: { id: day.id }, data: { tricks: JSON.stringify(sample) } });
    const full = await prisma.skiDay.findUniqueOrThrow({ where: { id: day.id }, omit: WITH_TRACK });
    const parsed = dayDetail(full);
    expect(parsed.tricks).toHaveLength(1);
    expect(parsed.tricks[0].spinDeg).toBe(360);
  });
});
