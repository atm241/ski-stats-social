/** Heights from AWS Open Data "Terrain Tiles" (Terrarium PNG encoding), the same source as build-mountain.ts. */
import { PNG } from "pngjs";
import { lonLatToTile, terrariumElevationM } from "../../src/lib/mountain/terrarium";

const ZOOM = 14; // ~7 m/px in the Rockies: about as fine as the source surveys go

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

/** Loads the tiles around a box (west, south, east, north) and returns a height sampler for it. */
export async function openTerrarium([west, south, east, north]: readonly number[]): Promise<(lon: number, lat: number) => number> {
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
  return (lon, lat) => {
    const t = lonLatToTile(lon, lat, ZOOM);
    const fx = t.x * 256 - 0.5;
    const fy = t.y * 256 - 0.5;
    const x0 = Math.floor(fx);
    const y0 = Math.floor(fy);
    const u = fx - x0;
    const v = fy - y0;
    return (px(x0, y0) * (1 - u) + px(x0 + 1, y0) * u) * (1 - v) + (px(x0, y0 + 1) * (1 - u) + px(x0 + 1, y0 + 1) * u) * v;
  };
}
