/**
 * Pure, watertight manifold binary .STL mountain plaque generator (Node + browser safe).
 * Emits a closed solid suitable for Bambu Studio, PrusaSlicer, Cura, or commercial 3D print services.
 */
import type { MountainData } from "@/lib/mountain/types";

export interface StlPlaqueOptions {
  /** Largest horizontal edge length in mm (default 160 mm desk plaque). */
  sizeMm?: number;
  /** Solid plinth height beneath the lowest elevation point in mm. */
  baseMm?: number;
  /** Peak-to-valley relief height above the plinth in mm. */
  reliefMm?: number;
  /** Maximum grid resolution along the longest axis (keeps file size slicer-friendly). */
  maxCells?: number;
  /** Emboss a raised tactile ridge along the skier's GPS route. */
  embossTrack?: boolean;
  /** Height of the embossed track ridge in mm. */
  ridgeMm?: number;
}

export interface StlPlaqueResult {
  buffer: ArrayBuffer;
  triangles: number;
  widthMm: number;
  depthMm: number;
  heightMm: number;
}

type Vec3 = [number, number, number];

function crossNormal(a: Vec3, b: Vec3, c: Vec3): Vec3 {
  const ux = b[0] - a[0];
  const uy = b[1] - a[1];
  const uz = b[2] - a[2];
  const vx = c[0] - a[0];
  const vy = c[1] - a[1];
  const vz = c[2] - a[2];
  const nx = uy * vz - uz * vy;
  const ny = uz * vx - ux * vz;
  const nz = ux * vy - uy * vx;
  const len = Math.hypot(nx, ny, nz);
  if (len < 1e-12) return [0, 0, 1];
  return [nx / len, ny / len, nz / len];
}

function bilinearSample(heights: number[], cols: number, rows: number, colF: number, rowF: number): number {
  const c = Math.max(0, Math.min(cols - 1, colF));
  const r = Math.max(0, Math.min(rows - 1, rowF));
  const c0 = Math.min(cols - 2, Math.floor(c));
  const r0 = Math.min(rows - 2, Math.floor(r));
  const tc = c - c0;
  const tr = r - r0;
  const top = heights[r0 * cols + c0] * (1 - tc) + heights[r0 * cols + c0 + 1] * tc;
  const bot = heights[(r0 + 1) * cols + c0] * (1 - tc) + heights[(r0 + 1) * cols + c0 + 1] * tc;
  return top * (1 - tr) + bot * tr;
}

