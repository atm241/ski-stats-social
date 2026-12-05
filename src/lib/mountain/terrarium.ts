import { inflateSync } from "node:zlib";
import type { MountainData } from "./types";

/**
 * On-Demand Global 3D Mountain Builder:
 * Fetches real 30m global elevation tiles from AWS Mapzen Terrarium (free public S3, zero API key)
 * + optional OpenStreetMap piste/lift/peak vectors via Overpass to build a valid MountainData JSON
 * for ANY of the ~4,900 global ski resorts or ANY backcountry peak on Earth!
 */

const TILE_SIZE = 256;
const GRID_N = 56; // 56x56 (~6,000 tris) -> fast fetch, crisp low-poly Niehues look on mobile & desktop
const CACHE = new Map<string, { data: MountainData; at: number }>();
const CACHE_TTL_MS = 6 * 3600_000;

export function lonLatToTile(lon: number, lat: number, zoom: number) {
  const n = 2 ** zoom;
  const x = ((lon + 180) / 360) * n;
  const latRad = (lat * Math.PI) / 180;
  const y = ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n;
  return { x, y, tx: Math.floor(x), ty: Math.floor(y) };
}

/** Minimal zero-dependency 8-bit RGB/RGBA PNG decoder (supports all 5 PNG scanline filters). */
export function decodePngRgb(buf: Uint8Array): { width: number; height: number; rgb: Uint8Array } {
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  // PNG signature check
  if (buf.length < 33 || buf[0] !== 137 || buf[1] !== 80 || buf[2] !== 78 || buf[3] !== 71) {
    throw new Error("Not a valid PNG");
  }
  let off = 8;
  let width = 0;
  let height = 0;
  let colorType = 2;
  const idatParts: Uint8Array[] = [];

  while (off + 8 <= buf.length) {
    const len = view.getUint32(off, false);
    const type = String.fromCharCode(buf[off + 4], buf[off + 5], buf[off + 6], buf[off + 7]);
    const dataStart = off + 8;
    if (type === "IHDR") {
      width = view.getUint32(dataStart, false);
      height = view.getUint32(dataStart + 4, false);
      colorType = buf[dataStart + 9];
    } else if (type === "IDAT") {
      idatParts.push(buf.subarray(dataStart, dataStart + len));
    } else if (type === "IEND") {
      break;
    }
    off = dataStart + len + 4;
  }

  const bpp = colorType === 6 ? 4 : colorType === 2 ? 3 : 0;
  if (!width || !height || !bpp) throw new Error(`Unsupported PNG format (colorType=${colorType})`);

  const totalLen = idatParts.reduce((s, p) => s + p.length, 0);
  const packed = new Uint8Array(totalLen);
  let pos = 0;
  for (const p of idatParts) {
    packed.set(p, pos);
    pos += p.length;
  }

  const raw = inflateSync(packed);
  const stride = width * bpp;
  const recon = new Uint8Array(height * stride);

  const paeth = (a: number, b: number, c: number) => {
    const p = a + b - c;
    const pa = Math.abs(p - a);
    const pb = Math.abs(p - b);
    const pc = Math.abs(p - c);
    return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
  };

  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    const rowIn = y * (stride + 1) + 1;
    const rowOut = y * stride;
    for (let i = 0; i < stride; i++) {
      const x = raw[rowIn + i];
      const a = i >= bpp ? recon[rowOut + i - bpp] : 0;
      const b = y > 0 ? recon[rowOut - stride + i] : 0;
      const c = y > 0 && i >= bpp ? recon[rowOut - stride + i - bpp] : 0;
      let val = x;
      if (filter === 1) val = (x + a) & 0xff;
      else if (filter === 2) val = (x + b) & 0xff;
      else if (filter === 3) val = (x + ((a + b) >> 1)) & 0xff;
      else if (filter === 4) val = (x + paeth(a, b, c)) & 0xff;
      recon[rowOut + i] = val;
    }
  }

  if (bpp === 3) return { width, height, rgb: recon };
  const rgb = new Uint8Array(width * height * 3);
  for (let i = 0, j = 0; i < width * height; i++, j += 4) {
    rgb[i * 3] = recon[j];
    rgb[i * 3 + 1] = recon[j + 1];
    rgb[i * 3 + 2] = recon[j + 2];
  }
  return { width, height, rgb };
}

