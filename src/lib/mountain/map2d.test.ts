import { describe, expect, it } from "vitest";
import { bandOpacity, contourPaths, contourStep, createProjector, elevationBands, pathD, runColor2D } from "./map2d";

describe("createProjector", () => {
  it("maps bbox corners to the viewBox corners", () => {
    const p = createProjector([-111.7, 40.5, -111.6, 40.6], 1000);
    expect(p.project(-111.7, 40.6)).toEqual([0, 0]);
    const [x, y] = p.project(-111.6, 40.5);
    expect(x).toBeCloseTo(1000);
    expect(y).toBeCloseTo(p.height);
  });

  it("corrects aspect for latitude (a square degree box is taller than wide at 60°N)", () => {
    const p = createProjector([10, 59.5, 11, 60.5], 1000);
    expect(p.height / p.width).toBeCloseTo(1 / Math.cos((60 * Math.PI) / 180), 3);
    const eq = createProjector([10, -0.5, 11, 0.5], 1000);
    expect(eq.height).toBeCloseTo(1000, 1);
  });
});

describe("pathD", () => {
  it("builds an M/L path", () => {
    const p = createProjector([0, 0, 1, 1], 100);
    expect(pathD([[0, 1], [1, 0]], p)).toMatch(/^M0 0L100 \d/);
  });
});

describe("runColor2D", () => {
  it("uses North American trail colours", () => {
    expect(runColor2D("easy")).toContain("#34d399");
    expect(runColor2D("intermediate")).toContain("#3b82f6");
    expect(runColor2D("expert")).toContain("#e5e7eb");
    expect(runColor2D("extreme")).toContain("#fb923c");
  });
});

describe("contourPaths", () => {
  it("draws contours across a simple slope", () => {
    const cols = 5;
    const rows = 5;
    const heights = Array.from({ length: cols * rows }, (_, i) => (i % cols) * 100); // rises west → east
    const paths = contourPaths({ cols, rows, cellM: 10, widthM: 40, depthM: 40, heights }, { width: 400, height: 400 }, { target: 4 });
    expect(contourStep(0, 400, 4)).toBe(100);
    expect(paths.map((p) => p.level)).toEqual([100, 200, 300]);
    // the 200 m line runs straight north → south at x = 200
    expect(paths[1].d).toContain("M200 0L200 100");
  });

  it("returns nothing for a flat or empty grid", () => {
    expect(contourPaths({ cols: 2, rows: 2, cellM: 1, widthM: 1, depthM: 1, heights: [5, 5, 5, 5] }, { width: 10, height: 10 })).toEqual([]);
    expect(contourPaths({ cols: 1, rows: 1, cellM: 1, widthM: 1, depthM: 1, heights: [5] }, { width: 10, height: 10 })).toEqual([]);
  });
});

describe("elevationBands", () => {
  const slope = { cols: 5, rows: 5, cellM: 10, widthM: 40, depthM: 40, heights: Array.from({ length: 25 }, (_, i) => (i % 5) * 100) };

  it("returns nothing for a flat, empty or truncated grid", () => {
    expect(elevationBands({ cols: 2, rows: 2, cellM: 1, widthM: 1, depthM: 1, heights: [5, 5, 5, 5] }, { width: 10, height: 10 })).toEqual([]);
    expect(elevationBands({ cols: 1, rows: 1, cellM: 1, widthM: 1, depthM: 1, heights: [5] }, { width: 10, height: 10 })).toEqual([]);
    expect(elevationBands({ cols: 3, rows: 3, cellM: 1, widthM: 1, depthM: 1, heights: [1, 2] }, { width: 10, height: 10 })).toEqual([]);
  });

  it("builds one cumulative RLE path per round-elevation tier", () => {
    const bands = elevationBands(slope, { width: 400, height: 400 }, 4);
    expect(bands.map((b) => b.tier)).toEqual([0, 1, 2, 3]);
    expect(bands.map((b) => b.level)).toEqual([0, 100, 200, 300]);
    // valley tier covers the whole map, one full-width run per row
    expect(bands[0].d.startsWith("M0 0H400V50H0Z")).toBe(true);
    expect(bands[0].d.match(/M/g)).toHaveLength(5);
    // tier 2 = columns ≥ 200 m, starting half a cell west of column 2 and running to the east edge
    expect(bands[2].d).toContain("M150 0H400V50H150Z");
    expect(bands[3].d).toContain("M250 350H400V400H250Z");
  });

  it("emits only valid closed M/H/V/Z subpaths with a small DOM footprint", () => {
    const cols = 60;
    const rows = 40;
    const heights = Array.from({ length: cols * rows }, (_, i) => 1500 + 900 * Math.sin((i % cols) / 9) * Math.cos(Math.floor(i / cols) / 7));
    const bands = elevationBands({ cols, rows, cellM: 30, widthM: 1770, depthM: 1170, heights }, { width: 1000, height: 660 }, 7);
    expect(bands.length).toBeGreaterThanOrEqual(5);
    expect(bands.length).toBeLessThanOrEqual(12);
    for (const b of bands) expect(b.d).toMatch(/^(M-?[\d.]+ -?[\d.]+H-?[\d.]+V-?[\d.]+H-?[\d.]+Z)+$/);
    // the valley tier is one merged run per row
    expect(bands[0].d.split("M").length - 1).toBe(rows);
  });

  it("ramps composited opacity from valley to summit", () => {
    const n = 7;
    let remaining = 1;
    for (let k = 0; k < n; k++) remaining *= 1 - bandOpacity(k, n);
    expect(1 - remaining).toBeCloseTo(0.18, 6);
    expect(bandOpacity(0, n)).toBeCloseTo(0.03, 6);
    expect(bandOpacity(3, n)).toBeGreaterThan(0);
  });
});
