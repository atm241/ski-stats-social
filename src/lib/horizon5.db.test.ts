import { beforeEach, describe, expect, it } from "vitest";
import { createChallenge, getChallenge, joinChallenge, leaveChallenge } from "./challenges";
import { prisma } from "./db";
import { createStoryPin, deleteStoryPin, mountainStoryPins } from "./storyPins";
import { makeUser, resetDb, saveParkCityDay } from "./test/db";

beforeEach(resetDb);

describe("Horizon 5: Crew Challenges & 3D Story Pins", () => {
  it("creates a challenge, tracks live vertical standings, and supports join/leave", async () => {
    const alice = await makeUser("alice_h5");
    const bob = await makeUser("bob_h5");

    const dayA = await saveParkCityDay(alice.id, "2026-02-10T16:00:00Z", 11);
    await saveParkCityDay(alice.id, "2026-02-11T16:00:00Z", 12);
    await saveParkCityDay(bob.id, "2026-02-10T16:00:00Z", 13);

    const created = await createChallenge(alice.id, {
      title: "Two-Day Vertical Push",
      metric: "days",
      target: 2,
      seasonKey: dayA.seasonKey,
      visibility: "public",
    });
    expect("challenge" in created).toBe(true);
    if ("error" in created || !created.challenge) return;

    const code = created.challenge.code;
    await joinChallenge(bob.id, code);

    const detail = await getChallenge(code, bob);
    expect(detail).not.toBeNull();
    expect(detail!.memberCount).toBe(2);
    expect(detail!.completedCount).toBe(1);
    expect(detail!.standings[0].username).toBe("alice_h5");
    expect(detail!.standings[0].completed).toBe(true);
    expect(detail!.standings[1].username).toBe("bob_h5");
    expect(detail!.standings[1].completed).toBe(false);

    await leaveChallenge(bob.id, code);
    const afterLeave = await getChallenge(code, bob);
    expect(afterLeave!.memberCount).toBe(1);
    expect(afterLeave!.joined).toBe(false);
  });

  it("enforces public / crew / private stash privacy and owner delete on 3D Story Pins", async () => {
    const owner = await makeUser("owner_pin");
    const friend = await makeUser("friend_pin");
    const stranger = await makeUser("stranger_pin");

    await prisma.follow.createMany({
      data: [
        { followerId: owner.id, followingId: friend.id },
        { followerId: friend.id, followingId: owner.id },
      ],
    });

    const pub = await createStoryPin(owner.id, "park-city", {
      title: "Public Bench",
      category: "viewpoint",
      lat: 40.64,
      lon: -111.51,
      eleM: 2900,
      visibility: "public",
    });
    const crew = await createStoryPin(owner.id, "park-city", {
      title: "Crew Trees",
      category: "powder",
      lat: 40.641,
      lon: -111.512,
      visibility: "friends",
    });
    const priv = await createStoryPin(owner.id, "park-city", {
      title: "Secret Stash",
      category: "powder",
      lat: 40.642,
      lon: -111.513,
      visibility: "private",
    });
    expect("pin" in pub && "pin" in crew && "pin" in priv).toBe(true);
    if ("error" in priv || !priv.pin) return;

    const asOwner = await mountainStoryPins("park-city", owner);
    const asFriend = await mountainStoryPins("park-city", friend);
    const asStranger = await mountainStoryPins("park-city", stranger);

    expect(asOwner.map((p) => p.title)).toHaveLength(3);
    expect(asFriend.map((p) => p.title).sort()).toEqual(["Crew Trees", "Public Bench"]);
    expect(asStranger.map((p) => p.title)).toEqual(["Public Bench"]);

    // Non-owner cannot delete; owner can delete
    expect(await deleteStoryPin(stranger.id, priv.pin.id)).toBe(false);
    expect(await deleteStoryPin(owner.id, priv.pin.id)).toBe(true);
  });
});
