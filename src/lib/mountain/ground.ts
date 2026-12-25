import * as THREE from "three";
import { type GroundDetail, NORMAL_GUTTER, NORMAL_N, normalAtlas, offsetAtSample, SUB, TILE_CELLS, TILE_N } from "./detail";
import type { Terrain } from "./terrain";
import type { MountainData } from "./types";

/*
 * The snow itself. Most of it is one mesh over the 40 m grid. Where there's lidar detail (detail.ts) that
 * mesh has holes, filled by finer tiles: a point every 5 m close to the camera, every 10 or 20 m further
 * off, and the plain grid again once a tile is too far away for its shape to show.
 */

/** A tile's walls hang this far (m) below its edges, hiding hairline gaps beside a coarser neighbour. */
const SKIRT_M = 30;

export interface GroundLevels {
  /** samples skipped between points at each level, finest first */
  strides: number[];
  /** each level is used up to this distance (m); past the last one the plain grid is drawn */
  upToM: number[];
}
export const DESKTOP_LEVELS: GroundLevels = { strides: [1, 2, 4], upToM: [500, 1300, 5000] };
export const MOBILE_LEVELS: GroundLevels = { strides: [2, 4], upToM: [600, 2500] };

/** Which level to draw a tile at, or -1 for the plain grid. */
export const levelAt = (distM: number, levels: GroundLevels) => levels.upToM.findIndex((m) => distM < m);

