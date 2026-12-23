import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createChallenge, getChallenge, joinChallenge, listChallenges } from "./challenges";
import { addComment } from "./comments";
import { prisma } from "./db";
import { leaderboard } from "./days";
import { isModerator, openReports, resolveReport, restoreUser } from "./moderation";
import { becomeFriends, inviteCodeFor, inviterFor, searchPeople, setFollowing, suggestions } from "./people";
import { createConditionPulse, createLineCard, mountainLineCards, mountainPulses } from "./pulses";
import { createCrewSession, getCrewSession, upsertCrewPing } from "./radar";
import { setRunLike, trailBoards } from "./runs";
import { blockUserByUsername, createContentReport, hasBlocked, listBlockedUsers, unblockUserByUsername } from "./safety";
import { getOrCreateDayShareLink, resolveShareLink } from "./shareLinks";
import { createStoryPin, mountainStoryPins } from "./storyPins";
import { makeUser, resetDb, saveParkCityDay } from "./test/db";
import { createTourPlan, mountainTours } from "./tours";
import { createTripPoll, getTripPoll, voteTripPollOption } from "./tripPolls";
import { feedDays, loadDay, loadProfile } from "./views";

beforeEach(resetDb);
afterEach(() => vi.unstubAllEnvs());

const at = { lat: 40.64, lon: -111.51 };
const report = async (reporterId: string, targetType: string, targetId: string, reason = "spam") => {
  const r = await createContentReport(reporterId, { targetType, targetId, reason });
  if (!r.ok) throw new Error(r.error);
  return r.id;
};

