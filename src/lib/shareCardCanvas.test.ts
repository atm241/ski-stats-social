import { describe, expect, it } from "vitest";
import {
  contrastRatio,
  downsample,
  MAX_CARD_TRACK_POINTS,
  normalizeTrackForCard,
  SHARE_CARD_PALETTES,
  SHARE_CARD_THEMES,
  truncateCaption,
} from "./shareCardCanvas";

describe("share card palettes", () => {
  it("defines a palette for every theme, including Swiss Topo Paper", () => {
    expect(SHARE_CARD_THEMES).toEqual(["obsidian", "alpenglow", "paper"]);
    for (const t of SHARE_CARD_THEMES) expect(SHARE_CARD_PALETTES[t]).toBeDefined();
  });

  it("exposes the paper editorial tokens", () => {
    const p = SHARE_CARD_PALETTES.paper;
    expect(p).toMatchObject({
      light: true,
      bg0: "#F6F5F1",
      bg1: "#EAE7DF",
      bgRgb: "246, 245, 241",
      ink: "#1C2330",
      labelInk: "#5B6475",
      trackA: "#E2482B",
      dot: "#E2482B",
      vert: "#E2482B",
      casing: "#FFFFFF",
      contourLine: "rgba(28, 35, 48, 0.08)",
      contourBand: "rgba(134, 179, 209, 0.18)",
      stickerFill: "rgba(246, 245, 241, 0.94)",
      photoFooter: "paper",
    });
    // the dark themes keep their scrim / glow behaviour
    expect(SHARE_CARD_PALETTES.obsidian).toMatchObject({ light: false, casing: null, photoFooter: "scrim" });
    expect(SHARE_CARD_PALETTES.alpenglow).toMatchObject({ light: false, casing: null, photoFooter: "scrim" });
  });

  it("keeps paper text at WCAG contrast — never light-on-light", () => {
    const p = SHARE_CARD_PALETTES.paper;
    for (const bg of [p.bg0, p.bg1]) {
      expect(contrastRatio(p.ink, bg)).toBeGreaterThanOrEqual(7); // AAA body text
      expect(contrastRatio(p.labelInk, bg)).toBeGreaterThanOrEqual(4.5); // AA small labels
      expect(contrastRatio(p.vert, bg)).toBeGreaterThanOrEqual(3); // AA large display numbers
    }
  });

  it("keeps primary ink legible on every theme's background", () => {
    for (const t of SHARE_CARD_THEMES) expect(contrastRatio(SHARE_CARD_PALETTES[t].ink, SHARE_CARD_PALETTES[t].bg0)).toBeGreaterThanOrEqual(7);
  });

  it("computes textbook contrast ratios", () => {
    expect(contrastRatio("#000000", "#FFFFFF")).toBeCloseTo(21);
    expect(contrastRatio("#777777", "#777777")).toBeCloseTo(1);
  });
});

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