export function createGround(
  data: MountainData,
  terrain: Terrain,
  detail: GroundDetail | null,
  materials: { ground: THREE.Material; detail: THREE.Material },
  opts: { stride: number; levels: GroundLevels },
) {
  const { cols, rows, widthM, depthM } = terrain;
  const { stride, levels } = opts;
  const cellX = widthM / (cols - 1);
  const cellZ = depthM / (rows - 1);
  const group = new THREE.Group();
  group.name = "ground";

  // --- the plain grid; with a stride the last row and column still land on the edge
  const mCols = Math.ceil((cols - 1) / stride) + 1;
  const mRows = Math.ceil((rows - 1) / stride) + 1;
  const colOf = (c: number) => Math.min(cols - 1, c * stride);
  const rowOf = (r: number) => Math.min(rows - 1, r * stride);
  const gridY = (c: number, r: number) => terrain.yForElevation(data.grid.heights[r * cols + c]);
  const position = new Float32Array(mCols * mRows * 3);
  for (let r = 0, i = 0; r < mRows; r++)
    for (let c = 0; c < mCols; c++) {
      position[i++] = colOf(c) * cellX - widthM / 2;
      position[i++] = gridY(colOf(c), rowOf(r));
      position[i++] = rowOf(r) * cellZ - depthM / 2;
    }
  const perTile = TILE_CELLS / stride;
  const tileAt = (c: number, r: number) => (detail && c >= 0 && r >= 0 && c < detail.tileCols && r < detail.tileRows ? detail.lookup[r * detail.tileCols + c] : -1);
  const quad = (out: number[] | Uint32Array, at: number, a: number, across: number) => {
    out[at] = a;
    out[at + 1] = out[at + 3] = a + across;
    out[at + 2] = out[at + 5] = a + 1;
    out[at + 4] = a + across + 1;
  };
  const rest: number[] = [];
  for (let r = 0; r < mRows - 1; r++)
    for (let c = 0; c < mCols - 1; c++) if (tileAt(Math.floor(c / perTile), Math.floor(r / perTile)) < 0) quad(rest, rest.length, r * mCols + c, mCols);
  const plain = new THREE.BufferGeometry();
  plain.setAttribute("position", new THREE.BufferAttribute(position, 3));
  plain.setIndex(rest);
  plain.computeBoundingSphere();
  const surfaceMesh = new THREE.Mesh(plain, materials.ground);
  // clicks and hovers land on the ground's real shape, whatever level happens to be drawn
  surfaceMesh.raycast = (raycaster, hits) => {
    const hit = hitGround(terrain, raycaster.ray, raycaster.near, raycaster.far);
    if (hit) hits.push({ distance: hit.distanceTo(raycaster.ray.origin), point: hit, object: surfaceMesh });
  };
  group.add(surfaceMesh);
  const dispose = [() => plain.dispose()];
  if (!detail?.tiles.length) return { group, surfaceMesh, update: () => {}, dispose: () => dispose.forEach((d) => d()) };

  // --- detail tiles too far away to matter, drawn from the same grid points
  const quadsPerTile = perTile * perTile;
  const distant = new THREE.BufferGeometry();
  distant.setAttribute("position", plain.attributes.position);
  const distantIndex = new THREE.BufferAttribute(new Uint32Array(detail.tiles.length * quadsPerTile * 6), 1);
  distantIndex.setUsage(THREE.DynamicDrawUsage);
  distant.setIndex(distantIndex);
  distant.boundingSphere = plain.boundingSphere;
  group.add(new THREE.Mesh(distant, materials.ground));
  dispose.push(() => distant.dispose());

  // --- the tiles: one set of points each, made the first time it's needed; levels just skip points
  const step = levels.strides[0];
  const n = TILE_N / step;
  const side = n + 1;
  const rim: number[] = []; // clockwise from the north-west corner, seen from above
  for (let k = 0; k < n; k++) rim.push(k);
  for (let k = 0; k < n; k++) rim.push(k * side + n);
  for (let k = 0; k < n; k++) rim.push(n * side + n - k);
  for (let k = 0; k < n; k++) rim.push((n - k) * side);
  const indexes = levels.strides.map((s) => {
    const skip = s / step;
    const out: number[] = [];
    for (let r = 0; r < n; r += skip)
      for (let c = 0; c < n; c += skip) {
        const a = r * side + c;
        const b = a + skip * side;
        out.push(a, b, a + skip, b, b + skip, a + skip);
      }
    const below = side * side;
    for (let k = 0; k < rim.length; k += skip) {
      const j = (k + skip) % rim.length;
      out.push(rim[k], rim[j], below + k, rim[j], below + j, below + k);
    }
    return new THREE.BufferAttribute(new Uint16Array(out), 1);
  });
  const atlas = normalAtlas(detail.tiles.length);
  const sampleX = cellX / SUB;
  const sampleZ = cellZ / SUB;

  /** Ground height at a sample on a tile's outer edge, exactly as the plain mesh beside it draws it. */
  const plainEdgeY = (sc: number, sr: number) => {
    const c = sc / SUB / stride;
    const r = sr / SUB / stride;
    const [c0, r0] = [Math.floor(c), Math.floor(r)];
    const a = gridY(colOf(c0), rowOf(r0));
    return c > c0 ? a + (gridY(colOf(c0 + 1), rowOf(r0)) - a) * (c - c0) : r > r0 ? a + (gridY(colOf(c0), rowOf(r0 + 1)) - a) * (r - r0) : a;
  };

  const buildTile = (t: number) => {
    const [tc, tr] = detail.tiles[t];
    const total = side * side + rim.length;
    const pos = new Float32Array(total * 3);
    const uv = new Uint16Array(total * 2);
    const ox = (t % atlas.across) * atlas.cell + NORMAL_GUTTER + 0.5;
    const oy = Math.floor(t / atlas.across) * atlas.cell + NORMAL_GUTTER + 0.5;
    const bare = { w: tileAt(tc - 1, tr) < 0, e: tileAt(tc + 1, tr) < 0, n: tileAt(tc, tr - 1) < 0, s: tileAt(tc, tr + 1) < 0 };
    for (let r = 0; r < side; r++)
      for (let c = 0; c < side; c++) {
        const i = r * side + c;
        const sc = tc * TILE_N + c * step;
        const sr = tr * TILE_N + r * step;
        const x = sc * sampleX - widthM / 2;
        const z = sr * sampleZ - depthM / 2;
        const open = (c === 0 && bare.w) || (c === n && bare.e) || (r === 0 && bare.n) || (r === n && bare.s);
        pos[i * 3] = x;
        pos[i * 3 + 1] = open ? plainEdgeY(sc, sr) : terrain.gridYAt(x, z) + offsetAtSample(detail, sc, sr) * terrain.exaggeration;
        pos[i * 3 + 2] = z;
        uv[i * 2] = Math.round(((ox + (c / n) * NORMAL_N) / atlas.width) * 65535);
        uv[i * 2 + 1] = Math.round(((oy + (r / n) * NORMAL_N) / atlas.height) * 65535);
      }
    rim.forEach((from, k) => {
      const i = side * side + k;
      pos.set([pos[from * 3], pos[from * 3 + 1] - SKIRT_M, pos[from * 3 + 2]], i * 3);
      uv.set([uv[from * 2], uv[from * 2 + 1]], i * 2);
    });
    const posAttr = new THREE.BufferAttribute(pos, 3);
    const uvAttr = new THREE.BufferAttribute(uv, 2, true);
    const sphere = new THREE.Sphere().setFromPoints([]);
    new THREE.Box3().setFromBufferAttribute(posAttr).getBoundingSphere(sphere);
    const meshes = indexes.map((index) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", posAttr);
      g.setAttribute("atlasAt", uvAttr);
      g.setIndex(index);
      g.boundingSphere = sphere;
      const mesh = new THREE.Mesh(g, materials.detail);
      mesh.name = "ground:detail";
      mesh.visible = false;
      group.add(mesh);
      dispose.push(() => g.dispose());
      return mesh;
    });
    return meshes;
  };

  const centers = detail.tiles.map(([c, r]) => {
    const x = (c + 0.5) * TILE_CELLS * cellX - widthM / 2;
    const z = (r + 0.5) * TILE_CELLS * cellZ - depthM / 2;
    return new THREE.Vector3(x, terrain.yAt(x, z), z);
  });
  const halfTile = Math.hypot(TILE_CELLS * cellX, TILE_CELLS * cellZ) / 2;
  const built: (THREE.Mesh[] | undefined)[] = new Array(detail.tiles.length);
  const shown = new Int8Array(detail.tiles.length).fill(-2); // -2: not decided yet

  const update = (camera: THREE.Vector3) => {
    let changed = false;
    centers.forEach((at, t) => {
      const level = levelAt(Math.max(0, camera.distanceTo(at) - halfTile), levels);
      const was = shown[t];
      if (level === was) return;
      if (level < 0 || was < 0) changed = true;
      shown[t] = level;
      if (was >= 0) built[t]![was].visible = false;
      if (level >= 0) (built[t] ??= buildTile(t))[level].visible = true;
    });
    if (!changed) return;
    const out = distantIndex.array as Uint32Array;
    let at = 0;
    detail.tiles.forEach(([c, r], t) => {
      if (shown[t] >= 0) return;
      for (let y = 0; y < perTile; y++) for (let x = 0; x < perTile; x++, at += 6) quad(out, at, (r * perTile + y) * mCols + c * perTile + x, mCols);
    });
    distant.setDrawRange(0, at);
    distantIndex.clearUpdateRanges();
    distantIndex.addUpdateRange(0, at);
    distantIndex.needsUpdate = true;
  };
  return { group, surfaceMesh, update, dispose: () => dispose.forEach((d) => d()) };
}

