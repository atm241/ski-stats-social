/**
 * Pure helpers for the zero-WebGL 2D trail map: lat/lon → SVG projection with latitude aspect
 * correction, polyline paths, run colours, and marching-squares topo contours from the elevation grid.
 */
import type { MountainData } from "./types";

export interface Projector {
  width: number;
  height: number;
  project: (lon: number, lat: number) => [number, number];
}

/** Equirectangular projection of `bbox` onto a `width`-wide viewBox, x scaled by cos(mid-latitude). */
export function createProjector(bbox: [number, number, number, number], width = 1000): Projector {
  const [west, south, east, north] = bbox;
  const spanLon = Math.max(1e-9, east - west);
  const spanLat = Math.max(1e-9, north - south);
  const k = Math.cos((((south + north) / 2) * Math.PI) / 180);
  const height = (width * spanLat) / Math.max(1e-9, spanLon * k);
  return {
    width,
    height,
    project: (lon, lat) => [((lon - west) / spanLon) * width, ((north - lat) / spanLat) * height],
  };
}

const r1 = (v: number) => Math.round(v * 10) / 10;

/** SVG path `d` for a [lon, lat] polyline. */
export function pathD(coords: [number, number][], proj: Projector): string {
  let d = "";
  coords.forEach(([lon, lat], i) => {
    const [x, y] = proj.project(lon, lat);
    d += `${i ? "L" : "M"}${r1(x)} ${r1(y)}`;
  });
  return d;
}

/** North American trail-map colours (and theme tokens) by OSM difficulty. */
export function runColor2D(difficulty: string | null): string {
  switch (difficulty) {
    case "novice":
    case "easy":
      return "var(--color-green-run, #34d399)";
    case "intermediate":
      return "var(--color-blue-run, #3b82f6)";
    case "advanced":
    case "expert":
      return "var(--color-black-run, #e5e7eb)";
    case "freeride":
    case "extreme":
      return "var(--color-orange-run, #fb923c)";
    default:
      return "#8a96b3";
  }
}

/** Pick a round contour interval giving roughly `target` lines over the relief. */
export function contourStep(minEle: number, maxEle: number, target = 18): number {
  const raw = Math.max(1, maxEle - minEle) / target;
  return [10, 20, 25, 50, 100, 200, 250, 500].find((s) => s >= raw) ?? 1000;
}

/**
 * Marching-squares contour lines over the elevation grid (row 0 = north edge, col 0 = west edge, exactly
 * spanning the bbox), downsampled to at most `maxCells` per side. Returns one path per level.
 */
export function contourPaths(
  grid: MountainData["grid"],
  size: { width: number; height: number },
  opts: { maxCells?: number; target?: number } = {},
): { level: number; major: boolean; d: string }[] {
  const { cols, rows, heights } = grid;
  if (cols < 2 || rows < 2 || heights.length < cols * rows) return [];
  const stride = Math.max(1, Math.ceil(Math.max(cols, rows) / (opts.maxCells ?? 140)));
  const gc = Math.floor((cols - 1) / stride) + 1;
  const gr = Math.floor((rows - 1) / stride) + 1;
  const h = new Float32Array(gc * gr);
  let min = Infinity;
  let max = -Infinity;
  for (let r = 0; r < gr; r++)
    for (let c = 0; c < gc; c++) {
      const v = heights[r * stride * cols + c * stride];
      h[r * gc + c] = v;
      if (v < min) min = v;
      if (v > max) max = v;
    }
  const step = contourStep(min, max, opts.target);
  // downsampled cell c sits at original column c·stride; the full grid spans the viewBox
  const sx = (stride * size.width) / (cols - 1);
  const sy = (stride * size.height) / (rows - 1);
  const out: { level: number; major: boolean; d: string }[] = [];
  for (let level = Math.ceil(min / step) * step; level < max; level += step) {
    let d = "";
    for (let r = 0; r < gr - 1; r++)
      for (let c = 0; c < gc - 1; c++) {
        const tl = h[r * gc + c];
        const tr = h[r * gc + c + 1];
        const br = h[(r + 1) * gc + c + 1];
        const bl = h[(r + 1) * gc + c];
        const idx = (tl >= level ? 8 : 0) | (tr >= level ? 4 : 0) | (br >= level ? 2 : 0) | (bl >= level ? 1 : 0);
        if (idx === 0 || idx === 15) continue;
        const t = (a: number, b: number) => (a === b ? 0.5 : (level - a) / (b - a));
        // edge crossing points in grid units (x = col, y = row)
        const top: [number, number] = [c + t(tl, tr), r];
        const right: [number, number] = [c + 1, r + t(tr, br)];
        const bottom: [number, number] = [c + t(bl, br), r + 1];
        const left: [number, number] = [c, r + t(tl, bl)];
        const segs: [number, number][][] = [];
        switch (idx) {
          case 1:
          case 14:
            segs.push([left, bottom]);
            break;
          case 2:
          case 13:
            segs.push([bottom, right]);
            break;
          case 3:
          case 12:
            segs.push([left, right]);
            break;
          case 4:
          case 11:
            segs.push([top, right]);
            break;
          case 5:
            segs.push([left, top], [bottom, right]);
            break;
          case 6:
          case 9:
            segs.push([top, bottom]);
            break;
          case 7:
          case 8:
            segs.push([left, top]);
            break;
          case 10:
            segs.push([top, right], [left, bottom]);
            break;
        }
        for (const [a, b] of segs) d += `M${r1(a[0] * sx)} ${r1(a[1] * sy)}L${r1(b[0] * sx)} ${r1(b[1] * sy)}`;
      }
    if (d) out.push({ level, major: Math.round(level / step) % 5 === 0, d });
  }
  return out;
}

