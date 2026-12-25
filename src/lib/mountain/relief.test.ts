import { describe, expect, it } from "vitest";
import { castShadows, computeRelief } from "./relief";

const N = 40;
const grid = (h: (c: number, r: number) => number) => Float32Array.from({ length: N * N }, (_, i) => h(i % N, Math.floor(i / N)));

describe("computeRelief", () => {
  it("stores the true slope: a 45° face falling east points east", () => {
    const px = computeRelief(grid((c) => -c * 10), N, N, 10, 10);
    const i = (20 * N + 20) * 4;
    const nx = (px[i] / 255) * 2 - 1;
    const nz = (px[i + 1] / 255) * 2 - 1;
    expect(nx).toBeCloseTo(Math.SQRT1_2, 1);
    expect(nz).toBeCloseTo(0, 1);
  });

  it("sees less sky from a gully than from a ridge", () => {
    const px = computeRelief(grid((c) => Math.abs(c - 20) * 12), N, N, 10, 10);
    const top = computeRelief(grid((c) => -Math.abs(c - 20) * 12), N, N, 10, 10);
    const i = (20 * N + 20) * 4 + 2;
    expect(px[i]).toBeLessThan(top[i] - 60);
    expect(top[i]).toBe(255);
  });
});

describe("computeRelief for part of a grid", () => {
  it("matches the same rectangle of the whole, and repeats the edge where it hangs over", () => {
    const heights = grid((c, r) => Math.sin(c / 3) * 40 + Math.cos(r / 4) * 25);
    const whole = computeRelief(heights, N, N, 10, 10);
    const part = computeRelief(heights, N, N, 10, 10, { c: 5, r: -2, cols: 12, rows: 9 });
    const pixel = (px: Uint8ClampedArray, i: number) => [...px.slice(i * 4, i * 4 + 4)];
    expect(pixel(part, 6 * 12 + 3)).toEqual(pixel(whole, 4 * N + 8));
    expect(pixel(part, 3)).toEqual(pixel(whole, 8));
  });
});

describe("castShadows", () => {
  const wall = grid((c) => (c === 20 ? 100 : 0));
  const at = (s: Uint8Array, c: number) => s[20 * N + c];

  it("shades the side away from the sun, as far as the sun is low", () => {
    const s = castShadows(wall, N, N, 10, 10, [1, 1, 0], 1); // 45° in the east: a 100 m shadow to the west
    expect(at(s, 25)).toBe(255);
    expect(at(s, 20)).toBe(255);
    expect(at(s, 15)).toBe(0);
    expect(at(s, 8)).toBe(255);
  });

  it("follows the sun round to the other side, and handles overhead and set suns", () => {
    const s = castShadows(wall, N, N, 10, 10, [-1, 1, 0.2], 1);
    expect(at(s, 25)).toBe(0);
    expect(at(s, 15)).toBe(255);
    expect(castShadows(wall, N, N, 10, 10, [0, 1, 0]).every((v) => v === 255)).toBe(true);
    expect(castShadows(wall, N, N, 10, 10, [1, -0.1, 0]).every((v) => v === 0)).toBe(true);
  });
});
