import { beforeEach, describe, expect, it } from "vitest";
import { addComment } from "./comments";
import { prisma } from "./db";
import { loadGhostRace } from "./ghosts";
import { becomeFriends } from "./people";
import { canSeeDay, savePrivacy, setDayVisibility, visibleDays } from "./privacy";
import { busiestTrails, setRunLike, trailBoards } from "./runs";
import { getOrCreateDayShareLink, getOrCreateTripShareLink, resolveShareLink, revokeDayShareLinks, revokeTripShareLinks } from "./shareLinks";
import { mountainCompletions, trailStats } from "./stats";
import { loadTrip, updateTrip, userTrips } from "./trips";
import { follow, makeUser, resetDb, saveParkCityDay } from "./test/db";
import { feedDays, loadDay, loadProfile } from "./views";

beforeEach(resetDb);

async function cast() {
  const [owner, friend, follower, stranger] = [await makeUser("owner"), await makeUser("friend"), await makeUser("follower"), await makeUser("stranger")];
  await becomeFriends(owner.id, friend.id);
  await follow(follower.id, owner.id); // follows, but isn't followed back: not a friend
  const day = await saveParkCityDay(owner.id);
  return { owner, friend, follower, stranger, day };
}

describe("who sees a day", () => {
  it("public: everyone; friends: owner and friends; private: only the owner", async () => {
    const { owner, friend, follower, stranger, day } = await cast();
    const sees = async (visibility: string) => Promise.all([null, owner, friend, follower, stranger].map((u) => canSeeDay({ userId: day.userId, visibility }, u)));
    expect(await sees("public")).toEqual([true, true, true, true, true]);
    expect(await sees("friends")).toEqual([false, true, true, false, false]);
    expect(await sees("private")).toEqual([false, true, false, false, false]);
  });

  it("a day you can't see doesn't load, and only its owner can change it", async () => {
    const { owner, friend, stranger, day } = await cast();
    expect(await setDayVisibility(stranger.id, day.id, "private")).toBe(false);
    expect(await setDayVisibility(owner.id, day.id, "friends")).toBe(true);
    expect(await loadDay(day.id, stranger)).toBeNull();
    expect(await loadDay(day.id, null)).toBeNull();
    expect(await loadDay(day.id, friend)).not.toBeNull();
  });

  it("new accounts share days with friends only until they choose otherwise", async () => {
    const u = await prisma.user.create({ data: { username: "fresh", displayName: "Fresh", avatar: "", color: "#38bdf8" } });
    expect(u.defaultVisibility).toBe("friends");
    expect((await saveParkCityDay(u.id)).visibility).toBe("friends");
  });

  it("new days start at the owner's default, which can be applied to past days", async () => {
    const u = await makeUser("pat");
    await savePrivacy(u.id, { defaultVisibility: "friends", hideTrackEnds: true, applyToPast: false });
    const first = await saveParkCityDay(u.id, "2026-03-13T16:00:00Z");
    expect(first.visibility).toBe("friends");
    await savePrivacy(u.id, { defaultVisibility: "private", hideTrackEnds: true, applyToPast: true });
    expect((await prisma.skiDay.findUniqueOrThrow({ where: { id: first.id } })).visibility).toBe("private");
  });
});

describe("track ends", () => {
  it("are hidden from others but not the owner, unless the owner turns it off", async () => {
    const { owner, friend, day } = await cast();
    const full = (await loadDay(day.id, owner))!.track.pts.length;
    expect((await loadDay(day.id, friend))!.track.pts.length).toBeLessThan(full);
    await prisma.user.update({ where: { id: owner.id }, data: { hideTrackEnds: false } });
    expect((await loadDay(day.id, friend))!.track.pts.length).toBe(full);
  });
});

