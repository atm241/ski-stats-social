/**
 * Bare-earth heights from public 1 m lidar, for the shapes the 40 m grid is too coarse to hold.
 *   US      USGS 3D Elevation Program project tiles (public domain), s3://prd-tnm
 *   Canada  NRCan HRDEM mosaic (Open Government Licence - Canada), s3://canelevation-dem
 * Both are cloud-optimized GeoTIFFs with smaller copies built in, so only the ~2 m copy of the area is read.
 */
import { fromUrl, type GeoTIFFImage } from "geotiff";

export interface Lidar {
  /** Elevation (m) at a place, or NaN where no survey covers it. */
  at(lon: number, lat: number): number;
  source: "USGS 3DEP lidar" | "NRCan HRDEM lidar (Open Government Licence - Canada)";
}

const USGS = "https://prd-tnm.s3.amazonaws.com/";
const USGS_DIR = "StagedProducts/Elevation/1m/Projects/";
const HRDEM = "https://canelevation-dem.s3.ca-central-1.amazonaws.com/hrdem-mosaic-1m/";
const PX_M = 2;

type Project = (lon: number, lat: number) => [number, number];
const rad = Math.PI / 180;
const A = 6378137;
const F = 1 / 298.257222101;
const E2 = F * (2 - F);

/** Lon/lat → UTM metres (NAD83, northern hemisphere). */
export const utm = (zone: number): Project => (lon, lat) => {
  const ep = E2 / (1 - E2);
  const s = Math.sin(lat * rad);
  const c = Math.cos(lat * rad);
  const n = A / Math.sqrt(1 - E2 * s * s);
  const t = (s / c) ** 2;
  const cc = ep * c * c;
  const a = c * (lon - (zone * 6 - 183)) * rad;
  const m =
    A *
    ((1 - E2 / 4 - (3 * E2 ** 2) / 64 - (5 * E2 ** 3) / 256) * lat * rad -
      ((3 * E2) / 8 + (3 * E2 ** 2) / 32 + (45 * E2 ** 3) / 1024) * Math.sin(2 * lat * rad) +
      ((15 * E2 ** 2) / 256 + (45 * E2 ** 3) / 1024) * Math.sin(4 * lat * rad) -
      ((35 * E2 ** 3) / 3072) * Math.sin(6 * lat * rad));
  return [
    500000 + 0.9996 * n * (a + ((1 - t + cc) * a ** 3) / 6 + ((5 - 18 * t + t * t + 72 * cc - 58 * ep) * a ** 5) / 120),
    0.9996 * (m + n * (s / c) * ((a * a) / 2 + ((5 - t + 9 * cc + 4 * cc * cc) * a ** 4) / 24 + ((61 - 58 * t + t * t + 600 * cc - 330 * ep) * a ** 6) / 720)),
  ];
};

/** Lon/lat → Canada Atlas Lambert metres (EPSG:3979). */
export const canadaLambert: Project = (() => {
  const e = Math.sqrt(E2);
  const m = (p: number) => Math.cos(p) / Math.sqrt(1 - E2 * Math.sin(p) ** 2);
  const t = (p: number) => Math.tan(Math.PI / 4 - p / 2) / ((1 - e * Math.sin(p)) / (1 + e * Math.sin(p))) ** (e / 2);
  const [p1, p2] = [49 * rad, 77 * rad];
  const n = Math.log(m(p1) / m(p2)) / Math.log(t(p1) / t(p2));
  const f = m(p1) / (n * t(p1) ** n);
  const rho = (p: number) => A * f * t(p) ** n;
  const rho0 = rho(p1);
  return (lon, lat) => {
    const r = rho(lat * rad);
    const th = n * (lon + 95) * rad;
    return [r * Math.sin(th), rho0 - r * Math.cos(th)];
  };
})();

async function retry<T>(work: () => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await work();
    } catch (e) {
      if (attempt >= 3) throw e;
      await new Promise((r) => setTimeout(r, 1000 * 2 ** attempt));
    }
  }
}

