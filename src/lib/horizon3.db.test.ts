import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "./db";
import { becomeFriends } from "./people";
import { parseSkierKit } from "./skierKit";
import { makeUser, resetDb } from "./test/db";
import { createTourPlan, deleteTourPlan, mountainTours } from "./tours";

beforeEach(resetDb);

describe("Horizon 3: Custom 3D Fit & Backcountry Tour Plans", () => {
  it("persists exact hex SkierKit on User and parses snowboarder/beanie fits cleanly", async () => {
    const u = await makeUser("boarder");
    const custom = parseSkierKit({
      style: "snowboard",
      stance: "goofy",
      headgear: "beanie",
      hasPack: false,
      jacket: "#ff2a6d",
      pants: "#111827",
      headgearColor: "#facc15",
      goggles: "#05d9e8",
      boardTop: "#01012b",
      boardBase: "#d1f7ff",
    });
    await prisma.user.update({ where: { id: u.id }, data: { kit: JSON.stringify(custom) } });
    const reloaded = await prisma.user.findUniqueOrThrow({ where: { id: u.id } });
    const parsed = parseSkierKit(reloaded.kit);
    expect(parsed.style).toBe("snowboard");
    expect(parsed.stance).toBe("goofy");
    expect(parsed.headgear).toBe("beanie");
    expect(parsed.jacket).toBe("#ff2a6d");
    expect(parsed.goggles).toBe("#05d9e8");
  });

  it("enforces privacy & ownership on 3D Tour Plans", async () => {
    const [owner, friend, stranger] = [await makeUser("owner"), await makeUser("friend"), await makeUser("stranger")];
    await becomeFriends(owner.id, friend.id);

    const t1 = await createTourPlan(owner.id, {
      mountain: "park-city",
      name: "Secret Ridge Dawn Patrol",
      visibility: "friends",
      waypoints: [
        [-111.51, 40.64, 2400],
        [-111.52, 40.635, 2900],
      ],
      distanceM: 2100,
      gainM: 500,
      dropM: 0,
      maxPitchDeg: 34,
      avgPitchDeg: 22,
      aspect: "N",
      avyExposurePct: 0.45,
    });
    expect("tour" in t1).toBe(true);
    if (!("tour" in t1) || !t1.tour) return;

    expect(await mountainTours("park-city", owner)).toHaveLength(1);
    expect(await mountainTours("park-city", friend)).toHaveLength(1);
    expect(await mountainTours("park-city", stranger)).toHaveLength(0);
    expect(await mountainTours("park-city", null)).toHaveLength(0);

    // Stranger cannot delete owner's tour; owner can
    expect(await deleteTourPlan(stranger.id, t1.tour.id)).toBe(false);
    expect(await deleteTourPlan(owner.id, t1.tour.id)).toBe(true);
    expect(await mountainTours("park-city", owner)).toHaveLength(0);
  });
});
