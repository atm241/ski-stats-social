/**
 * Draws a winter trail map for every built mountain (public/maps/<slug>.webp): hill-shaded snow
 * and forest with the runs and lifts on top. The feed and the mountain list use them as pictures.
 * Each image covers the mountain's bbox exactly, so `createProjector` places a GPS track on it;
 * public/maps/small/<slug>.webp is the same map cropped to the runs, for lists.
 * src/lib/mountain/maps.json records each image's bbox and size.
 * Usage: npx tsx scripts/build-maps.ts [slug…]   (re-run after building a mountain)
 */
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import sharp from "sharp";
import { createProjector, pathD } from "../src/lib/mountain/map2d";
import type { MountainData } from "../src/lib/mountain/types";

const SRC = join(process.cwd(), "public", "mountains");
const OUT = join(process.cwd(), "public", "maps");
const INDEX = join(process.cwd(), "src", "lib", "mountain", "maps.json");
const LONG_SIDE = 1100;
const SMALL = { width: 560, height: 320 };

const RUN: Record<string, string> = {
  novice: "#1f8a4c",
  easy: "#1f8a4c",
  intermediate: "#2563c9",
  advanced: "#1b1f27",
  expert: "#1b1f27",
  freeride: "#d9661f",
  extreme: "#d9661f",
};

function relief(m: MountainData, w: number, h: number): Buffer {
  const { cols, rows, heights, cellM } = m.grid;
  const at = (c: number, r: number) => heights[Math.max(0, Math.min(rows - 1, r)) * cols + Math.max(0, Math.min(cols - 1, c))];
  const sample = (x: number, y: number) => {
    const c = Math.floor(x);
    const r = Math.floor(y);
    const fx = x - c;
    const fy = y - r;
    return (at(c, r) * (1 - fx) + at(c + 1, r) * fx) * (1 - fy) + (at(c, r + 1) * (1 - fx) + at(c + 1, r + 1) * fx) * fy;
  };
  const f = m.forest;
  const wooded = (u: number, v: number) => {
    if (!f) return 0;
    const cell = f.cells[Math.min(f.rows - 1, Math.floor(v * f.rows)) * f.cols + Math.min(f.cols - 1, Math.floor(u * f.cols))];
    return cell === "1" ? 1 : cell === "2" || cell === "3" ? 0.45 : 0;
  };
  // light from the north-west, the way printed maps are shaded
  const [lx, ly, lz] = [-0.5, -0.5, 0.707];
  const px = Buffer.alloc(w * h * 3);
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++) {
      const u = (i + 0.5) / w;
      const v = (j + 0.5) / h;
      const x = u * (cols - 1);
      const y = v * (rows - 1);
      const dx = ((sample(x + 0.7, y) - sample(x - 0.7, y)) / (1.4 * cellM)) * 1.4;
      const dy = ((sample(x, y + 0.7) - sample(x, y - 0.7)) / (1.4 * cellM)) * 1.4;
      const n = Math.hypot(dx, dy, 1);
      const light = Math.max(0, (-dx * lx - dy * ly + lz) / n);
      const t = Math.min(1, light / 0.95);
      const trees = wooded(u, v) * 0.62;
      const snow = [150 + 101 * t, 172 + 78 * t, 202 + 46 * t];
      const wood = [72 + 78 * t, 98 + 78 * t, 96 + 62 * t];
      for (let k = 0; k < 3; k++) px[(j * w + i) * 3 + k] = Math.round(snow[k] * (1 - trees) + wood[k] * trees);
    }
  return px;
}

async function draw(m: MountainData) {
  const wide = createProjector(m.bbox, 1000);
  const w = Math.round(wide.height > 1000 ? (LONG_SIDE * 1000) / wide.height : LONG_SIDE);
  const proj = createProjector(m.bbox, w);
  const h = Math.round(proj.height);
  const line = (coords: [number, number][], color: string, width: number, extra = "") =>
    `<path d="${pathD(coords, proj)}" fill="none" stroke="${color}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round" ${extra}/>`;
  const runs = m.runs.map((r) => line(r.coords, RUN[r.difficulty ?? ""] ?? "#6b7688", 1.8, 'opacity="0.8"')).join("");
  const lifts = m.lifts.map((l) => line(l.coords, "#c0392b", 1.5, 'stroke-dasharray="5 3"')).join("");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">${runs}${lifts}</svg>`;
  const full = await sharp(relief(m, w, h), { raw: { width: w, height: h, channels: 3 } })
    .composite([{ input: Buffer.from(svg) }])
    .png()
    .toBuffer();
  return {
    width: w,
    height: h,
    image: await sharp(full).webp({ quality: 72 }).toBuffer(),
    small: await sharp(full).extract(cropToRuns(m, proj.project, w, h)).resize(SMALL.width, SMALL.height).webp({ quality: 74 }).toBuffer(),
  };
}

/** The part of the map that holds the runs, in the small picture's shape and inside the image. */
function cropToRuns(m: MountainData, project: (lon: number, lat: number) => [number, number], w: number, h: number) {
  const pts = m.runs.flatMap((r) => r.coords).map(([lon, lat]) => project(lon, lat));
  const span = (vs: number[]) => [Math.max(0, vs.reduce((a, b) => Math.min(a, b), Infinity)), vs.reduce((a, b) => Math.max(a, b), 0)];
  const [x0, x1] = span(pts.map((p) => p[0]));
  const [y0, y1] = span(pts.map((p) => p[1]));
  const ratio = SMALL.width / SMALL.height;
  const width = Math.floor(Math.min(w, h * ratio, Math.max((x1 - x0) * 1.08, (y1 - y0) * 1.08 * ratio)));
  const height = Math.floor(width / ratio);
  const fit = (mid: number, size: number, max: number) => Math.round(Math.max(0, Math.min(max - size, mid - size / 2)));
  return { left: fit((x0 + x1) / 2, width, w), top: fit((y0 + y1) / 2, height, h), width, height };
}

const only = process.argv.slice(2);
await mkdir(join(OUT, "small"), { recursive: true });
const index = JSON.parse(await readFile(INDEX, "utf8").catch(() => "{}")) as Record<string, { bbox: number[]; width: number; height: number }>;
for (const file of (await readdir(SRC)).filter((f) => f.endsWith(".json") && f !== "index.json").sort()) {
  const slug = file.slice(0, -5);
  if (only.length && !only.includes(slug)) continue;
  const m = JSON.parse(await readFile(join(SRC, file), "utf8")) as MountainData;
  const map = await draw(m);
  await writeFile(join(OUT, `${slug}.webp`), map.image);
  await writeFile(join(OUT, "small", `${slug}.webp`), map.small);
  index[slug] = { bbox: m.bbox, width: map.width, height: map.height };
  console.log(`${slug}: ${Math.round(map.image.length / 1024)} KB + ${Math.round(map.small.length / 1024)} KB`);
}
const lines = Object.keys(index).sort().map((k) => `  ${JSON.stringify(k)}: ${JSON.stringify(index[k])}`);
await writeFile(INDEX, `{\n${lines.join(",\n")}\n}\n`);
