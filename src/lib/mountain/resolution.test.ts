import { expect, it } from "vitest";
import { createAdaptiveResolution } from "./resolution";

const feed = (r: ReturnType<typeof createAdaptiveResolution>, ms: number, frames: number) => {
  for (let i = 0; i < frames; i++) r.frame(ms);
};

it("draws fewer pixels while frames run slow, down to the floor", () => {
  const r = createAdaptiveResolution({ max: 2, min: 1 });
  feed(r, 16, 200);
  expect(r.ratio).toBe(2);
  feed(r, 40, 20);
  expect(r.ratio).toBeCloseTo(1.6);
  feed(r, 40, 400);
  expect(r.ratio).toBe(1);
});

it("ignores pauses, and recovers only after a long smooth stretch", () => {
  const r = createAdaptiveResolution({ max: 2, min: 1 });
  feed(r, 5000, 100);
  expect(r.ratio).toBe(2);
  feed(r, 40, 20);
  feed(r, 16, 100);
  expect(r.ratio).toBeCloseTo(1.6);
  feed(r, 16, 600);
  expect(r.ratio).toBeGreaterThan(1.6);
});