describe("lists, boards and interactions respect visibility", () => {
  it("feeds skip friends-only days of people who aren't friends", async () => {
    const { owner, follower, friend, day } = await cast();
    await setDayVisibility(owner.id, day.id, "friends");
    expect((await feedDays(follower, 10)).days).toEqual([]);
    expect((await feedDays(friend, 10)).days.map((d) => d.id)).toEqual([day.id]);
  });

  it("profiles list only visible days, hide private completions/trails, and still count private days in totals", async () => {
    const { owner, friend, stranger, day } = await cast();
    await setDayVisibility(owner.id, day.id, "private");
    const seen = (await loadProfile("owner", stranger))!;
    expect(seen.days).toEqual([]);
    expect(seen.completions).toEqual([]);
    expect(seen.totals.days).toBe(1);
    expect((await trailStats({ userId: owner.id, seasonKey: day.seasonKey }, await visibleDays(stranger))).trails).toEqual([]);
    expect((await trailStats({ userId: owner.id, seasonKey: day.seasonKey }, await visibleDays(friend))).trails).toEqual([]);
    expect(await mountainCompletions(owner.id, "park-city", await visibleDays(friend))).toEqual([]);

    const own = (await loadProfile("owner", owner))!;
    expect(own.days).toHaveLength(1);
    expect(own.completions).toHaveLength(1);
    expect((await trailStats({ userId: owner.id, seasonKey: day.seasonKey }, await visibleDays(owner))).trails.length).toBeGreaterThan(0);
  });

  it("you can't comment on or like runs of a day you can't see", async () => {
    const { owner, friend, stranger, day } = await cast();
    await setDayVisibility(owner.id, day.id, "friends");
    const run = await prisma.run.findFirstOrThrow({ where: { dayId: day.id } });
    expect(await addComment(stranger.id, day.id, "hi")).toMatchObject({ ok: false });
    expect(await setRunLike(stranger.id, run.id, true)).toBeNull();
    expect(await addComment(friend.id, day.id, "hi")).toEqual({ ok: true });
    expect(await setRunLike(friend.id, run.id, true)).toMatchObject({ liked: true });
  });

  it("public trail boards and busiestTrails rank public days only, while friends see friends-only crew runs", async () => {
    const { owner, friend, stranger, day } = await cast();
    expect((await trailBoards("park-city", "McConkey's Bowl")).legends).toHaveLength(1);
    expect((await busiestTrails("park-city", 20)).length).toBeGreaterThan(0);

    await setDayVisibility(owner.id, day.id, "friends");
    expect((await trailBoards("park-city", "McConkey's Bowl")).legends).toHaveLength(0);
    expect((await trailBoards("park-city", "McConkey's Bowl")).totalRuns).toBe(0);
    expect(await busiestTrails("park-city", 20)).toEqual([]);
    expect((await trailBoards("park-city", "McConkey's Bowl", stranger)).friends).toHaveLength(0);
    expect((await trailBoards("park-city", "McConkey's Bowl", friend)).friends).toHaveLength(1);
  });

  it("a friend's private day never shows up as 'skied with'", async () => {
    const { owner, friend, day } = await cast();
    const theirs = await saveParkCityDay(friend.id);
    expect((await loadDay(day.id, owner))!.companions).toHaveLength(1);
    await setDayVisibility(friend.id, theirs.id, "private");
    expect((await loadDay(day.id, owner))!.companions).toHaveLength(0);
  });

  it("share links work for friends-only days, trim track ends, hide non-public companions, and stop working when revoked", async () => {
    const { owner, friend, stranger, day } = await cast();
    const friendDay = await saveParkCityDay(friend.id);
    await setDayVisibility(owner.id, day.id, "friends");
    await setDayVisibility(friend.id, friendDay.id, "friends");

    // Only the owner can mint or revoke a share link
    expect(await getOrCreateDayShareLink(stranger.id, day.id)).toBeNull();
    expect(await revokeDayShareLinks(stranger.id, day.id)).toBe(false);

    const link = (await getOrCreateDayShareLink(owner.id, day.id))!;
    expect((await getOrCreateDayShareLink(owner.id, day.id))!.code).toBe(link.code); // idempotent while active

    const fullPts = (await loadDay(day.id, owner))!.track.pts.length;
    const resolved = (await resolveShareLink(link.code))!;
    expect(resolved.kind).toBe("day");
    if (resolved.kind !== "day") throw new Error("expected day link");
    expect(resolved.day.id).toBe(day.id);
    expect(resolved.track.pts.length).toBeLessThan(fullPts); // track ends trimmed for shared viewers
    expect(resolved.companions).toEqual([]); // friends-only companion stays hidden on a public link

    await setDayVisibility(friend.id, friendDay.id, "public");
    const withPub = (await resolveShareLink(link.code))!;
    expect(withPub.kind === "day" && withPub.companions).toHaveLength(1);

    expect(await revokeDayShareLinks(owner.id, day.id)).toBe(true);
    expect(await resolveShareLink(link.code)).toBeNull();
  });

  it("auto-clusters multi-day trips, enforces trip visibility, tracks newly unlocked runs, and supports revocable trip share links", async () => {
    const { owner, friend, stranger, day } = await cast();
    const day2 = await saveParkCityDay(owner.id, "2026-03-14T16:00:00Z", 9);
    const trips = await userTrips(owner.id, owner);
    expect(trips).toHaveLength(1);
    expect(trips[0].dayCount).toBe(2);

    const view = (await loadTrip(trips[0].id, owner))!;
    expect(view.conquest?.slug).toBe("park-city");
    expect(view.conquest?.newlyUnlocked.length).toBeGreaterThan(0);

    // Owner can edit title & notes; strangers cannot
    expect(await updateTrip(stranger.id, trips[0].id, { title: "Hacked" })).toBeNull();
    expect((await updateTrip(owner.id, trips[0].id, { title: "Utah Pow Week", notes: "Blower!" }))?.title).toBe("Utah Pow Week");

    // Marking all days private hides the trip from friends & strangers
    await setDayVisibility(owner.id, day.id, "private");
    await setDayVisibility(owner.id, day2.id, "private");
    expect(await loadTrip(trips[0].id, friend)).toBeNull();
    expect(await userTrips(owner.id, stranger)).toEqual([]);

    // Trip share link lets signed-out viewers see the shared trip chapter until revoked
    const share = (await getOrCreateTripShareLink(owner.id, trips[0].id))!;
    const resolved = (await resolveShareLink(share.code))!;
    expect(resolved.kind).toBe("trip");
    if (resolved.kind !== "trip") throw new Error("expected trip link");
    expect(resolved.tripView.trip.title).toBe("Utah Pow Week");
    expect(await revokeTripShareLinks(owner.id, trips[0].id)).toBe(true);
    expect(await resolveShareLink(share.code)).toBeNull();
  });

  it("ghost races are allowed between mutual friends on visible runs, but blocked for strangers or private days", async () => {
    const { owner, friend, stranger, day } = await cast();
    const friendDay = await saveParkCityDay(friend.id, "2026-03-14T16:00:00Z", 9);
    const strangerDay = await saveParkCityDay(stranger.id, "2026-03-14T16:00:00Z", 7);

    const ownerRun = await prisma.run.findFirstOrThrow({ where: { dayId: day.id, onTrails: { some: { trail: "McConkey's Bowl" } } } });
    const friendRun = await prisma.run.findFirstOrThrow({ where: { dayId: friendDay.id, onTrails: { some: { trail: "McConkey's Bowl" } } } });
    const strangerRun = await prisma.run.findFirstOrThrow({ where: { dayId: strangerDay.id, onTrails: { some: { trail: "McConkey's Bowl" } } } });

    // Friends can race each other
    const race = await loadGhostRace(day.id, ownerRun.index, friendRun.id, owner);
    expect(race).not.toBeNull();
    expect(race!.opponent.runId).toBe(friendRun.id);
    expect(race!.myTrack.pts[0][0]).toBe(0);
    expect(race!.opponent.track.pts[0][0]).toBe(0);

    // Strangers cannot ghost race each other
    expect(await loadGhostRace(day.id, ownerRun.index, strangerRun.id, owner)).toBeNull();
    // Signed-out users cannot ghost race
    expect(await loadGhostRace(day.id, ownerRun.index, friendRun.id, null)).toBeNull();
    // Private friend run cannot be ghost-raced
    await setDayVisibility(friend.id, friendDay.id, "private");
    expect(await loadGhostRace(day.id, ownerRun.index, friendRun.id, owner)).toBeNull();
  });
});
