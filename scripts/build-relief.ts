/**
 * Bakes what the 3D viewer needs to show a mountain's real shape between the points of its 40 m grid:
 *   relief/<slug>.jpg  whole mountain at ~9 m. red/green = the ground's true surface normal (x east, z south),
 *                      blue = how much open sky each spot sees
 *   detail/<slug>.bin  real heights every 5 m for the tiles the grid flattens most: cliffs, chutes, gullies
 *                      (src/lib/mountain/detail.ts, gzipped)
 *   detail/<slug>.jpg  the same normals and sky for those tiles, at 3.3 m
 *
 *   npx tsx scripts/build-relief.ts deer-valley
 *   npx tsx scripts/build-relief.ts --all
 *
 * Run it after build-cliffs.ts, whose rock helps pick the tiles.
 *
 * Elevation: public 1 m lidar in the US and parts of Canada (scripts/lib/lidar.ts), and AWS Open Data
 * "Terrain Tiles" where there is none.
 */
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import sharp from "sharp";
import { encodeDetail, NORMAL_GUTTER, NORMAL_N, NORMAL_SUB, normalAtlas, SUB, TILE_CELLS, TILE_N, tileGrid } from "../src/lib/mountain/detail";
import { computeRelief } from "../src/lib/mountain/relief";
import { createTerrain, densify } from "../src/lib/mountain/terrain";
import type { MountainData } from "../src/lib/mountain/types";
import { openLidar } from "./lib/lidar";
import { openTerrarium } from "./lib/terrarium";

const CELL_M = 9;
const MAX_PX = 1536;
/** A tile earns its own heights when the grid is off by this much (m, rms) or it holds this many 8 m rock cells. */
const MIN_ERROR_M = 3;
const MIN_ROCK = 8;
/** Most tiles per mountain, the worst ones people ski first: keeps the download and the phone's memory in check. */
const MAX_TILES = 320;
/** Detail eases back to the plain grid over this many samples where the next tile has none. */
const FADE = 12;
const DIR = join("public", "mountains");

const STATES: Record<string, string> = {
  Alaska: "AK", California: "CA", Colorado: "CO", Idaho: "ID", Maine: "ME", Montana: "MT", Nevada: "NV", "New Hampshire": "NH", "New Mexico": "NM", "New York": "NY",
  Oregon: "OR", Utah: "UT", Vermont: "VT", Washington: "WA", "West Virginia": "WV", Wyoming: "WY", Michigan: "MI", Minnesota: "MN", Wisconsin: "WI", Pennsylvania: "PA",
};
/** Resorts that straddle a state line. */
const ALSO: Record<string, string[]> = { heavenly: ["CA"] };

function surveys(data: MountainData): string[] | "canada" | null {
  const resorts = JSON.parse(readFileSync(join("data", "resorts.json"), "utf8")) as { name: string; country: string; region: string }[];
  const [west, south, east, north] = data.bbox;
  const inBox = (r: { center?: [number, number] }) => !!r.center && r.center[0] > west && r.center[0] < east && r.center[1] > south && r.center[1] < north;
  const names = data.resorts ?? [data.name];
  const home = resorts.find((r) => names.includes(r.name) && inBox(r as { center?: [number, number] })) ?? resorts.find((r) => names.includes(r.name));
  if (!home) return null;
  if (home.country === "Canada") return "canada";
  const state = STATES[home.region];
  return state ? [state, ...(ALSO[data.slug] ?? [])] : null;
}

const imageOf = (rgba: Uint8ClampedArray, width: number, height: number) =>
  // 4:4:4 keeps the normal's two channels from smearing into each other
  sharp(rgba, { raw: { width, height, channels: 4 } }).removeAlpha().jpeg({ quality: 82, chromaSubsampling: "4:4:4", mozjpeg: true });
const kb = (file: string) => `${Math.round(statSync(file).size / 1024)} KB`;