const BAND_STEPS = [2000, 1500, 1000, 750, 500, 400, 300, 250, 200, 150, 100, 75, 50, 25, 20, 10, 5, 2, 1];

export interface ElevationBand {
  /** 0 = valley floor (whole map) … `count - 1` = summit tier */
  tier: number;
  /** cells at or above this elevation (m) are inside the band */
  level: number;
  d: string;
}

/**
 * Stepped (hypsometric) elevation tiers over the grid for Swiss-style shaded relief. Bands are
 * *cumulative*: tier k covers every cell at or above its level, so stacking them with low opacity
 * darkens/brightens toward the summit with no anti-aliasing seams between tiers. Each tier is one
 * SVG path of horizontal run-length-encoded cell rectangles (`M x0 y0 H x1 V y1 H x0 Z`), so a whole
 * resort costs `stepCount`-ish DOM nodes. Levels snap to a round interval (the one giving a tier count
 * closest to `stepCount`) so band edges mostly coincide with contour strokes. [] for empty/flat grids.
 */
export function elevationBands(
  grid: MountainData["grid"],
  size: { width: number; height: number },
  stepCount = 7,
  opts: { maxCells?: number } = {},
): ElevationBand[] {
  const { cols, rows, heights } = grid;
  if (cols < 2 || rows < 2 || heights.length < cols * rows) return [];
  const stride = Math.max(1, Math.ceil(Math.max(cols, rows) / (opts.maxCells ?? 160)));
  const gc = Math.floor((cols - 1) / stride) + 1;
  const gr = Math.floor((rows - 1) / stride) + 1;
  let min = Infinity;
  let max = -Infinity;
  for (let r = 0; r < gr; r++)
    for (let c = 0; c < gc; c++) {
      const v = heights[r * stride * cols + c * stride];
      if (v < min) min = v;
      if (v > max) max = v;
    }
  if (!(max > min)) return [];
  const levelsFor = (step: number) => {
    const ls = [min];
    for (let level = Math.ceil(min / step) * step; level < max; level += step) if (level > min) ls.push(level);
    return ls;
  };
  // the round interval whose tier count lands closest to `stepCount`
  let levels = levelsFor(max - min);
  for (const step of BAND_STEPS) {
    const ls = levelsFor(step);
    if (Math.abs(ls.length - stepCount) < Math.abs(levels.length - stepCount)) levels = ls;
    if (ls.length > stepCount * 3) break;
  }

  // tier per downsampled sample
  const tiers = new Uint8Array(gc * gr);
  for (let r = 0; r < gr; r++)
    for (let c = 0; c < gc; c++) {
      const v = heights[r * stride * cols + c * stride];
      let t = 0;
      while (t + 1 < levels.length && v >= levels[t + 1]) t++;
      tiers[r * gc + c] = t;
    }

  // cell edges: each sample owns the half-cell around it, clamped to (and stretched to fill) the viewBox
  const sx = (stride * size.width) / (cols - 1);
  const sy = (stride * size.height) / (rows - 1);
  const xEdge = (c: number) => (c <= 0 ? 0 : c >= gc ? size.width : r1((c - 0.5) * sx));
  const yEdge = (r: number) => (r <= 0 ? 0 : r >= gr ? size.height : r1((r - 0.5) * sy));

  const out: ElevationBand[] = [];
  for (let k = 0; k < levels.length; k++) {
    let d = "";
    for (let r = 0; r < gr; r++) {
      const y0 = yEdge(r);
      const y1 = yEdge(r + 1);
      let c = 0;
      while (c < gc) {
        if (tiers[r * gc + c] < k) {
          c++;
          continue;
        }
        const start = c;
        while (c < gc && tiers[r * gc + c] >= k) c++;
        const x0 = xEdge(start);
        d += `M${x0} ${y0}H${xEdge(c)}V${y1}H${x0}Z`;
      }
    }
    if (d) out.push({ tier: k, level: levels[k], d });
  }
  return out;
}

/**
 * Per-layer fill opacity for cumulative bands so the *composited* opacity of tier k ramps linearly
 * from `lo` (valley) to `hi` (summit): solves 1 − ∏(1 − aᵢ) = target for each stacked layer.
 */
export function bandOpacity(tier: number, count: number, lo = 0.03, hi = 0.18): number {
  const target = (k: number) => (count <= 1 ? lo : lo + ((hi - lo) * k) / (count - 1));
  if (tier <= 0) return target(0);
  return 1 - (1 - target(tier)) / (1 - target(tier - 1));
}
