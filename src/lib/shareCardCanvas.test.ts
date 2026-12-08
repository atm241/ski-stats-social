import { describe, expect, it } from "vitest";
import { downsample, MAX_CARD_TRACK_POINTS, normalizeTrackForCard, truncateCaption } from "./shareCardCanvas";

const bounds = (pts: { x: number; y: number }[]) => ({
  minX: Math.min(...pts.map((p) => p.x)),
  maxX: Math.max(...pts.map((p) => p.x)),
  minY: Math.min(...pts.map((p) => p.y)),
  maxY: Math.max(...pts.map((p) => p.y)),
});

describe("normalizeTrackForCard", () => {
  it("returns nothing for an empty or all-invalid track", () => {
    expect(normalizeTrackForCard([])).toEqual([]);
    expect(normalizeTrackForCard([[NaN, 40], [-111, Infinity]])).toEqual([]);
  });

  it("centers a single point (or a stationary track) in the box", () => {
    expect(normalizeTrackForCard([[-111.6, 40.58]], { width: 200, height: 100 })).toEqual([{ x: 100, y: 50 }]);
    expect(normalizeTrackForCard([[-111.6, 40.58], [-111.6, 40.58]], { width: 200, height: 100 })).toEqual([
      { x: 100, y: 50 },
      { x: 100, y: 50 },
    ]);
  });

  it("scales the bounding box into the unit square with north up", () => {
    // at the equator a degree of lon ≈ a degree of lat, so a square stays square
    const pts = normalizeTrackForCard([[0, 0], [1, 1], [0.5, 0.25]]);
    expect(pts[0].x).toBeCloseTo(0);
    expect(pts[0].y).toBeCloseTo(1); // south-west → bottom-left
    expect(pts[1].x).toBeCloseTo(1);
    expect(pts[1].y).toBeCloseTo(0); // north-east → top-right
    expect(pts[2].x).toBeCloseTo(0.5);
    expect(pts[2].y).toBeCloseTo(0.75);
  });

  it("preserves aspect ratio and centers inside the padding", () => {
    // 2° wide × 1° tall at the equator into a 300×300 box with 50px padding → 200 wide, 100 tall
    const pts = normalizeTrackForCard([[0, 0], [2, 1]], { width: 300, height: 300, padding: 50 });
    const b = bounds(pts);
    expect(b.minX).toBeCloseTo(50);
    expect(b.maxX).toBeCloseTo(250);
    expect(b.maxY - b.minY).toBeCloseTo(100);
    expect((b.minY + b.maxY) / 2).toBeCloseTo(150);
  });

  it("corrects longitude for latitude so tracks aren't stretched east-west", () => {
    // at 60°N a degree of longitude is half as long as a degree of latitude
    const pts = normalizeTrackForCard([[0, 60], [1, 60.5]], { width: 100, height: 100 });
    const b = bounds(pts);
    expect((b.maxX - b.minX) / (b.maxY - b.minY)).toBeCloseTo(1, 1);
  });

  it("handles a perfectly straight north-south line without dividing by zero", () => {
    const pts = normalizeTrackForCard([[-111, 40], [-111, 41]], { width: 100, height: 200, padding: 10 });
    expect(pts.every((p) => p.x === 50)).toBe(true);
    expect(bounds(pts).minY).toBeCloseTo(10);
    expect(bounds(pts).maxY).toBeCloseTo(190);
  });

  it("caps long tracks at the point budget, keeping the ends", () => {
    const long: [number, number][] = Array.from({ length: 5000 }, (_, i) => [i / 5000, Math.sin(i / 300)]);
    const pts = normalizeTrackForCard(long, { width: 100, height: 100 });
    expect(pts).toHaveLength(MAX_CARD_TRACK_POINTS);
    // lon increases monotonically, so the first/last kept points are the west/east extremes
    expect(pts[0].x).toBe(bounds(pts).minX);
    expect(pts.at(-1)!.x).toBe(bounds(pts).maxX);
  });
});

describe("downsample", () => {
  it("keeps short lists and evenly samples long ones", () => {
    expect(downsample([1, 2, 3], 5)).toEqual([1, 2, 3]);
    expect(downsample([0, 1, 2, 3, 4, 5, 6, 7, 8], 3)).toEqual([0, 4, 8]);
  });
});

describe("truncateCaption", () => {
  it("collapses whitespace and leaves short captions alone", () => {
    expect(truncateCaption("  Knee-deep \n in Jupiter  ")).toBe("Knee-deep in Jupiter");
    expect(truncateCaption(null)).toBe("");
  });

  it("cuts long captions to at most 90 chars on a word boundary", () => {
    const out = truncateCaption("Pow ".repeat(40));
    expect(out.length).toBeLessThanOrEqual(90);
    expect(out.endsWith("Pow…")).toBe(true);
  });
});