/** Every key (or folder) under a prefix of a public S3 bucket. */
async function list(bucket: string, prefix: string, folders = false): Promise<string[]> {
  const out: string[] = [];
  for (let token = ""; ; ) {
    const url = `${bucket}?list-type=2&prefix=${encodeURIComponent(prefix)}${folders ? "&delimiter=/" : ""}${token ? `&continuation-token=${encodeURIComponent(token)}` : ""}`;
    const xml = await retry(async () => {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`${url}: ${res.status}`);
      return res.text();
    });
    for (const m of xml.matchAll(folders ? /<CommonPrefixes><Prefix>([^<]+)/g : /<Key>([^<]+)/g)) out.push(m[1]);
    token = xml.match(/<NextContinuationToken>([^<]+)/)?.[1] ?? "";
    if (!token) return out;
  }
}

interface Patch {
  project: Project;
  x0: number;
  y1: number;
  px: number;
  cols: number;
  rows: number;
  z: ArrayLike<number>;
}

/** Reads the part of one GeoTIFF that covers the box, from its ~2 m copy; null when they don't meet. */
async function readPatch(url: string, bbox: readonly number[], project: Project, zone?: number): Promise<Patch | null> {
  const tiff = await retry(() => fromUrl(url));
  const full = await retry(() => tiff.getImage(0));
  const code = full.getGeoKeys()?.ProjectedCSTypeGeoKey;
  if (zone && typeof code === "number" && code % 100 !== zone) return null;
  const [bx0, , bx1, by1] = full.getBoundingBox();
  let img: GeoTIFFImage = full;
  const n = await tiff.getImageCount();
  for (let i = 1; i < n; i++) {
    const o = await tiff.getImage(i);
    if ((bx1 - bx0) / o.getWidth() <= PX_M * 1.05 && o.getWidth() < img.getWidth()) img = o;
  }
  const px = (bx1 - bx0) / img.getWidth();
  const [w, s, e, nn] = bbox;
  const xs: number[] = [];
  const ys: number[] = [];
  for (let k = 0; k <= 8; k++)
    for (const [lon, lat] of [[w + ((e - w) * k) / 8, s], [w + ((e - w) * k) / 8, nn], [w, s + ((nn - s) * k) / 8], [e, s + ((nn - s) * k) / 8]]) {
      const [x, y] = project(lon, lat);
      xs.push(x);
      ys.push(y);
    }
  const c0 = Math.max(0, Math.floor((Math.min(...xs) - bx0) / px) - 4);
  const c1 = Math.min(img.getWidth(), Math.ceil((Math.max(...xs) - bx0) / px) + 4);
  const r0 = Math.max(0, Math.floor((by1 - Math.max(...ys)) / px) - 4);
  const r1 = Math.min(img.getHeight(), Math.ceil((by1 - Math.min(...ys)) / px) + 4);
  if (c1 - c0 < 2 || r1 - r0 < 2) return null;
  // a strip at a time: asking for hundreds of blocks at once gets connections dropped
  const z = new Float32Array((c1 - c0) * (r1 - r0));
  for (let r = r0; r < r1; r += 512) {
    const [strip] = (await retry(() => img.readRasters({ window: [c0, r, c1, Math.min(r1, r + 512)], samples: [0] }))) as unknown as Float32Array[];
    z.set(strip, (r - r0) * (c1 - c0));
  }
  return { project, x0: bx0 + c0 * px, y1: by1 - r0 * px, px, cols: c1 - c0, rows: r1 - r0, z };
}

const real = (v: number) => v > -400 && v < 9000;

function sample(p: Patch, lon: number, lat: number): number {
  const [x, y] = p.project(lon, lat);
  const fx = (x - p.x0) / p.px - 0.5;
  const fy = (p.y1 - y) / p.px - 0.5;
  const c = Math.floor(fx);
  const r = Math.floor(fy);
  if (c < 0 || r < 0 || c + 1 >= p.cols || r + 1 >= p.rows) return NaN;
  const i = r * p.cols + c;
  const [a, b, d, e] = [p.z[i], p.z[i + 1], p.z[i + p.cols], p.z[i + p.cols + 1]];
  if (!real(a) || !real(b) || !real(d) || !real(e)) return NaN;
  const u = fx - c;
  const v = fy - r;
  return (a * (1 - u) + b * u) * (1 - v) + (d * (1 - u) + e * u) * v;
}

