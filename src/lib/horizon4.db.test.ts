import { beforeEach, describe, expect, it } from "vitest";
import { createTripPoll, getTripPoll, userTripPolls, voteTripPollOption } from "./tripPolls";
import { makeUser, resetDb } from "./test/db";

beforeEach(resetDb);

describe("Horizon 4: Off-Season Crew Trip Planner & Resort Voting", () => {
  it("creates a crew poll, tallies upvotes/vetoes, and promotes the leading 3D mountain", async () => {
    const [dana, alex, priya] = [await makeUser("dana"), await makeUser("alex"), await makeUser("priya")];
    const res = await createTripPoll(dana.id, {
      title: "2027 Utah Pow Trip",
      targetDates: "Feb 12-16, 2027",
      passFilter: "ikon",
      mountains: ["park-city", "snowbird-alta", "deer-valley"],
    });
    expect("poll" in res).toBe(true);
    if (!("poll" in res) || !res.poll) return;

    const pcOpt = res.poll.options.find((o) => o.mountainSlug === "park-city")!;
    const sbOpt = res.poll.options.find((o) => o.mountainSlug === "snowbird-alta")!;

    await voteTripPollOption(dana.id, res.poll.code, sbOpt.id, 1);
    await voteTripPollOption(alex.id, res.poll.code, sbOpt.id, 1);
    await voteTripPollOption(priya.id, res.poll.code, pcOpt.id, -1);

    const view = await getTripPoll(res.poll.code, dana);
    expect(view?.leaderSlug).toBe("snowbird-alta");
    expect(view?.options[0].score).toBe(2);
    expect(view?.options[0].myVote).toBe(1);
    expect(view?.options.find((o) => o.mountainSlug === "park-city")?.vetoes).toBe(1);

    // Removing a vote with score = 0 drops score cleanly
    await voteTripPollOption(dana.id, res.poll.code, sbOpt.id, 0);
    const after = await getTripPoll(res.poll.code, dana);
    expect(after?.options[0].score).toBe(1);

    const alexPolls = await userTripPolls(alex.id);
    expect(alexPolls).toHaveLength(1);
  });
});