describe("blocking", () => {
  it("hides two people from each other everywhere, and from nobody else", async () => {
    const [ann, bob, cat] = [await makeUser("ann", { globalBoard: true }), await makeUser("bob", { globalBoard: true }), await makeUser("cat")];
    await becomeFriends(ann.id, bob.id);
    const day = await saveParkCityDay(bob.id);
    const catDay = await saveParkCityDay(cat.id, "2026-03-14T16:00:00Z", 6);
    await addComment(bob.id, catDay.id, "nice turns");
    await createStoryPin(bob.id, "park-city", { title: "Bench", ...at });
    await createConditionPulse(bob.id, "park-city", { zone: "Jupiter", tag: "powder", ...at });
    await createLineCard(bob.id, "park-city", { name: "Chute", ...at });
    await createTourPlan(bob.id, { mountain: "park-city", name: "Lap", visibility: "public", waypoints: [[-111.5, 40.6], [-111.51, 40.61]] });
    await createChallenge(bob.id, { title: "Bob's push" });
    const run = await prisma.run.findFirstOrThrow({ where: { dayId: day.id, onTrails: { some: { trail: "McConkey's Bowl" } } } });
    await setRunLike(cat.id, run.id, true);
    const code = await inviteCodeFor(bob.id);

    /** how many of Bob's things a viewer sees, place by place */
    const seen = async (me: typeof ann | null) => ({
      day: (await loadDay(day.id, me)) ? 1 : 0,
      profile: (await loadProfile("bob", me)) ? 1 : 0,
      feed: (await feedDays(me, 20)).days.filter((d) => d.userId === bob.id).length,
      comment: (await loadDay(catDay.id, me))!.comments.length,
      search: (await searchPeople("bob", me)).length,
      invite: (await inviterFor(code, me)) ? 1 : 0,
      pin: (await mountainStoryPins("park-city", me)).length,
      pulse: (await mountainPulses("park-city", me)).length,
      line: (await mountainLineCards("park-city", me)).length,
      tour: (await mountainTours("park-city", me)).length,
      challenge: (await listChallenges(me)).length,
      legend: (await trailBoards("park-city", "McConkey's Bowl", me)).legends.filter((l) => l.user.id === bob.id).length,
      liked: (await trailBoards("park-city", "McConkey's Bowl", me)).liked.length,
      board: (await leaderboard(day.seasonKey, "days", "public", { me: me?.id })).rows.filter((r) => r.user.id === bob.id).length,
    });
    const all = { day: 1, profile: 1, feed: 1, comment: 1, search: 1, invite: 1, pin: 1, pulse: 1, line: 1, tour: 1, challenge: 1, legend: 1, liked: 1, board: 1 };
    const none = Object.fromEntries(Object.keys(all).map((k) => [k, 0]));
    expect(await seen(ann)).toEqual(all);

    await blockUserByUsername(ann.id, "bob");
    expect(await seen(ann)).toEqual(none);
    expect(await seen(cat)).toEqual(all);
    expect(await seen(null)).toEqual(all);
    expect(await loadProfile("ann", bob)).toBeNull(); // both ways

    await unblockUserByUsername(ann.id, "bob");
    expect((await seen(ann)).profile).toBe(1);
  });

  it("ends the friendship and stops either side restarting it", async () => {
    const [ann, bob] = [await makeUser("ann"), await makeUser("bob")];
    await becomeFriends(ann.id, bob.id);
    await blockUserByUsername(ann.id, "bob");
    expect(await prisma.follow.count()).toBe(0);
    expect(await setFollowing(bob, "ann", true)).toBe(false);
    expect(await setFollowing(ann, "bob", true)).toBe(false);
    await becomeFriends(bob.id, ann.id);
    expect(await prisma.follow.count()).toBe(0);
    expect(await suggestions(bob)).toEqual([]);
    expect((await listBlockedUsers(ann.id)).map((u) => u.username)).toEqual(["bob"]);
    expect(await listBlockedUsers(bob.id)).toEqual([]); // not told
    expect([await hasBlocked(ann, "bob"), await hasBlocked(bob, "ann")]).toEqual([true, false]);
  });

  it("keeps leaderboard ranks the same for everyone", async () => {
    const [top, mid] = [await makeUser("top", { globalBoard: true }), await makeUser("mid", { globalBoard: true })];
    const { seasonKey } = await saveParkCityDay(top.id);
    await saveParkCityDay(top.id, "2026-03-14T16:00:00Z", 6);
    await saveParkCityDay(mid.id);
    await blockUserByUsername(mid.id, "top");
    const board = await leaderboard(seasonKey, "days", "public", { me: mid.id });
    expect(board.rows.map((r) => [r.user.username, r.rank])).toEqual([["mid", 2]]);
  });

  it("covers shared live location, challenges and trip plans", async () => {
    const [ann, bob, cat] = [await makeUser("ann"), await makeUser("bob"), await makeUser("cat")];
    const radar = await createCrewSession(cat.id, "park-city");
    await upsertCrewPing(ann.id, radar.code, at);
    await upsertCrewPing(bob.id, radar.code, at);
    const mine = await createCrewSession(ann.id, "park-city");
    const made = await createChallenge(cat.id, { title: "Cat's push" });
    if (!("challenge" in made) || !made.challenge) throw new Error("no challenge");
    await joinChallenge(ann.id, made.challenge.code);
    await joinChallenge(bob.id, made.challenge.code);
    const poll = await createTripPoll(ann.id, { title: "Utah", mountains: ["park-city", "vail"] });
    if (!("poll" in poll) || !poll.poll) throw new Error("no poll");

    await blockUserByUsername(ann.id, "bob");
    expect((await getCrewSession(radar.code, bob))!.members.map((m) => m.user.username)).toEqual(["bob"]);
    expect((await getCrewSession(radar.code, cat))!.members).toHaveLength(2);
    expect(await getCrewSession(mine.code, bob)).toBeNull();
    expect(await upsertCrewPing(bob.id, mine.code, at)).toHaveProperty("error");
    expect((await getChallenge(made.challenge.code, bob))!.standings.map((s) => s.username).sort()).toEqual(["bob", "cat"]);
    expect(await getTripPoll(poll.poll.code, bob)).toBeNull();
    expect(await voteTripPollOption(bob.id, poll.poll.code, poll.poll.options[0].id, 1)).toBe(false);
  });
});