/** Decodes AWS Mapzen Terrarium RGB elevation formula: (R * 256 + G + B / 256) - 32768 meters. */
export const terrariumElevationM = (r: number, g: number, b: number) => r * 256 + g + b / 256 - 32768;

async function fetchTerrariumTile(z: number, tx: number, ty: number): Promise<Float32Array | null> {
  const url = `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${tx}/${ty}.png`;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(4500) });
    if (!res.ok) return null;
    const buf = new Uint8Array(await res.arrayBuffer());
    const { width, height, rgb } = decodePngRgb(buf);
    const out = new Float32Array(width * height);
    for (let i = 0; i < width * height; i++) {
      out[i] = terrariumElevationM(rgb[i * 3], rgb[i * 3 + 1], rgb[i * 3 + 2]);
    }
    return out;
  } catch {
    return null;
  }
}

async function fetchOsmSkiFeatures(bbox: [number, number, number, number]) {
  const [west, south, east, north] = bbox;
  const query = `[out:json][timeout:4];(
    way["piste:type"="downhill"](${south.toFixed(4)},${west.toFixed(4)},${north.toFixed(4)},${east.toFixed(4)});
    way["aerialway"~"chair_lift|gondola|cable_car|mixed_lift|drag_lift|t-bar"](${south.toFixed(4)},${west.toFixed(4)},${north.toFixed(4)},${east.toFixed(4)});
    node["natural"="peak"]["name"](${south.toFixed(4)},${west.toFixed(4)},${north.toFixed(4)},${east.toFixed(4)});
  );out body;>;out skel qt;`;

  try {
    const res = await fetch("https://overpass-api.de/api/interpreter", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: `data=${encodeURIComponent(query)}`,
      signal: AbortSignal.timeout(3500),
    });
    if (!res.ok) return { runs: [], lifts: [], peaks: [] };
    const json = (await res.json()) as {
      elements?: {
        type: string;
        id: number;
        lat?: number;
        lon?: number;
        nodes?: number[];
        tags?: Record<string, string>;
      }[];
    };
    const nodes = new Map<number, [number, number]>();
    for (const el of json.elements ?? []) {
      if (el.type === "node" && el.lon !== undefined && el.lat !== undefined) nodes.set(el.id, [el.lon, el.lat]);
    }
    const runs: MountainData["runs"] = [];
    const lifts: MountainData["lifts"] = [];
    const peaks: MountainData["peaks"] = [];

    for (const el of json.elements ?? []) {
      const tags = el.tags;
      if (!tags) continue;
      if (el.type === "node" && tags.natural === "peak" && tags.name && el.lon !== undefined && el.lat !== undefined) {
        const ele = tags.ele ? Number(tags.ele) : null;
        peaks.push({ name: tags.name, ele: ele && Number.isFinite(ele) ? ele : null, coord: [el.lon, el.lat] });
      } else if (el.type === "way" && el.nodes?.length) {
        const coords = el.nodes.map((id) => nodes.get(id)).filter((c): c is [number, number] => !!c);
        if (coords.length < 2) continue;
        if (tags["piste:type"] === "downhill") {
          runs.push({
            id: el.id,
            name: tags.name ?? tags["piste:name"] ?? null,
            difficulty: tags["piste:difficulty"] ?? null,
            coords,
          });
        } else if (tags.aerialway) {
          lifts.push({
            id: el.id,
            name: tags.name ?? null,
            type: tags.aerialway,
            coords,
          });
        }
      }
    }
    return { runs: runs.slice(0, 260), lifts: lifts.slice(0, 80), peaks: peaks.slice(0, 24) };
  } catch {
    return { runs: [], lifts: [], peaks: [] };
  }
}

