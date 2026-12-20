import { describe, expect, it } from "vitest";
import { buildRoutePreview } from "./routePreview";

describe("buildRoutePreview", () => {
  it("returns null for empty, malformed, or degenerate inputs", () => {
    expect(buildRoutePreview(null, null)).toBeNull();
    expect(buildRoutePreview("{bad json", null)).toBeNull();
    expect(buildRoutePreview(JSON.stringify({ t0: 0, pts: [[0, 40.5, -111.6, 2600]] }), null)).toBeNull();
    expect(
      buildRoutePreview(
        JSON.stringify({
          t0: 0,
          pts: [
            [0, 40.5, -111.6, 2600],
            [10, 40.5, -111.6, 2605],
          ],
        }),
        null,
      ),
    ).toBeNull();
  });

  it("groups consecutive run, lift, and skin segments and excludes drives", () => {
    const t0 = 1_700_000_000_000;
    const track = {
      t0,
      pts: [
        [0, 40.50, -111.70, 2200], // drive (should be excluded)
        [10, 40.51, -111.69, 2250], // drive
        [100, 40.58, -111.64, 2600], // lift start
        [110, 40.585, -111.635, 2800], // lift end
        [120, 40.59, -111.63, 3000], // skin start
        [130, 40.595, -111.625, 3200], // skin peak (summit)
        [140, 40.588, -111.632, 2900], // run
        [150, 40.581, -111.639, 2650], // run end
      ],
    };
    const segments = [
      { kind: "drive", startT: t0, endT: t0 + 20_000 },
      { kind: "lift", startT: t0 + 100_000, endT: t0 + 115_000 },
      { kind: "skin", startT: t0 + 116_000, endT: t0 + 135_000 },
      { kind: "run", startT: t0 + 136_000, endT: t0 + 160_000 },
    ];

    const preview = buildRoutePreview(JSON.stringify(track), JSON.stringify(segments));
    expect(preview).not.toBeNull();
    expect(preview!.paths.map((p) => p.kind)).toEqual(["lift", "skin", "run"]);
    expect(preview!.minEleFt).toBe(Math.round(2600 * 3.28084));
    expect(preview!.maxEleFt).toBe(Math.round(3200 * 3.28084));
    expect(preview!.coordLabel).toMatch(/^40\.59°N 111\.63°W$/);
    expect(preview!.start).not.toBeNull();
    expect(preview!.summit).not.toBeNull();
  });

  it("applies cosine-latitude scaling so equal degree spans are narrower horizontally at mid-latitudes", () => {
    const t0 = 1_700_000_000_000;
    const track = {
      t0,
      pts: [
        [0, 60.0, -110.0, 1000],
        [10, 60.0, -109.9, 1050],
        [20, 60.1, -109.9, 1100],
      ],
    };
    // Use a square viewport to directly verify cos(60°) ≈ 0.5 horizontal compression
    const preview = buildRoutePreview(JSON.stringify(track), null, 400, 400);
    expect(preview).not.toBeNull();
    const nums = preview!.paths[0].d.match(/-?\d+(\.\d+)?/g)!.map(Number);
    const xs = [nums[0], nums[2], nums[4]];
    const ys = [nums[1], nums[3], nums[5]];
    const dx = Math.max(...xs) - Math.min(...xs);
    const dy = Math.max(...ys) - Math.min(...ys);
    expect(dx / dy).toBeCloseTo(0.5, 1);
  });

  it("falls back to all valid points when segment JSON is missing or invalid", () => {
    const t0 = 1_700_000_000_000;
    const track = {
      t0,
      pts: [
        [0, 40.6, -111.5, 2500],
        [10, 40.61, -111.51, 2700],
        [20, 40.62, -111.5, 2900],
      ],
    };
    const preview = buildRoutePreview(JSON.stringify(track), "not-json");
    expect(preview).not.toBeNull();
    expect(preview!.paths).toHaveLength(1);
    expect(preview!.paths[0].kind).toBe("run");
  });
});