describe("reports", () => {
  it("record whose content it was and what it said, once per reporter", async () => {
    const [ann, bob] = [await makeUser("ann"), await makeUser("bob")];
    const day = await saveParkCityDay(ann.id);
    await addComment(bob.id, day.id, "rude thing");
    const { id } = await prisma.comment.findFirstOrThrow();
    const first = await report(ann.id, "comment", id);
    await prisma.comment.delete({ where: { id } });
    expect(await createContentReport(ann.id, { targetType: "comment", targetId: id, reason: "spam" })).toMatchObject({ ok: false }); // gone now
    expect(await prisma.contentReport.findUniqueOrThrow({ where: { id: first } })).toMatchObject({ targetUserId: bob.id, snapshot: "rude thing", status: "open" });

    const a = await createContentReport(ann.id, { targetType: "user", targetId: "bob", reason: "spam" });
    const b = await createContentReport(ann.id, { targetType: "user", targetId: bob.id, reason: "harassment" });
    expect(a).toMatchObject({ ok: true, isNew: true });
    expect(b).toMatchObject({ ok: true, isNew: false });
    expect(await createContentReport(bob.id, { targetType: "user", targetId: "bob", reason: "spam" })).toMatchObject({ ok: false });
  });

  it("removing content settles every report about it, and leaves the ski day standing", async () => {
    const [ann, bob, cat] = [await makeUser("ann"), await makeUser("bob"), await makeUser("cat")];
    const day = await saveParkCityDay(bob.id);
    await prisma.skiDay.update({ where: { id: day.id }, data: { caption: "bad caption" } });
    await prisma.dayPhoto.create({ data: { dayId: day.id, userId: bob.id, mimeType: "image/jpeg", bytes: new Uint8Array([1]) } });
    const id = await report(ann.id, "day", day.id);
    await report(cat.id, "day", day.id);
    const open = await openReports();
    expect(open).toHaveLength(1);
    expect(open[0]).toMatchObject({ snapshot: "bad caption", link: `/days/${day.id}` });
    expect([open[0].reports.length, open[0].photoIds.length]).toEqual([2, 1]);

    expect(await resolveReport(id, "remove")).toBe(true);
    expect(await openReports()).toEqual([]);
    expect(await resolveReport(id, "dismiss")).toBe(false); // already settled
    expect((await prisma.skiDay.findUniqueOrThrow({ where: { id: day.id } })).caption).toBeNull();
    expect(await prisma.dayPhoto.count()).toBe(0);
  });

  it("taking a day off the leaderboards removes it from every board", async () => {
    const [ann, bob] = [await makeUser("ann"), await makeUser("bob", { globalBoard: true })];
    const day = await saveParkCityDay(bob.id);
    await resolveReport(await report(ann.id, "day", day.id, "fake_stats"), "unrank");
    expect((await leaderboard(day.seasonKey, "days", "public")).rows).toEqual([]);
    expect((await trailBoards("park-city", "McConkey's Bowl")).legends).toEqual([]);
    expect((await loadDay(day.id, ann))!.flagReasons.join()).toMatch(/review/);
  });

  it("suspending someone hides them from everyone until they're restored", async () => {
    const [ann, bob] = [await makeUser("ann"), await makeUser("bob")];
    const day = await saveParkCityDay(bob.id);
    const link = (await getOrCreateDayShareLink(bob.id, day.id))!;
    await report(ann.id, "day", day.id);
    expect(await resolveReport(await report(ann.id, "user", "bob"), "suspend")).toBe(true);
    expect(await openReports()).toEqual([]);
    for (const me of [ann, null]) {
      expect(await loadProfile("bob", me)).toBeNull();
      expect(await loadDay(day.id, me)).toBeNull();
      expect((await feedDays(me, 20)).days).toEqual([]);
      expect(await searchPeople("bob", me)).toEqual([]);
    }
    expect(await resolveShareLink(link.code)).toBeNull();
    await restoreUser(bob.id);
    expect(await loadDay(day.id, null)).not.toBeNull();
  });

  it("only accounts listed in ADMIN_EMAILS moderate, and they can't be suspended", async () => {
    vi.stubEnv("ADMIN_EMAILS", "Boss@example.com, other@example.com");
    const [boss, ann] = [await makeUser("boss", { email: "boss@example.com" }), await makeUser("ann", { email: "ann@example.com" })];
    expect([isModerator(boss), isModerator(ann), isModerator(null)]).toEqual([true, false, false]);
    expect(await resolveReport(await report(ann.id, "user", "boss"), "suspend")).toBe(false);
    vi.stubEnv("ADMIN_EMAILS", "");
    expect([isModerator(boss), isModerator({ email: null }), isModerator({ email: "" })]).toEqual([false, false, false]);
  });
});
