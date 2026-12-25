import type { MountainData } from "./types";

/*
 * Ground detail: the real shape of the steep, rocky parts of a mountain. The base grid has a point every
 * 40 m, which rounds a cliff band or a chute down to a smooth slope. For the tiles that lose the most,
 * scripts/build-relief.ts bakes lidar heights every 5 m, stored as the difference from the base grid.
 * Pure maths, shared by the bake script, the viewer and tests.
 */

/** A tile is this many base-grid cells across (320 m)... */
export const TILE_CELLS = 8;
/** ...with this many height samples per cell (5 m)... */
export const SUB = 8;
/** ...so this many samples per side. The far edges belong to the next tile, or are zero. */
export const TILE_N = TILE_CELLS * SUB;
/** Ground-normal pixels per cell in the matching image (3.3 m), and the border copied around each tile. */
export const NORMAL_SUB = 12;
export const NORMAL_N = TILE_CELLS * NORMAL_SUB;
export const NORMAL_GUTTER = 2;
/** Heights are stored in steps of this many metres. */
const STEP_M = 0.25;
const MAGIC = 0x47445431; // "GDT1"

export interface GroundDetail {
  /** tiles across the base grid */
  tileCols: number;
  tileRows: number;
  /** [column, row] of each tile there is detail for */
  tiles: [number, number][];
  /** which entry of `tiles` covers a tile position (row × tileCols + column), or -1 */
  lookup: Int32Array;
  /** height above the base grid (m), TILE_N × TILE_N per tile */
  offsets: Float32Array;
}

/** Whole tiles only: the last few rows and columns are out in the haze at the map's edge. */
export const tileGrid = (grid: Pick<MountainData["grid"], "cols" | "rows">) => ({
  tileCols: Math.floor((grid.cols - 1) / TILE_CELLS),
  tileRows: Math.floor((grid.rows - 1) / TILE_CELLS),
});

export function createDetail(grid: Pick<MountainData["grid"], "cols" | "rows">, tiles: [number, number][], offsets: Float32Array): GroundDetail {
  const { tileCols, tileRows } = tileGrid(grid);
  const lookup = new Int32Array(tileCols * tileRows).fill(-1);
  tiles.forEach(([c, r], i) => {
    if (c >= tileCols || r >= tileRows) throw new Error("ground detail doesn't match this mountain's grid");
    lookup[r * tileCols + c] = i;
  });
  return { tileCols, tileRows, tiles, lookup, offsets };
}

/** Offset at a sample position counted from the grid's north-west corner; 0 where there's no detail. */
export function offsetAtSample(d: GroundDetail, sc: number, sr: number): number {
  const c = Math.floor(sc / TILE_N);
  const r = Math.floor(sr / TILE_N);
  if (c < 0 || r < 0 || c >= d.tileCols || r >= d.tileRows) return 0;
  const i = d.lookup[r * d.tileCols + c];
  return i < 0 ? 0 : d.offsets[(i * TILE_N + (sr - r * TILE_N)) * TILE_N + (sc - c * TILE_N)];
}

/** Offset (m) at a base-grid position given in cells, bilinear between samples. */
export function offsetAt(d: GroundDetail, cellC: number, cellR: number): number {
  const tc = Math.floor(cellC / TILE_CELLS);
  const tr = Math.floor(cellR / TILE_CELLS);
  if (tc < 0 || tr < 0 || tc >= d.tileCols || tr >= d.tileRows || d.lookup[tr * d.tileCols + tc] < 0) return 0;
  const fc = cellC * SUB;
  const fr = cellR * SUB;
  const c = Math.floor(fc);
  const r = Math.floor(fr);
  const u = fc - c;
  const v = fr - r;
  return (
    (offsetAtSample(d, c, r) * (1 - u) + offsetAtSample(d, c + 1, r) * u) * (1 - v) + (offsetAtSample(d, c, r + 1) * (1 - u) + offsetAtSample(d, c + 1, r + 1) * u) * v
  );
}

/** How the tiles are laid out in the ground-normal image. */
export function normalAtlas(tileCount: number) {
  const cell = NORMAL_N + NORMAL_GUTTER * 2;
  const across = Math.max(1, Math.ceil(Math.sqrt(tileCount)));
  return { cell, across, width: across * cell, height: Math.max(1, Math.ceil(tileCount / across)) * cell };
}

/**
 * Packs offsets into bytes that gzip well: each sample as its difference from what its neighbours
 * suggest (left + above - above-left). Predictions use the decoded values, so rounding never builds up.
 */
export function encodeDetail(tiles: [number, number][], offsets: Float32Array): Uint8Array {
  const out = new Uint8Array(8 + tiles.length * 4 + offsets.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, MAGIC);
  view.setUint32(4, tiles.length);
  tiles.forEach(([c, r], i) => {
    view.setUint16(8 + i * 4, c);
    view.setUint16(10 + i * 4, r);
  });
  const q = new Int32Array(offsets.length);
  eachSample(tiles.length, q, (i, guess) => {
    const d = Math.max(-127, Math.min(127, Math.round(offsets[i] / STEP_M) - guess));
    view.setInt8(8 + tiles.length * 4 + i, d);
    return guess + d;
  });
  return out;
}

export function decodeDetail(bytes: Uint8Array, grid: Pick<MountainData["grid"], "cols" | "rows">): GroundDetail {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.byteLength < 8 || view.getUint32(0) !== MAGIC) throw new Error("not a ground detail file");
  const n = view.getUint32(4);
  const start = 8 + n * 4;
  if (bytes.byteLength !== start + n * TILE_N * TILE_N) throw new Error("ground detail file is cut short");
  const tiles = Array.from({ length: n }, (_, i): [number, number] => [view.getUint16(8 + i * 4), view.getUint16(10 + i * 4)]);
  const q = new Int32Array(n * TILE_N * TILE_N);
  eachSample(n, q, (i, guess) => guess + view.getInt8(start + i));
  return createDetail(grid, tiles, Float32Array.from(q, (v) => v * STEP_M));
}

function eachSample(tileCount: number, q: Int32Array, value: (i: number, guess: number) => number) {
  for (let t = 0, i = 0; t < tileCount; t++)
    for (let r = 0; r < TILE_N; r++)
      for (let c = 0; c < TILE_N; c++, i++) {
        const left = c ? q[i - 1] : 0;
        const above = r ? q[i - TILE_N] : 0;
        q[i] = value(i, c && r ? left + above - q[i - TILE_N - 1] : left + above);
      }
}
