import { describe, expect, it } from "vitest";
import type { ApiPlanMountain, ApiSkiPlan } from "./apiTypes";
import { addDays, goingText, localToday, nextWeekendDay, planDates, planDayLabel, plansByDay, planSnow } from "./skiPlansShared";

const FRI = "2027-01-01";
const user = (name: string) => ({ username: name.toLowerCase(), displayName: name, color: "sky" });
const plan = (name: string, date: string, mountain: string, mine = false): ApiSkiPlan => ({ date, mountain, user: user(name), mine });

describe("days", () => {
  it("covers two weeks from today, over a year's end", () => {
    expect(planDates("2026-12-31").slice(0, 2)).toEqual(["2026-12-31", FRI]);
    expect(planDates(FRI).at(-1)).toBe("2027-01-14");
    expect(addDays("2027-03-14", 1)).toBe("2027-03-15"); // clocks change
    expect(localToday(new Date(2027, 0, 1, 23, 59))).toBe(FRI);
  });
  it("starts from the weekend you'd mean", () => {
    expect(nextWeekendDay(FRI)).toBe("2027-01-02");
    expect(nextWeekendDay("2027-01-02")).toBe("2027-01-02");
    expect(nextWeekendDay("2027-01-03")).toBe("2027-01-03");
    expect(nextWeekendDay("2027-01-04")).toBe("2027-01-09");
  });
  it("names them", () => {
    expect([FRI, "2027-01-02", "2027-01-03"].map((d) => planDayLabel(d, FRI))).toEqual(["Today", "Tomorrow", "Sun, Jan 3"]);
  });
});

describe("plansByDay", () => {
  const mountains: ApiPlanMountain[] = [
    { slug: "vail", name: "Vail", snow: { [FRI]: 8.2, "2027-01-02": 3 } },
    { slug: "alta", name: "Alta", snow: {} },
  ];
  it("groups by day then mountain, busiest first, you first, without days that are over", () => {
    const days = plansByDay(
      {
        mountains,
        plans: [plan("Sam", "2027-01-03", "alta"), plan("Sam", "2027-01-02", "vail"), plan("Me", "2027-01-02", "vail", true), plan("Alex", "2027-01-02", "vail"), plan("Bo", "2027-01-02", "alta"), plan("Bo", "2026-12-31", "alta"), plan("Bo", FRI, "gone")],
      },
      FRI,
    );
    expect(days.map((d) => [d.date, d.places.map((p) => [p.name, goingText(p), p.mine, p.snow])])).toEqual([
      [
        "2027-01-02",
        [
          ["Vail", "You, Alex and Sam", true, "8″ by morning, 3″ more that day"],
          ["Alta", "Bo", false, null],
        ],
      ],
      ["2027-01-03", [["Alta", "Sam", false, null]]],
    ]);
  });
  it("shortens long lists of people", () => {
    expect(goingText({ people: ["Me", "A", "B", "C", "D"].map(user), mine: true })).toBe("You, A and 3 more");
  });
});

describe("planSnow", () => {
  const SAT = "2027-01-02";
  it("puts the snow you'd wake up to first", () => {
    expect(planSnow({ [FRI]: 6 }, SAT, FRI)).toBe("6″ by morning");
    expect(planSnow({ [FRI]: 0.2, [SAT]: 4 }, SAT, FRI)).toBe("4″ during the day");
    expect(planSnow({ [FRI]: 0, [SAT]: 0.1 }, SAT, FRI)).toBe("No new snow");
    expect(planSnow({ "2026-12-31": 5, [FRI]: 2 }, FRI, FRI)).toBe("5″ in the past day, 2″ more today");
    expect(planSnow({}, SAT, FRI)).toBeNull();
  });
});
