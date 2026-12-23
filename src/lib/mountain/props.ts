import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { Terrain } from "./terrain";

/**
 * Prop geometry for the 3D mountain (trees, park features, halfpipes)
 * and the palette they share with the scene. Geometry only: buildScene.ts places and instances them.
 */

/** Small deterministic RNG so trees don't reshuffle on every visit. */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const PINE_GREEN = new THREE.Color("#37452f");
export const PINE_DEEP = new THREE.Color("#1b2419");
export const PINE_FROST = new THREE.Color("#dde4e8");
export const TRUNK = new THREE.Color("#4a3d33");
export const ASPEN_BARK = new THREE.Color("#cfcabf");
export const ASPEN_SCAR = new THREE.Color("#5a534c");
export const ASPEN_TWIGS = new THREE.Color("#8b8078");
export const SCRUB = new THREE.Color("#7b6a5c");
export const STATION_WALL = new THREE.Color("#6d5f53");
export const STATION_ROOF = new THREE.Color("#f3f6fa");

export type TreeKind = "pine" | "aspen" | "scrub";
/** Park features and pipes are drawn larger than life so they read next to the oversized trees. */
export const PARK_SCALE = 2.4;
export const PARK_SNOW = new THREE.Color("#fbfcfd");
export const PARK_SIDE = new THREE.Color("#a9bfd8");
export const PARK_BLUE = new THREE.Color("#3d8bfd");
export const PARK_ORANGE = new THREE.Color("#ff8a3d");
export const PARK_STEEL = new THREE.Color("#aab2bd");
export const PARK_DARK = new THREE.Color("#2b3445");

/** Height of the tree models, in units: scale by (real height / TREE_H) for a life-size tree. */
export const TREE_H = 24;

/** Three trees of different sizes standing together, so each one placed plants a small group. */
export function clump(tree: (k: number) => THREE.BufferGeometry): THREE.BufferGeometry {
  const spots = [
    { x: 0, z: 0, s: 1.06 },
    { x: 7.5, z: 3.5, s: 0.8 },
    { x: -4.5, z: 7, s: 0.64 },
  ];
  const parts = spots.map(({ x, z, s }, k) => tree(k).rotateY(k * 2.1).scale(s, s, s).translate(x, 0, z));
  const merged = mergeGeometries(parts);
  parts.forEach((p) => p.dispose());
  return merged;
}

/**
 * Subalpine conifer: narrow, ragged tiers that go dark toward the trunk with frost on the branch tips.
 * `far` is the few-triangle version for trees that are only a handful of pixels tall.
 */