async function build(slug: string) {
  const data = JSON.parse(readFileSync(join(DIR, `${slug}.json`), "utf8")) as MountainData;
  const { bbox, grid } = data;
  const terrain = createTerrain(data);
  const where = surveys(data);
  const found = where ? await openLidar(bbox, where) : null;
  const lidar = found && found.coverage > 0.5 ? found : null;
  const coarse = await openTerrarium(bbox);

  // --- heights on a fine grid whose points line up with the base grid's
  const cols = (grid.cols - 1) * NORMAL_SUB + 1;
  const rows = (grid.rows - 1) * NORMAL_SUB + 1;
  const stepX = grid.widthM / (cols - 1);
  const stepZ = grid.depthM / (rows - 1);
  const fine = new Float32Array(cols * rows);
  const surveyed = new Uint8Array(cols * rows);
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) {
      const [lon, lat] = terrain.toLonLat(c * stepX - grid.widthM / 2, r * stepZ - grid.depthM / 2);
      const h = lidar ? lidar.at(lon, lat) : NaN;
      surveyed[r * cols + c] = lidar ? +!Number.isNaN(h) : 1;
      fine[r * cols + c] = Number.isNaN(h) ? coarse(lon, lat) : h;
    }

  // --- the whole mountain, softened to ~9 m
  const cell = Math.max(CELL_M, Math.max(grid.widthM, grid.depthM) / MAX_PX);
  const rCols = Math.round(grid.widthM / cell);
  const rRows = Math.round(grid.depthM / cell);
  const soft = new Float32Array(rCols * rRows);
  for (let r = 0; r < rRows; r++)
    for (let c = 0; c < rCols; c++) {
      const fc = Math.round(((c + 0.5) / rCols) * (cols - 1));
      const fr = Math.round(((r + 0.5) / rRows) * (rows - 1));
      let sum = 0;
      let n = 0;
      for (let dr = -1; dr <= 1; dr++)
        for (let dc = -1; dc <= 1; dc++) {
          if (fr + dr < 0 || fc + dc < 0 || fr + dr >= rows || fc + dc >= cols) continue;
          sum += fine[(fr + dr) * cols + fc + dc];
          n++;
        }
      soft[r * rCols + c] = sum / n;
    }
  const reliefFile = join(DIR, "relief", `${slug}.jpg`);
  await imageOf(computeRelief(soft, rCols, rRows, grid.widthM / rCols, grid.depthM / rRows), rCols, rRows).toFile(reliefFile);

  // --- which tiles the 40 m grid gets wrong
  const { tileCols, tileRows } = tileGrid(grid);
  const rock = new Uint16Array(tileCols * tileRows);
  if (data.cliffs)
    for (let i = 0; i < data.cliffs.items.length; i += 5) {
      const k = data.cliffs.items[i];
      const tc = Math.floor((((k % data.cliffs.cols) + 0.5) * data.cliffs.cellM) / (grid.widthM / (grid.cols - 1)) / TILE_CELLS);
      const tr = Math.floor(((Math.floor(k / data.cliffs.cols) + 0.5) * data.cliffs.cellM) / (grid.depthM / (grid.rows - 1)) / TILE_CELLS);
      if (tc < tileCols && tr < tileRows) rock[tr * tileCols + tc]++;
    }
  // where people ski: a tile with a run through it counts most, then the ones beside it
  const skied = new Uint8Array(tileCols * tileRows);
  for (const run of data.runs)
    for (const [x, z] of densify(run.coords.map(([lon, lat]) => terrain.toXZ(lon, lat)), 40)) {
      const tc = Math.floor(((x / grid.widthM + 0.5) * (grid.cols - 1)) / TILE_CELLS);
      const tr = Math.floor(((z / grid.depthM + 0.5) * (grid.rows - 1)) / TILE_CELLS);
      for (let dr = -1; dr <= 1; dr++)
        for (let dc = -1; dc <= 1; dc++) {
          if (tc + dc < 0 || tr + dr < 0 || tc + dc >= tileCols || tr + dr >= tileRows) continue;
          const i = (tr + dr) * tileCols + tc + dc;
          skied[i] = Math.max(skied[i], dc || dr ? 1 : 2);
        }
    }
  const heightAt = (cellC: number, cellR: number) => {
    const fc = Math.min(cols - 1, Math.max(0, cellC * NORMAL_SUB));
    const fr = Math.min(rows - 1, Math.max(0, cellR * NORMAL_SUB));
    const c = Math.min(cols - 2, Math.floor(fc));
    const r = Math.min(rows - 2, Math.floor(fr));
    const i = r * cols + c;
    const u = fc - c;
    const v = fr - r;
    return (fine[i] * (1 - u) + fine[i + 1] * u) * (1 - v) + (fine[i + cols] * (1 - u) + fine[i + cols + 1] * u) * v;
  };
  const cellX = grid.widthM / (grid.cols - 1);
  const cellZ = grid.depthM / (grid.rows - 1);
  const offset = (cellC: number, cellR: number) => heightAt(cellC, cellR) - terrain.elevationAt(cellC * cellX - grid.widthM / 2, cellR * cellZ - grid.depthM / 2);
  const ranked: { c: number; r: number; score: number }[] = [];
  for (let r = 0; r < tileRows; r++)
    for (let c = 0; c < tileCols; c++) {
      let sum = 0;
      let sq = 0;
      let n = 0;
      let whole = true;
      for (let y = 0; y <= TILE_CELLS * 4; y++)
        for (let x = 0; x <= TILE_CELLS * 4; x++) {
          const cc = c * TILE_CELLS + x / 4;
          const cr = r * TILE_CELLS + y / 4;
          whole &&= !!surveyed[Math.round(cr * NORMAL_SUB) * cols + Math.round(cc * NORMAL_SUB)];
          const o = offset(cc, cr);
          sum += o;
          sq += o * o;
          n++;
        }
      const error = Math.sqrt(Math.max(0, sq / n - (sum / n) ** 2)); // a steady difference is just two surveys disagreeing
      const rocks = rock[r * tileCols + c];
      if (whole && (error >= MIN_ERROR_M || rocks >= MIN_ROCK)) ranked.push({ c, r, score: (error + rocks / 20) * [1, 2, rocks >= MIN_ROCK ? 10 : 3][skied[r * tileCols + c]] });
    }
  ranked.sort((a, b) => b.score - a.score);
  const tiles = ranked.slice(0, MAX_TILES).sort((a, b) => a.r - b.r || a.c - b.c).map((t): [number, number] => [t.c, t.r]);

  // --- their heights, easing back to the grid at the outer edges
  const has = new Set(tiles.map(([c, r]) => `${c},${r}`));
  const ease = (samples: number) => {
    const t = Math.min(1, samples / FADE);
    return t * t * (3 - 2 * t);
  };
  const offsets = new Float32Array(tiles.length * TILE_N * TILE_N);
  tiles.forEach(([c, r], i) => {
    const bare: [number, number][] = [];
    for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) if ((dc || dr) && !has.has(`${c + dc},${r + dr}`)) bare.push([dc, dr]);
    for (let y = 0; y < TILE_N; y++)
      for (let x = 0; x < TILE_N; x++) {
        let keep = 1;
        for (const [dc, dr] of bare) {
          const gapX = dc < 0 ? x : dc > 0 ? TILE_N - x : 0;
          const gapY = dr < 0 ? y : dr > 0 ? TILE_N - y : 0;
          keep = Math.min(keep, ease(Math.hypot(gapX, gapY)));
        }
        offsets[(i * TILE_N + y) * TILE_N + x] = keep && offset(c * TILE_CELLS + x / SUB, r * TILE_CELLS + y / SUB) * keep;
      }
  });
  const detailFile = join(DIR, "detail", `${slug}.bin`);
  writeFileSync(detailFile, gzipSync(encodeDetail(tiles, offsets), { level: 9 }));

  // --- and their normals, side by side in one image, each with a border so neighbours don't bleed in
  const atlas = normalAtlas(tiles.length);
  const px = new Uint8ClampedArray(atlas.width * atlas.height * 4).fill(128);
  tiles.forEach(([c, r], i) => {
    const part = computeRelief(fine, cols, rows, stepX, stepZ, { c: c * NORMAL_N - NORMAL_GUTTER, r: r * NORMAL_N - NORMAL_GUTTER, cols: atlas.cell, rows: atlas.cell });
    const at = Math.floor(i / atlas.across) * atlas.cell * atlas.width + (i % atlas.across) * atlas.cell;
    for (let y = 0; y < atlas.cell; y++) px.set(part.subarray(y * atlas.cell * 4, (y + 1) * atlas.cell * 4), (at + y * atlas.width) * 4);
  });
  const normalsFile = join(DIR, "detail", `${slug}.jpg`);
  await imageOf(px, atlas.width, atlas.height).toFile(normalsFile);

  // the survey's credit goes on the mountain's page with the others
  const file = join(DIR, `${slug}.json`);
  const credit = data.attribution.replace(/ Ground detail:.*$/, "") + (lidar ? ` Ground detail: ${lidar.source}.` : "");
  if (credit !== data.attribution) writeFileSync(file, JSON.stringify({ ...data, attribution: credit }));

  console.log(
    `${slug}: ${lidar ? `${lidar.source}, ${Math.round(lidar.coverage * 100)}% covered` : "terrain tiles"}; relief ${rCols}×${rRows} ${kb(reliefFile)}; ` +
      `${tiles.length} of ${ranked.length} detail tiles (${tileCols * tileRows} in all), heights ${kb(detailFile)}, normals ${kb(normalsFile)}`,
  );
}

async function main() {
  const args = process.argv.slice(2);
  const slugs = args[0] === "--all" ? readdirSync(DIR).filter((f) => f.endsWith(".json") && f !== "index.json").map((f) => f.slice(0, -5)) : args;
  if (!slugs.length) throw new Error("usage: build-relief.ts <slug>... | --all");
  for (const d of ["relief", "detail"]) mkdirSync(join(DIR, d), { recursive: true });
  for (const slug of slugs) await build(slug);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