export function buildMountainPlaqueStl(
  mountain: MountainData,
  trackPoints: [number, number][] = [],
  opts: StlPlaqueOptions = {},
): StlPlaqueResult {
  const { cols, rows, widthM, depthM, heights } = mountain.grid;
  if (cols < 2 || rows < 2) throw new Error("Mountain grid is too small for STL export.");

  const sizeMm = Math.max(40, Math.min(350, opts.sizeMm ?? 160));
  const baseMm = Math.max(2, Math.min(30, opts.baseMm ?? 6));
  const reliefMm = Math.max(5, Math.min(80, opts.reliefMm ?? 26));
  const maxCells = Math.max(8, Math.min(180, Math.round(opts.maxCells ?? 110)));
  const embossTrack = opts.embossTrack ?? true;
  const ridgeMm = Math.max(0, Math.min(4, opts.ridgeMm ?? 1.2));

  const aspect = Math.max(0.25, Math.min(4, widthM / Math.max(1, depthM)));
  const widthMm = aspect >= 1 ? sizeMm : sizeMm * aspect;
  const depthMm = aspect >= 1 ? sizeMm / aspect : sizeMm;
  const nx = Math.max(2, Math.round(aspect >= 1 ? maxCells : maxCells * aspect));
  const ny = Math.max(2, Math.round(aspect >= 1 ? maxCells / aspect : maxCells));

  const zGrid = new Float32Array(nx * ny);
  let minEle = Infinity;
  let maxEle = -Infinity;
  for (let gy = 0; gy < ny; gy++) {
    // gy = 0 is south (Y=0), gy = ny-1 is north (Y=depthMm), matching standard Z-up right-handed STL
    const srcRow = (rows - 1) * (1 - gy / (ny - 1));
    for (let gx = 0; gx < nx; gx++) {
      const srcCol = (cols - 1) * (gx / (nx - 1));
      const ele = bilinearSample(heights, cols, rows, srcCol, srcRow);
      zGrid[gy * nx + gx] = ele;
      if (ele < minEle) minEle = ele;
      if (ele > maxEle) maxEle = ele;
    }
  }
  const spanEle = Math.max(1, maxEle - minEle);
  for (let i = 0; i < zGrid.length; i++) {
    zGrid[i] = baseMm + ((zGrid[i] - minEle) / spanEle) * reliefMm;
  }

  // Optional raised ski track ridge (smooth bump within 1.2 grid cells of each GPS segment)
  let maxZ = baseMm + reliefMm;
  if (embossTrack && ridgeMm > 0 && trackPoints.length >= 2) {
    const [west, south, east, north] = mountain.bbox;
    const spanLon = Math.max(1e-9, east - west);
    const spanLat = Math.max(1e-9, north - south);
    const boost = new Float32Array(nx * ny);

    const stamp = (lon: number, lat: number) => {
      const fx = ((lon - west) / spanLon) * (nx - 1);
      const fy = ((lat - south) / spanLat) * (ny - 1);
      const cx0 = Math.max(0, Math.floor(fx - 1.2));
      const cx1 = Math.min(nx - 1, Math.ceil(fx + 1.2));
      const cy0 = Math.max(0, Math.floor(fy - 1.2));
      const cy1 = Math.min(ny - 1, Math.ceil(fy + 1.2));
      for (let gy = cy0; gy <= cy1; gy++) {
        for (let gx = cx0; gx <= cx1; gx++) {
          const d = Math.hypot(gx - fx, gy - fy);
          if (d >= 1.2) continue;
          const b = ridgeMm * (1 - d / 1.2);
          const idx = gy * nx + gx;
          if (b > boost[idx]) boost[idx] = b;
        }
      }
    };

    for (let i = 0; i < trackPoints.length - 1; i++) {
      const [lon0, lat0] = trackPoints[i];
      const [lon1, lat1] = trackPoints[i + 1];
      const dx = ((lon1 - lon0) / spanLon) * (nx - 1);
      const dy = ((lat1 - lat0) / spanLat) * (ny - 1);
      const steps = Math.max(1, Math.ceil(Math.hypot(dx, dy) * 2));
      for (let s = 0; s <= steps; s++) {
        const t = s / steps;
        stamp(lon0 + (lon1 - lon0) * t, lat0 + (lat1 - lat0) * t);
      }
    }
    for (let i = 0; i < zGrid.length; i++) {
      if (boost[i] > 0) {
        zGrid[i] += boost[i];
        if (zGrid[i] > maxZ) maxZ = zGrid[i];
      }
    }
  }

  const dxMm = widthMm / (nx - 1);
  const dyMm = depthMm / (ny - 1);
  const topV = (gx: number, gy: number): Vec3 => [gx * dxMm, gy * dyMm, zGrid[gy * nx + gx]];
  const botV = (gx: number, gy: number): Vec3 => [gx * dxMm, gy * dyMm, 0];

  const topTris = 2 * (nx - 1) * (ny - 1);
  const perimEdges = 2 * ((nx - 1) + (ny - 1));
  const wallTris = 2 * perimEdges;
  const bottomTris = perimEdges;
  const totalTris = topTris + wallTris + bottomTris;

  const buffer = new ArrayBuffer(84 + totalTris * 50);
  const bytes = new Uint8Array(buffer);
  const header = "Gapr 3D Mountain Plaque (watertight mm)";
  for (let i = 0; i < header.length && i < 80; i++) bytes[i] = header.charCodeAt(i);
  const view = new DataView(buffer);
  view.setUint32(80, totalTris, true);

  let offset = 84;
  const writeTri = (a: Vec3, b: Vec3, c: Vec3, forcedNormal?: Vec3) => {
    const n = forcedNormal ?? crossNormal(a, b, c);
    view.setFloat32(offset, n[0], true);
    view.setFloat32(offset + 4, n[1], true);
    view.setFloat32(offset + 8, n[2], true);
    view.setFloat32(offset + 12, a[0], true);
    view.setFloat32(offset + 16, a[1], true);
    view.setFloat32(offset + 20, a[2], true);
    view.setFloat32(offset + 24, b[0], true);
    view.setFloat32(offset + 28, b[1], true);
    view.setFloat32(offset + 32, b[2], true);
    view.setFloat32(offset + 36, c[0], true);
    view.setFloat32(offset + 40, c[1], true);
    view.setFloat32(offset + 44, c[2], true);
    view.setUint16(offset + 48, 0, true);
    offset += 50;
  };

  // 1. Top surface (CCW looking down from +Z so outward normals point +Z)
  for (let gy = 0; gy < ny - 1; gy++) {
    for (let gx = 0; gx < nx - 1; gx++) {
      const a = topV(gx, gy);
      const b = topV(gx + 1, gy);
      const c = topV(gx + 1, gy + 1);
      const d = topV(gx, gy + 1);
      writeTri(a, b, c);
      writeTri(a, c, d);
    }
  }

  // 2. Closed CCW perimeter loop (viewed from +Z): south (W->E), east (S->N), north (E->W), west (N->S)
  // Walking each edge P -> Q on the top surface leaves the interior on the left, so the
  // opposite wall edge Q -> P on top forms outward-facing side quads paired with BOTH top & bottom fans.
  const perimeter: [number, number][] = [];
  for (let gx = 0; gx < nx - 1; gx++) perimeter.push([gx, 0]);
  for (let gy = 0; gy < ny - 1; gy++) perimeter.push([nx - 1, gy]);
  for (let gx = nx - 1; gx > 0; gx--) perimeter.push([gx, ny - 1]);
  for (let gy = ny - 1; gy > 0; gy--) perimeter.push([0, gy]);

  const centerBottom: Vec3 = [widthMm / 2, depthMm / 2, 0];
  for (let i = 0; i < perimeter.length; i++) {
    const [x0, y0] = perimeter[i];
    const [x1, y1] = perimeter[(i + 1) % perimeter.length];
    const t0 = topV(x0, y0);
    const t1 = topV(x1, y1);
    const b0 = botV(x0, y0);
    const b1 = botV(x1, y1);
    // Wall quad (opposite direction to top edge t0->t1 so half-edges pair strictly)
    writeTri(t1, t0, b0);
    writeTri(t1, b0, b1);
    // Bottom fan triangle (opposite direction to wall bottom edge b0->b1, outward normal -Z)
    writeTri(b1, b0, centerBottom, [0, 0, -1]);
  }

  return {
    buffer,
    triangles: totalTris,
    widthMm: Math.round(widthMm * 10) / 10,
    depthMm: Math.round(depthMm * 10) / 10,
    heightMm: Math.round(maxZ * 10) / 10,
  };
}
