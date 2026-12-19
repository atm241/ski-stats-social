import { describe, expect, it } from "vitest";
import type { MountainData } from "@/lib/mountain/types";
import { buildPosterSvg, type PosterInput } from "./poster";

const sampleMountain: MountainData = {
  slug: "test-peak",
  name: "Test Peak",
  bbox: [-111.55, 40.58, -111.45, 40.66],
  grid: {
    cols: 5,
    rows: 5,
    cellM: 1000,
    widthM: 4000,
    depthM: 4000,
    heights: [
      2200, 2300, 2400, 2300, 2200,
      2300, 2500, 2700, 2500, 2300,
      2400, 2700, 3000, 2700, 2400,
      2300, 2500, 2700, 2500, 2300,
      2200, 2300, 2400, 2300, 2200,
    ],
  },
  runs: [{ id: 1, name: "Apex", difficulty: "advanced", coords: [[-111.5, 40.62], [-111.48, 40.60]] }],
  lifts: [{ id: 1, name: "Summit Quad", type: "chair_lift", coords: [[-111.48, 40.60], [-111.5, 40.62]] }],
  peaks: [{ name: "Test <Peak>", ele: 3000, coord: [-111.5, 40.62] }],
  attribution: "",
};

const baseInput: PosterInput = {
  resortName: "Deer Valley & <Friends>",
  localDate: "2026-12-11",
  skierName: "Pierce",
  verticalM: 2273,
  uphillM: 0,
  distanceM: 18500,
  maxSpeedMps: 21.7,
  runCount: 8,
  peakEleM: 2836,
  trackPoints: [
    [-111.51, 40.63],
    [-111.5, 40.62],
    [-111.48, 40.60],
  ],
  style: "paper",
};

describe("buildPosterSvg", () => {
  it("renders resort contours, escaped XML, and telemetry across all three styles", () => {
    for (const style of ["paper", "blueprint", "obsidian"] as const) {
      const svg = buildPosterSvg({ ...baseInput, mountain: sampleMountain, style });
      expect(svg.startsWith("<svg ")).toBe(true);
      expect(svg.endsWith("</svg>")).toBe(true);
      expect(svg).toContain("DEER VALLEY &amp; &lt;FRIENDS&gt;");
      expect(svg).toContain("TEST &lt;PEAK&gt;");
      expect(svg).not.toContain("<Friends>");
      expect(svg).toContain("FT");
    }
  });

  it("renders cleanly without a prebuilt mountain (backcountry fallback)", () => {
    const svg = buildPosterSvg({ ...baseInput, resortName: null, uphillM: 900, mountain: null, style: "blueprint", showWatermark: false });
    expect(svg).toContain("BACKCOUNTRY TOUR");
    expect(svg).toContain("PRINTED FOR PERSONAL COLLECTION");
    expect(svg).toContain("<line ");
  });
});