export async function buildGlobalMountain(opts: { lat: number; lon: number; name: string; radiusKm?: number }): Promise<MountainData> {
  const lat = Math.max(-75, Math.min(75, opts.lat));
  const lon = Math.max(-180, Math.min(180, opts.lon));
  const radiusKm = Math.max(1.5, Math.min(5.5, opts.radiusKm ?? 3.2));
  const cacheKey = `${lat.toFixed(3)},${lon.toFixed(3)},${radiusKm.toFixed(1)}`;
  const hit = CACHE.get(cacheKey);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.data;

  const degLat = radiusKm / 111.32;
  const degLon = radiusKm / (111.32 * Math.max(0.2, Math.cos((lat * Math.PI) / 180)));
  const bbox: [number, number, number, number] = [lon - degLon, lat - degLat, lon + degLon, lat + degLat];
  const widthM = Math.round(radiusKm * 2 * 1000);
  const depthM = Math.round(radiusKm * 2 * 1000);
  const cellM = Math.round(widthM / (GRID_N - 1));

  // Fetch 1–4 Terrarium tiles covering the bbox at zoom 12
  const zoom = 12;
  const tl = lonLatToTile(bbox[0], bbox[3], zoom);
  const br = lonLatToTile(bbox[2], bbox[1], zoom);
  const tileCoords: [number, number][] = [];
  for (let ty = Math.min(tl.ty, br.ty); ty <= Math.max(tl.ty, br.ty); ty++) {
    for (let tx = Math.min(tl.tx, br.tx); tx <= Math.max(tl.tx, br.tx); tx++) {
      tileCoords.push([tx, ty]);
    }
  }

  const [tileResults, osm] = await Promise.all([
    Promise.all(tileCoords.slice(0, 4).map(async ([tx, ty]) => ({ key: `${tx},${ty}`, grid: await fetchTerrariumTile(zoom, tx, ty) }))),
    fetchOsmSkiFeatures(bbox),
  ]);

  const tileMap = new Map<string, Float32Array>();
  for (const t of tileResults) if (t.grid) tileMap.set(t.key, t.grid);

  const heights: number[] = new Array(GRID_N * GRID_N);
  const hasRealDem = tileMap.size > 0;

  for (let r = 0; r < GRID_N; r++) {
    const sampleLat = bbox[3] - (r / (GRID_N - 1)) * (bbox[3] - bbox[1]);
    for (let c = 0; c < GRID_N; c++) {
      const sampleLon = bbox[0] + (c / (GRID_N - 1)) * (bbox[2] - bbox[0]);
      let ele = 2400;
      if (hasRealDem) {
        const pt = lonLatToTile(sampleLon, sampleLat, zoom);
        const grid = tileMap.get(`${pt.tx},${pt.ty}`);
        if (grid) {
          const px = Math.min(TILE_SIZE - 1, Math.max(0, Math.floor((pt.x - pt.tx) * TILE_SIZE)));
          const py = Math.min(TILE_SIZE - 1, Math.max(0, Math.floor((pt.y - pt.ty) * TILE_SIZE)));
          ele = Math.round(grid[py * TILE_SIZE + px]);
        }
      } else {
        // Offline procedural alpine bowl fallback when S3 DEM is unreachable
        const nx = (c / (GRID_N - 1) - 0.5) * 2;
        const nz = (r / (GRID_N - 1) - 0.5) * 2;
        ele = Math.round(2200 + 850 * Math.exp(-(nx * nx * 1.4 + (nz + 0.3) * (nz + 0.3) * 1.6)) + 160 * Math.sin(nx * 4.2) * Math.cos(nz * 3.1));
      }
      heights[r * GRID_N + c] = ele;
    }
  }

  const slug = `global-${opts.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "peak"}`;
  const data: MountainData = {
    slug,
    name: opts.name,
    attribution: hasRealDem
      ? "Global on-demand 3D terrain: AWS Terrarium DEM + OpenStreetMap ski trails."
      : "Offline preview alpine relief (connect to internet for live Terrarium DEM).",
    bbox,
    grid: { cols: GRID_N, rows: GRID_N, widthM, depthM, cellM, heights },
    runs: osm.runs,
    lifts: osm.lifts,
    peaks: osm.peaks.length ? osm.peaks : [{ name: opts.name, ele: Math.max(...heights), coord: [lon, lat] }],
  };

  if (CACHE.size >= 32) {
    const first = CACHE.keys().next().value;
    if (first) CACHE.delete(first);
  }
  CACHE.set(cacheKey, { data, at: Date.now() });
  return data;
}
