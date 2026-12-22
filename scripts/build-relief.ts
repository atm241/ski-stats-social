/**
 * Bakes one relief image per built mountain (public/mountains/relief/<slug>.jpg) for the 3D viewer:
 * red/green = the ground's true surface normal (x east, z south), blue = how much open sky each spot sees.
 * The 3D mesh only has a point every 40 m; this carries the gullies, ridges and rolls in between.
 *
 *   npx tsx scripts/build-relief.ts deer-valley
 *   npx tsx scripts/build-relief.ts --all
 *
 * Elevation: AWS Open Data "Terrain Tiles" (Terrarium PNG encoding), same source as build-mountain.ts.
 */
import { mkdirSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { PNG } from "pngjs";
import sharp from "sharp";
import { computeRelief } from "../src/lib/mountain/relief";
import { lonLatToTile, terrariumElevationM } from "../src/lib/mountain/terrarium";
import type { MountainData } from "../src/lib/mountain/types";

const ZOOM = 14; // ~7 m/px in the Rockies: about as fine as the source surveys go
const CELL_M = 9;
const MAX_PX = 1536;
const DIR = join("public", "mountains");
const OUT = join(DIR, "relief");

async function fetchTile(x: number, y: number): Promise<PNG> {
  for (let attempt = 0; ; attempt++) {
    try {
      const res = await fetch(`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${ZOOM}/${x}/${y}.png`);
      if (!res.ok) throw new Error(`terrain tile ${ZOOM}/${x}/${y}: ${res.status}`);
      return PNG.sync.read(Buffer.from(await res.arrayBuffer()));
    } catch (e) {
      if (attempt >= 3) throw e;
      await new Promise((r) => setTimeout(r, 500 * 2 ** attempt));
    }
  }
}

async function build(slug: string) {
  const { bbox, grid } = JSON.parse(readFileSync(join(DIR, `${slug}.json`), "utf8")) as MountainData;
  const [west, south, east, north] = bbox;
  const cell = Math.max(CELL_M, Math.max(grid.widthM, grid.depthM) / MAX_PX);
  const cols = Math.round(grid.widthM / cell);
  const rows = Math.round(grid.depthM / cell);

  const tl = lonLatToTile(west, north, ZOOM);
  const br = lonLatToTile(east, south, ZOOM);
  const wanted: [number, number][] = [];
  for (let x = tl.tx - 1; x <= br.tx + 1; x++) for (let y = tl.ty - 1; y <= br.ty + 1; y++) wanted.push([x, y]);
  const tiles = new Map<string, PNG>();
  while (wanted.length) {
    const batch = wanted.splice(0, 16);
    for (const [key, png] of await Promise.all(batch.map(async ([x, y]) => [`${x}/${y}`, await fetchTile(x, y)] as const))) tiles.set(key, png);
  }

  /** Elevation at a whole-world pixel position. */
  const px = (gx: number, gy: number) => {
    const { data } = tiles.get(`${gx >> 8}/${gy >> 8}`)!;
    const i = ((gy & 255) * 256 + (gx & 255)) * 4;
    return terrariumElevationM(data[i], data[i + 1], data[i + 2]);
  };
  const heights = new Float32Array(cols * rows);
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) {
      const t = lonLatToTile(west + ((c + 0.5) / cols) * (east - west), north - ((r + 0.5) / rows) * (north - south), ZOOM);
      const fx = t.x * 256 - 0.5;
      const fy = t.y * 256 - 0.5;
      const x0 = Math.floor(fx);
      const y0 = Math.floor(fy);
      const u = fx - x0;
      const v = fy - y0;
      heights[r * cols + c] = (px(x0, y0) * (1 - u) + px(x0 + 1, y0) * u) * (1 - v) + (px(x0, y0 + 1) * (1 - u) + px(x0 + 1, y0 + 1) * u) * v;
    }

  const rgba = computeRelief(heights, cols, rows, grid.widthM / cols, grid.depthM / rows);
  const file = join(OUT, `${slug}.jpg`);
  // 4:4:4 keeps the normal's two channels from smearing into each other
  await sharp(rgba, { raw: { width: cols, height: rows, channels: 4 } }).removeAlpha().jpeg({ quality: 82, chromaSubsampling: "4:4:4", mozjpeg: true }).toFile(file);
  console.log(`${slug}: ${cols}×${rows} at ${cell.toFixed(1)} m, ${Math.round(statSync(file).size / 1024)} KB`);
}

async function main() {
  const args = process.argv.slice(2);
  const slugs = args[0] === "--all" ? readdirSync(DIR).filter((f) => f.endsWith(".json") && f !== "index.json").map((f) => f.slice(0, -5)) : args;
  if (!slugs.length) throw new Error("usage: build-relief.ts <slug>... | --all");
  mkdirSync(OUT, { recursive: true });
  for (const slug of slugs) await build(slug);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