export function conifer(far = false, seed = 0): THREE.BufferGeometry {
  const rand = rng(4 + seed);
  const tiers = far
    ? [{ y: 2, r: 4, h: 15, n: 4 }, { y: 11, r: 2.7, h: 13, n: 3 }]
    : [{ y: 1.8, r: 4.1, h: 8, n: 8 }, { y: 5.8, r: 3.5, h: 7.6, n: 8 }, { y: 10, r: 2.8, h: 7, n: 7 }, { y: 14, r: 2, h: 6, n: 6 }, { y: 17.8, r: 1.25, h: 6.2, n: 5 }];
  const pos: number[] = [];
  const nrm: number[] = [];
  const col: number[] = [];
  const c = new THREE.Color();
  const put = (x: number, y: number, z: number, nx: number, ny: number, nz: number, color: THREE.Color) => {
    pos.push(x, y, z);
    nrm.push(nx, ny, nz);
    col.push(color.r, color.g, color.b);
  };
  for (const t of tiers) {
    const turn = rand() * Math.PI * 2;
    const rim = Array.from({ length: t.n }, (_, i) => {
      const a = turn + ((i + (rand() - 0.5) * 0.5) / t.n) * Math.PI * 2;
      const r = t.r * (0.78 + rand() * 0.44);
      return { x: Math.cos(a) * r, y: t.y - rand() * t.h * 0.14, z: Math.sin(a) * r, a, frost: 0.12 + rand() * 0.6 };
    });
    const light = 0.35 + (t.y / TREE_H) * 0.65; // lower branches sit in the shade of the ones above
    for (let i = 0; i < t.n; i++) {
      const p = rim[i];
      const q = rim[(i + 1) % t.n];
      const mid = p.a + ((q.a - p.a + Math.PI * 4) % (Math.PI * 2)) / 2;
      for (const v of [q, p]) put(v.x, v.y, v.z, Math.cos(v.a) * 0.75, 0.66, Math.sin(v.a) * 0.75, c.copy(PINE_DEEP).lerp(PINE_GREEN, light).lerp(PINE_FROST, v.frost * light * (far ? 0.6 : 0.8)));
      put(0, t.y + t.h, 0, Math.cos(mid) * 0.75, 0.66, Math.sin(mid) * 0.75, c.copy(PINE_DEEP).lerp(PINE_GREEN, light * 0.8));
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  if (far) return g;
  const trunk = paint(new THREE.CylinderGeometry(0.4, 0.6, 4, 4, 1, true), TRUNK).translate(0, 1, 0);
  const merged = mergeGeometries([g, trunk]);
  g.dispose();
  trunk.dispose();
  return merged;
}

/** Gives a non-indexed geometry flat per-face colours: `base`, or `cap` on faces facing up (snow). */
export function capColors(g: THREE.BufferGeometry, base: THREE.Color, cap: THREE.Color | null, faceColor?: (centroidY: number) => THREE.Color) {
  if (g.index) g = g.toNonIndexed();
  g.deleteAttribute("uv");
  const p = g.attributes.position;
  const col = new Float32Array(p.count * 3);
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  const nrm = new THREE.Vector3();
  for (let i = 0; i < p.count; i += 3) {
    a.fromBufferAttribute(p, i);
    b.fromBufferAttribute(p, i + 1);
    c.fromBufferAttribute(p, i + 2);
    nrm.subVectors(c, b).cross(new THREE.Vector3().subVectors(a, b)).normalize();
    const color = cap && nrm.y > 0.4 ? cap : faceColor ? faceColor((a.y + b.y + c.y) / 3) : base;
    for (let k = 0; k < 3; k++) color.toArray(col, (i + k) * 3);
  }
  g.setAttribute("color", new THREE.BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}

/** Winter aspen: slender pale trunk with dark scars and a bare, twiggy crown. */
export function winterAspen(far = false): THREE.BufferGeometry {
  const crown = (r: number, x: number, y: number, z: number) => capColors(new THREE.OctahedronGeometry(r, far ? 0 : 1).scale(1, 1.9, 1).translate(x, y, z), ASPEN_TWIGS, null);
  if (far) return crown(2.6, 0, 14, 0);
  const parts = [
    capColors(new THREE.CylinderGeometry(0.22, 0.42, 17, 4, 4, true).translate(0, 8, 0), ASPEN_BARK, null, (y) => (Math.floor(y / 4.25) % 2 === 1 ? ASPEN_SCAR : ASPEN_BARK)),
    crown(2.2, 0, 17.5, 0),
    crown(1.5, 1.3, 13.6, 0.6),
    crown(1.4, -1.2, 12.4, -0.7),
  ];
  const merged = mergeGeometries(parts);
  parts.forEach((p) => p.dispose());
  return merged;
}

/** Scrub oak / maple thicket: compact clump of bare brush, dusted with snow. */
export function scrubThicket(far = false): THREE.BufferGeometry {
  const blobs = [
    { r: 2.6, at: [0, 1.6, 0] },
    { r: 2, at: [2.2, 1.2, 0.9] },
    { r: 1.8, at: [-1.9, 1.1, -1.1] },
  ].slice(0, far ? 1 : 3);
  const parts = blobs.map(({ r, at }) => capColors((far ? new THREE.OctahedronGeometry(r * 1.3, 0) : new THREE.IcosahedronGeometry(r, 0)).scale(1.1, 0.75, 1.1).translate(at[0], at[1], at[2]), SCRUB, null));
  const merged = mergeGeometries(parts);
  parts.forEach((p) => p.dispose());
  return merged;
}

/** Paints every face one colour (non-indexed, uv-free) so pieces can be merged. */
export function paint(g: THREE.BufferGeometry, color: THREE.Color) {
  return capColors(g, color, null);
}

/** Each prop's riding line in its local frame, [height, z] uphill → downhill (kicker: ramp foot → lip). */
export const RIDE_LINE: Record<"kicker" | "box" | "rail", [number, number][]> = {
  kicker: [[0, -4.5], [2.9, 4.5]],
  box: [[1.02, -4.5], [1.02, 4.5]],
  rail: [[1.34, -5], [1.34, 5]],
};

/**
 * Low-poly kicker (jump), local +z = downhill. A curved ramp up to a lip, then a short knuckle:
 * snow-white take-off with blue-grey sides and a blue painted lip line.
 */
export function kicker(): THREE.BufferGeometry {
  const L = 9;
  const H = 2.6;
  const W = 6;
  const shape = new THREE.Shape();
  shape.moveTo(0, 0);
  shape.quadraticCurveTo(L * 0.65, 0, L, H);
  shape.lineTo(L + 1.2, H * 0.92);
  shape.lineTo(L + 4.5, 0);
  shape.lineTo(0, 0);
  const g = new THREE.ExtrudeGeometry(shape, { depth: W, bevelEnabled: false, curveSegments: 4 });
  g.translate(0, 0, -W / 2).rotateY(-Math.PI / 2).translate(0, 0, -L / 2);
  const body = capColors(g, PARK_SIDE, PARK_SNOW);
  const lip = paint(new THREE.BoxGeometry(W + 0.2, 0.45, 0.8).translate(0, H + 0.1, L / 2 - 0.2), PARK_BLUE);
  const merged = mergeGeometries([body, lip]);
  body.dispose();
  lip.dispose();
  return merged;
}

/** Snow-park box: a long flat-topped box on a snow ramp-in, orange top, dark sides. */
export function parkBox(): THREE.BufferGeometry {
  const parts = [
    paint(new THREE.BoxGeometry(1.4, 0.9, 9).translate(0, 0.45, 0), PARK_DARK),
    paint(new THREE.BoxGeometry(1.5, 0.12, 9.1).translate(0, 0.96, 0), PARK_ORANGE),
    capColors(new THREE.BoxGeometry(2.4, 0.9, 2.5).translate(0, 0.25, -5.6), PARK_SIDE, PARK_SNOW),
  ];
  const merged = mergeGeometries(parts);
  parts.forEach((p) => p.dispose());
  return merged;
}

/** Rail: a steel tube on three posts with a snow ramp-in. */
export function parkRail(): THREE.BufferGeometry {
  const parts = [paint(new THREE.CylinderGeometry(0.14, 0.14, 10, 6).rotateX(Math.PI / 2).translate(0, 1.2, 0), PARK_STEEL)];
  for (const z of [-4.2, 0, 4.2]) parts.push(paint(new THREE.CylinderGeometry(0.09, 0.09, 1.2, 5).translate(0, 0.6, z), PARK_DARK));
  parts.push(capColors(new THREE.BoxGeometry(2.2, 1.1, 2.5).translate(0, 0.35, -6), PARK_SIDE, PARK_SNOW));
  const merged = mergeGeometries(parts);
  parts.forEach((p) => p.dispose());
  return merged;
}

/**
 * Halfpipe swept down a path: flat bottom, quarter-pipe walls ending in a little vertical, flat decks,
 * and outer banks back down to the snow. Real superpipe dimensions (22 ft / 6.7 m walls, ~8 m flat),
 * drawn PARK_SCALE× like the other props. The floor follows a straight-line fit of the ground so the pipe
 * keeps an even grade instead of copying every bump of the 40 m terrain.
 */
export const PIPE = { R: 6.7 * PARK_SCALE, FLAT: 8 * PARK_SCALE, VERT: 0.4 * PARK_SCALE, DECK: 4 * PARK_SCALE };

/**
 * Even grade for a pipe floor: a straight-line fit of ground height against distance along the path,
 * dug in by part of the wall height. floor(d) = floor0 + slope × d.
 */
export function pipeFloor(path: [number, number][], terrain: Terrain) {
  const d: number[] = [0];
  for (let i = 1; i < path.length; i++) d.push(d[i - 1] + Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]));
  const ys = path.map(([x, z]) => terrain.yAt(x, z));
  const n = path.length;
  const md = d.reduce((a, b) => a + b, 0) / n;
  const my = ys.reduce((a, b) => a + b, 0) / n;
  let num = 0;
  let den = 0;
  for (let i = 0; i < n; i++) {
    num += (d[i] - md) * (ys[i] - my);
    den += (d[i] - md) ** 2;
  }
  const slope = den ? num / den : 0;
  const dig = PIPE.R * 0.55; // how far the floor sits below the surrounding snow
  return { along: d, slope, floor0: my - slope * md - dig };
}

export function halfpipe(path: [number, number][], terrain: Terrain): THREE.BufferGeometry {
  const { R, FLAT, VERT, DECK } = PIPE;
  const DIG = R * 0.55;
  // cross-section, left deck edge → right deck edge: [sideways offset, height above floor]
  const half: [number, number][] = [[FLAT / 2 + R + DECK + R * 0.6, DIG - 1], [FLAT / 2 + R + DECK, R + VERT], [FLAT / 2 + R, R + VERT], [FLAT / 2 + R, R]];
  for (let i = 1; i < 6; i++) {
    const a = (Math.PI / 2) * (i / 6);
    half.push([FLAT / 2 + R * Math.cos(a), R - R * Math.sin(a)]);
  }
  half.push([FLAT / 2, 0]);
  const profile = [...half, ...half.slice().reverse().map(([o, h]) => [-o, h] as [number, number])];

  // even grade instead of copying every bump of the 40 m terrain
  const fit = pipeFloor(path, terrain);
  const n = path.length;
  const floorAt = (i: number) => fit.floor0 + fit.slope * fit.along[i];

  const pos: number[] = [];
  const col: number[] = [];
  const ring = (i: number) => {
    const [xa, za] = path[Math.max(0, i - 1)];
    const [xb, zb] = path[Math.min(n - 1, i + 1)];
    const len = Math.hypot(xb - xa, zb - za) || 1;
    const sx = -(zb - za) / len; // sideways (left of travel)
    const sz = (xb - xa) / len;
    const [x, z] = path[i];
    const f = floorAt(i);
    return profile.map(([o, h]) => [x + sx * o, f + h, z + sz * o] as [number, number, number]);
  };
  const WALL = new THREE.Color("#c9dcf2");
  let prev = ring(0);
  for (let i = 1; i < n; i++) {
    const cur = ring(i);
    for (let j = 0; j < profile.length - 1; j++) {
      const quad = [prev[j], cur[j], cur[j + 1], prev[j], cur[j + 1], prev[j + 1]];
      const h = (profile[j][1] + profile[j + 1][1]) / 2;
      const vert = Math.abs(Math.abs(profile[j][0]) - (FLAT / 2 + R)) < 0.01 && Math.abs(Math.abs(profile[j + 1][0]) - (FLAT / 2 + R)) < 0.01;
      // blue coping along the lip, blue-tinted walls, bright floor and decks
      const c = vert ? PARK_BLUE : h < 0.05 || h > R + VERT - 0.05 ? PARK_SNOW : WALL;
      for (const v of quad) {
        pos.push(...v);
        col.push(c.r, c.g, c.b);
      }
    }
    prev = cur;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}
