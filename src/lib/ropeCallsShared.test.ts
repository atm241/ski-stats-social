import { describe, expect, it } from "vitest";
import { type CallFacts, corrected, correction, notReady, percent, rawChance, scorecard, skisFor } from "./ropeCallsShared";

const facts = (f: Partial<CallFacts> = {}): CallFacts => ({ closedDays: 2, expected: 0, snowIn: 0, stormIn: 0, gustMph: 10, lead: 1, ...f });
const many = (n: number, chance: number, opened: number) => Array.from({ length: n }, (_, i) => ({ chance, rawChance: chance, opened: i < opened }));

describe("the first guess", () => {
  it("rises when the resort expects to open, and falls with snow, wind and time", () => {
    const plain = rawChance(facts());
    expect(plain).toBeCloseTo(0.35);
    expect(rawChance(facts({ expected: 3 }))).toBeGreaterThan(0.8);
    expect(rawChance(facts({ expected: 2 }))).toBe(plain);
    expect(rawChance(facts({ snowIn: 12 }))).toBeGreaterThan(plain);
    for (const worse of [{ stormIn: 5 }, { gustMph: 45 }, { closedDays: 30 }, { lead: 2 }]) expect(rawChance(facts(worse))).toBeLessThan(plain);
  });
});

describe("learning from results", () => {
  it("does nothing without them, then moves toward what happened", () => {
    expect(correction([])).toBe(0);
    expect(corrected(0.3, 0)).toBeCloseTo(0.3);
    const few = corrected(0.5, correction(many(10, 0.5, 1)));
    const lots = corrected(0.5, correction(many(400, 0.5, 40)));
    expect(few).toBeLessThan(0.5);
    expect(lots).toBeLessThan(few);
    expect(lots).toBeGreaterThan(0.1);
  });
});

describe("the record", () => {
  it("counts by what we said, and waits before judging", () => {
    const s = scorecard([...many(4, 0.3, 1), ...many(2, 0.8, 2)]);
    expect(s.rows).toEqual([
      { from: 0.25, to: 0.5, calls: 4, opened: 1 },
      { from: 0.75, to: 1, calls: 2, opened: 2 },
    ]);
    expect(s.verdict).toBeNull();
  });
  it("compares with always guessing the average", () => {
    expect(scorecard([...many(40, 0.1, 4), ...many(20, 0.8, 16)]).verdict).toBe("better");
    expect(scorecard(many(60, 0.25, 15)).verdict).toBe("same");
    expect(scorecard([...many(40, 0.9, 4), ...many(20, 0.1, 16)]).verdict).toBe("worse");
  });
});

it("says chances to the nearest 5%", () => expect([0.01, 0.024, 0.62].map(percent)).toEqual(["<5%", "<5%", "60%"]));

it("picks skis by width, never a snowboard or retired pair", () => {
  const g = (name: string, waistMm: number | null, extra = {}) => ({ name, kind: "ski", retired: false, waistMm, ...extra });
  const quiver = [g("Carvers", 78), g("Fat", 112), g("Old fat", 113, { retired: true }), g("Board", 105, { kind: "snowboard" }), g("Unknown", null)];
  expect(skisFor(quiver, 14)?.name).toBe("Fat");
  expect(skisFor(quiver, 0)?.name).toBe("Carvers");
  expect(skisFor([g("Unknown", null)], 14)).toBeNull();
});

it("a watched run is ready with enough snow on the ground, some of it new, and calm weather", () => {
  const good = { depthIn: 55, needsIn: 50, freshIn: 8, stormIn: 1, gustMph: 20 };
  expect(notReady(good)).toEqual([]);
  expect(notReady({ ...good, depthIn: 27 })).toEqual(["27″ on the ground nearby, waiting for 50″"]);
  expect(notReady({ ...good, depthIn: null, freshIn: 0, stormIn: 6, gustMph: 50 })).toHaveLength(4);
});