/** Where a ray first meets the ground, or null: strides by its height above the snow, then closes in. */
export function hitGround(terrain: Terrain, ray: THREE.Ray, near = 0, far = Infinity): THREE.Vector3 | null {
  const top = (terrain.maxEle - terrain.minEle) * terrain.exaggeration + 60;
  const box = new THREE.Box3(new THREE.Vector3(-terrain.widthM / 2, -60, -terrain.depthM / 2), new THREE.Vector3(terrain.widthM / 2, top, terrain.depthM / 2));
  const p = new THREE.Vector3();
  let t = near;
  if (!box.containsPoint(ray.at(t, p))) {
    const entry = ray.intersectBox(box, p);
    if (!entry) return null;
    t = Math.max(near, entry.distanceTo(ray.origin) + 0.01);
  }
  const above = (d: number) => {
    ray.at(d, p);
    return p.y - terrain.yAt(p.x, p.z);
  };
  let last = t;
  let gap = above(t);
  if (gap <= 0) return null; // starts underground
  while (t < far) {
    last = t;
    t += Math.max(2, Math.min(60, gap * 0.4));
    gap = above(t);
    if (Math.abs(p.x) > terrain.widthM / 2 || Math.abs(p.z) > terrain.depthM / 2 || p.y < -60) return null;
    if (gap > 0) continue;
    for (let k = 0; k < 14; k++) {
      const m = (last + t) / 2;
      if (above(m) > 0) last = m;
      else t = m;
    }
    return t <= far ? ray.at(t, new THREE.Vector3()) : null;
  }
  return null;
}