/** Share of the box that the patches cover between them. */
function covered(patches: Patch[], [w, s, e, n]: readonly number[]) {
  let hit = 0;
  for (let i = 0; i < 400; i++) {
    const lon = w + ((e - w) * ((i % 20) + 0.5)) / 20;
    const lat = s + ((n - s) * (Math.floor(i / 20) + 0.5)) / 20;
    if (patches.some((p) => !Number.isNaN(sample(p, lon, lat)))) hit++;
  }
  return hit / 400;
}

const yearOf = (name: string) => Math.max(0, ...[...name.matchAll(/(?:^|\D)(20[0-2]\d)(?=\D|$)/g)].map((m) => +m[1]));

async function usgs(bbox: readonly number[], states: string[]): Promise<Patch[]> {
  const [w, s, e, n] = bbox;
  const patches: Patch[] = [];
  const projects = (await list(USGS, USGS_DIR, true)).filter((p) => states.includes(p.slice(USGS_DIR.length).split("_")[0])).sort((a, b) => yearOf(b) - yearOf(a));
  const zones = [...new Set([w, e].map((lon) => Math.floor((lon + 180) / 6) + 1))];
  const wanted = zones.map((zone) => {
    const project = utm(zone);
    const pts = [project(w, s), project(w, n), project(e, s), project(e, n)];
    const names = new Set<string>();
    // a tile is named after its north-west corner, in 10 km steps
    for (let x = Math.floor(Math.min(...pts.map((p) => p[0])) / 1e4); x <= Math.floor(Math.max(...pts.map((p) => p[0])) / 1e4); x++)
      for (let y = Math.ceil(Math.min(...pts.map((p) => p[1])) / 1e4); y <= Math.ceil(Math.max(...pts.map((p) => p[1])) / 1e4); y++) names.add(`x${x}y${y}`);
    return { zone, project, names };
  });
  const lists = await Promise.all(projects.map((p) => list(USGS, `${p}TIFF/`)));
  for (const keys of lists)
    for (const key of keys) {
      if (!key.endsWith(".tif")) continue;
      const name = key.match(/_(x\d+y\d+)_/)?.[1];
      const inName = key.match(/USGS_1M_(\d+)_/i)?.[1];
      for (const t of wanted) {
        if (!name || !t.names.has(name) || (inName && +inName !== t.zone)) continue;
        const patch = await readPatch(USGS + key, bbox, t.project, t.zone);
        if (!patch || covered([patch], bbox) === 0) continue;
        patches.push(patch);
        if (covered(patches, bbox) > 0.995) return patches;
      }
    }
  return patches;
}

async function hrdem(bbox: readonly number[]): Promise<Patch[]> {
  const [w, s, e, n] = bbox;
  const names = new Set([[w, s], [w, n], [e, s], [e, n]].map(([lon, lat]) => canadaLambert(lon, lat)).map(([x, y]) => `${Math.floor(x / 5e5) + 6}_${Math.floor(y / 5e5) + 3}`));
  const patches: Patch[] = [];
  for (const name of names) {
    const patch = await readPatch(`${HRDEM}${name}-mosaic-1m-dtm.tif`, bbox, canadaLambert);
    if (patch) patches.push(patch);
  }
  return patches;
}

/** Opens the best public lidar for a box (west, south, east, north). `where` lists US state codes. */
export async function openLidar(bbox: readonly number[], where: string[] | "canada"): Promise<(Lidar & { coverage: number }) | null> {
  const canada = where === "canada";
  const patches = canada ? await hrdem(bbox) : await usgs(bbox, where);
  const coverage = covered(patches, bbox);
  if (coverage === 0) return null;
  return {
    coverage,
    source: canada ? "NRCan HRDEM lidar (Open Government Licence - Canada)" : "USGS 3DEP lidar",
    at(lon, lat) {
      for (const p of patches) {
        const h = sample(p, lon, lat);
        if (!Number.isNaN(h)) return h;
      }
      return NaN;
    },
  };
}
