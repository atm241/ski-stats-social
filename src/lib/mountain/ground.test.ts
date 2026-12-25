import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { createDetail, decodeDetail, encodeDetail, normalAtlas, offsetAt, TILE_CELLS, TILE_N } from "./detail";
import { createGround, DESKTOP_LEVELS, hitGround, levelAt, MOBILE_LEVELS } from "./ground";
import { createTerrain } from "./terrain";
import type { MountainData } from "./types";

// 1.6 km square sloping down to the south, 40 m grid, with a 30 m bump in the two middle tiles of the second row
const cols = 41;
const rows = 41;
const data: MountainData = {
  slug: "t",
  name: "Test",
  bbox: [-111.0, 40.0, -110.98, 40.014],
  grid: { cols, rows, cellM: 40, widthM: 1600, depthM: 1600, heights: Array.from({ length: cols * rows }, (_, i) => 2500 - Math.floor(i / cols) * 12) },
  runs: [],
  lifts: [],
  peaks: [],
  attribution: "",
};
const tiles: [number, number][] = [[1, 1], [2, 1]];
const offsets = new Float32Array(2 * TILE_N * TILE_N);
for (let t = 0; t < 2; t++)
  for (let r = 0; r < TILE_N; r++)
    for (let c = 0; c < TILE_N; c++) offsets[(t * TILE_N + r) * TILE_N + c] = 30 * Math.sin(((t * TILE_N + c) / (2 * TILE_N)) * Math.PI) * Math.sin((r / TILE_N) * Math.PI);
const detail = createDetail(data.grid, tiles, offsets);
const terrain = createTerrain(data, 1.25, detail);

describe("ground detail file", () => {
  it("comes back from the packed bytes within a quarter of a metre", () => {
    const back = decodeDetail(encodeDetail(tiles, offsets), data.grid);
    expect(back.tiles).toEqual(tiles);
    expect(Math.max(...offsets.map((v, i) => Math.abs(v - back.offsets[i])))).toBeLessThanOrEqual(0.13);
  });

  it("survives a sheer drop bigger than one step can hold", () => {
    const drop = new Float32Array(TILE_N * TILE_N).map((_, i) => (i % TILE_N > 20 ? 60 : 0));
    const back = decodeDetail(encodeDetail([[0, 0]], drop), data.grid);
    expect(back.offsets[30]).toBeCloseTo(60, 0);
    expect(back.offsets[TILE_N * 40 + 30]).toBeCloseTo(60, 0);
  });

  it("refuses files that are cut short, foreign, or from another mountain", () => {
    const bytes = encodeDetail(tiles, offsets);
    expect(() => decodeDetail(bytes.slice(0, -1), data.grid)).toThrow();
    expect(() => decodeDetail(new Uint8Array(100), data.grid)).toThrow();
    expect(() => decodeDetail(bytes, { cols: 10, rows: 10 })).toThrow();
  });

  it("gives every tile its own place in the normals image", () => {
    const a = normalAtlas(7);
    expect((a.width / a.cell) * (a.height / a.cell)).toBeGreaterThanOrEqual(7);
  });
});

describe("terrain with detail", () => {
  it("adds the real shape inside a tile and leaves the rest alone", () => {
    const plain = createTerrain(data);
    expect(terrain.elevationAt(-160, -320) - plain.elevationAt(-160, -320)).toBeCloseTo(30, 0);
    expect(terrain.elevationAt(0, 600)).toBe(plain.elevationAt(0, 600));
    expect(terrain.gridYAt(-160, -320)).toBeCloseTo(plain.yAt(-160, -320));
  });

  it("has no step where two tiles meet", () => {
    const seam = TILE_CELLS * 2;
    expect(Math.abs(offsetAt(detail, seam - 0.001, 12) - offsetAt(detail, seam + 0.001, 12))).toBeLessThan(0.05);
  });
});

/** Triangles facing up that cover each spot on a coarse net, by which mesh drew them. */
function coverage(group: THREE.Group) {
  const meshes = group.children.filter((o) => o.visible) as THREE.Mesh[];
  const ray = new THREE.Raycaster();
  const counts: number[] = [];
  for (let x = -773; x < 800; x += 131.37)
    for (let z = -771; z < 800; z += 97.71) {
      ray.set(new THREE.Vector3(x, 5000, z), new THREE.Vector3(0, -1, 0));
      counts.push(meshes.reduce((n, m) => {
        const hits: THREE.Intersection[] = [];
        THREE.Mesh.prototype.raycast.call(m, ray, hits);
        return n + hits.length;
      }, 0));
    }
  return counts;
}

describe("ground meshes", () => {
  const material = new THREE.MeshBasicMaterial();
  for (const [device, stride, levels] of [["computer", 1, DESKTOP_LEVELS], ["phone", 2, MOBILE_LEVELS]] as const) {
    const ground = createGround(data, terrain, detail, { ground: material, detail: material }, { stride, levels });
    it(`covers every spot exactly once, near or far (${device})`, () => {
      for (const y of [1500, 2600, 20_000, 1500]) {
        ground.update(new THREE.Vector3(0, y, 0));
        expect(new Set(coverage(ground.group))).toEqual(new Set([1]));
      }
    });

    it(`draws the bump only when it's close enough to see (${device})`, () => {
      const fine = () => ground.group.children.filter((o) => o.name === "ground:detail" && o.visible).length;
      ground.update(new THREE.Vector3(0, 900, 0));
      expect(fine()).toBe(2);
      ground.update(new THREE.Vector3(0, 20_000, 0));
      expect(fine()).toBe(0);
    });

    it(`meets the plain grid without a gap at the outer edge (${device})`, () => {
      ground.update(new THREE.Vector3(0, 900, 0));
      const mesh = ground.group.children.find((o) => o.name === "ground:detail" && o.visible) as THREE.Mesh;
      const p = mesh.geometry.attributes.position;
      const side = TILE_N / levels.strides[0] + 1;
      const plain = createTerrain(data);
      for (let c = 0; c < side; c++) expect(p.getY(c)).toBeCloseTo(plain.yAt(p.getX(c), p.getZ(c)), 2);
    });
  }

  it("uses coarser levels with distance, then the plain grid", () => {
    expect([100, 800, 3000, 9000].map((d) => levelAt(d, DESKTOP_LEVELS))).toEqual([0, 1, 2, -1]);
  });

  it("lands clicks on the real surface", () => {
    const ray = new THREE.Raycaster(new THREE.Vector3(-300, 1500, 500), new THREE.Vector3(0.25, -0.7, -0.6).normalize());
    const { surfaceMesh } = createGround(data, terrain, detail, { ground: material, detail: material }, { stride: 1, levels: DESKTOP_LEVELS });
    const [hit] = ray.intersectObject(surfaceMesh, false);
    expect(hit.point.y).toBeCloseTo(terrain.yAt(hit.point.x, hit.point.z), 0);
    expect(hitGround(terrain, new THREE.Ray(new THREE.Vector3(0, 1500, 0), new THREE.Vector3(0, 1, 0)))).toBeNull();
  });
});
