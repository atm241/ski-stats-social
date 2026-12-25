import * as THREE from "three";
import { LineGeometry } from "three/addons/lines/LineGeometry.js";
import { LineMaterial } from "three/addons/lines/LineMaterial.js";
import { Line2 } from "three/addons/lines/Line2.js";
import { LineSegments2 } from "three/addons/lines/LineSegments2.js";
import { LineSegmentsGeometry } from "three/addons/lines/LineSegmentsGeometry.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { cliffIndex } from "./cliffs";
import type { ParkFeature } from "./park";
import { analyzePolylineTerrain, type PolylineTerrainStats } from "./solar";
import { createTerrain, densify, type Terrain } from "./terrain";
import type { MountainData, ParkLine } from "./types";
import { DIFFICULTY, difficultyOf } from "./difficulty";
import { facing, liftBaseView, type SkiLine, skiLines, viewAt } from "./views";

export { DIFFICULTY, difficultyOf } from "./difficulty";
export type { SkiLine } from "./views";
import { clump, conifer, halfpipe, kicker, paint, PARK_SCALE, parkBox, parkRail, PIPE, pipeFloor, RIDE_LINE, rng, scrubThicket, STATION_ROOF, STATION_WALL, TREE_H, type TreeKind, winterAspen } from "./props";
import { createLodProps, type LodProps, type PropSpot } from "./lod";
import { decodeDetail, type GroundDetail } from "./detail";
import { createGround, DESKTOP_LEVELS, MOBILE_LEVELS } from "./ground";
import { alpine, createSurface, type GroundImages, groundMaterial, type Surface } from "./surface";


/*
 * A resort as an aerial photo you can fly around: terrain with real cliffs and chutes where the
 * survey found them (ground.ts), lit and coloured from images (surface.ts), forests that thin out with distance (lod.ts), mitered runs
 * hugging the snow, and lifts as cables on T-towers with cabins, chairs and stations.
 */


const LIFT_RED = "#d8433b";
const RUN_WIDTH = 11;
const RUN_LIFT = 1.1;
const CABLE_CLEARANCE = 30;
const TOWER_SPACING = 160;
/** Lifts are drawn a bit larger than life so they still read from across the resort. */
const PROP_SCALE = 1.5;
/** Trees too, slightly. */
const TREE_SCALE = 1.35;
/** Upper elevation limit for oak/maple scrub (Wasatch & Colorado: roughly 8,000–8,500 ft). */
const SCRUB_MAX_ELE_M = 2500;
/** Rough cap on tree clumps per mountain. Only the ones near the camera are all drawn (lod.ts). */
const TREE_BUDGET = 110_000;
const MOBILE_TREE_BUDGET = 26_000;
/** Trees switch between the full and the simple model a patch this size at a time. Bigger patches drew millions of triangles up close. */
const TREE_CHUNK_M = 500;
/** Phones have far fewer trees, so fewer, larger patches keep the number of draw calls down. */
const MOBILE_TREE_CHUNK_M = 700;
/** How close (m) a patch gets the full tree model: the lighter the model, the further out. */
const TREE_NEAR_M: Record<"computer" | "phone", Record<TreeKind, number>> = {
  computer: { pine: 450, aspen: 300, scrub: 600 },
  phone: { pine: 250, aspen: 250, scrub: 500 },
};
const CABIN_SPACING = { gondola: 70, chair: 45 };

export interface RunPick {
  index: number;
  name: string | null;
  difficulty: string;
}
export interface LiftPick {
  name: string | null;
  type: string;
}

export type TerrainLayer = "snow" | "slope" | "aspect";

export interface MountainScene {
  terrain: Terrain;
  root: THREE.Group;
  /** Light, sky and ground images shared by every material: the stage sets the sun and sky on it. */
  surface: Surface;
  /** Picks how much forest to draw for this camera position; call before each render. */
  updateDetail: (camera: THREE.Vector3) => void;
  /** Raycast this for clicks and hovers on the snow. */
  surfaceMesh: THREE.Mesh;
  /** Switch terrain shading between plain snow, X-Ray slope angle (27°–50°+), and compass aspect. */
  setTerrainLayer: (layer: TerrainLayer) => void;
  /** Precomputed LiDAR pitch/aspect/drop stats indexed by `data.runs` index. */
  runStats: PolylineTerrainStats[];
  /** meshes to raycast for run hover; triangle index → run via runForFace */
  runMeshes: THREE.Mesh[];
  /** same meshes, for toggling trail colours on/off */
  runGroup: THREE.Mesh[];
  /** light up these runs (by name) in full colour and fade the rest; null goes back to normal.
   * Returns the world-space bounds of the lit runs, to frame them. */
  highlightRuns: (names: Set<string> | null) => THREE.Box3 | null;
  runForFace: Map<THREE.Mesh, RunPick[]>;
  stations: THREE.InstancedMesh;
  liftForStation: LiftPick[];
  /** Base station position for each named lift, for 3D lift-wait badges. */
  liftBases: { name: string; position: THREE.Vector3 }[];
  /** Line2 materials need the renderer size to draw pixel-width lines */
  lineMaterials: LineMaterial[];
  peaks: { name: string; ele: number | null; position: THREE.Vector3 }[];
  /** close-up camera at the bottom of the resort's biggest lift */
  baseView: { position: THREE.Vector3; target: THREE.Vector3 } | null;
  /** horizontal unit vector the runs flow toward on average: the side to look at the resort from */
  homeDirection: THREE.Vector2;
  /** cameras looking at each landmark (cliffs from below, parks from the side) */
  landmarkViews: { name: string; kind: string; position: THREE.Vector3; target: THREE.Vector3 }[];
  /** the mountain's named lines (chutes, couloirs, faces, steeps): what locals call them, where they drop in */
  lines: SkiLine[];
  runRibbon: (runIndex: number) => THREE.BufferGeometry;
  /** rails, boxes, kickers and halfpipes as built, for the replay's park tricks */
  parkFeatures: ParkFeature[];
  dispose: () => void;
}

export interface SceneOptions {
  /** Lower tree budget and coarser ground mesh for smooth mobile Safari / WKWebView FPS. */
  mobile?: boolean;
  /** Baked images and cliff shapes (surface.ts loadGround); without them the ground is the plain 40 m grid. */
  ground?: GroundImages;
}

/** A cliff file that doesn't match its mountain is ignored, not a reason to show no mountain. */
function unpack(packed: Uint8Array, data: MountainData): GroundDetail | null {
  try {
    return decodeDetail(packed, data.grid);
  } catch (e) {
    console.warn("mountain detail skipped:", e);
    return null;
  }
}

export function buildMountainScene(data: MountainData, opts: SceneOptions = {}): MountainScene {
  const images = opts.ground ?? { relief: null, detail: null };
  const shape = images.detail ? unpack(images.detail.packed, data) : null;
  const terrain = createTerrain(data, undefined, shape);
  const { cols, rows, widthM, depthM } = terrain;
  const root = new THREE.Group();
  const disposables: { dispose: () => void }[] = [];
  const track = <T extends { dispose: () => void }>(x: T) => (disposables.push(x), x);
  const rand = rng(42);
  const cliffs = cliffIndex(data);

  const terrainStride = opts.mobile && cols * rows > 35_000 ? 2 : 1;
  const hw = widthM / 2;
  const hd = depthM / 2;

  // --- runs: mitered ribbons hugging the snow, one merged mesh per difficulty
  const runLift = terrainStride > 1 ? RUN_LIFT + 1.8 : RUN_LIFT;
  const fineTrails = !!shape && !opts.mobile;
  const runPaths = data.runs.map((r) => densify(r.coords.map(([lon, lat]) => terrain.toXZ(lon, lat)), fineTrails ? 8 : 12));
  /** Triangles for a trail, plus which edge each corner is on (-1 / 1, 0 = middle) so trails can have soft edges. */
  const ribbon = (path: [number, number][], width: number, lift: number) => {
    const p: number[] = [];
    const sides: number[] = [];
    if (path.length < 2) return { p, sides };
    const hw = width / 2;
    const offsets: [number, number][] = path.map((_, i) => {
      const [xa, za] = path[Math.max(0, i - 1)];
      const [xb, zb] = path[Math.min(path.length - 1, i + 1)];
      const len = Math.hypot(xb - xa, zb - za) || 1;
      return [(-(zb - za) / len) * hw, ((xb - xa) / len) * hw];
    });
    const lanes = fineTrails ? [-1, 0, 1] : [-1, 1]; // a middle point lets a trail bend over real bumps
    const rowAt = (i: number) =>
      lanes.map((s) => {
        const x = path[i][0] + offsets[i][0] * s;
        const z = path[i][1] + offsets[i][1] * s;
        return [x, terrain.yAt(x, z) + lift, z];
      });
    let from = rowAt(0);
    for (let i = 1; i < path.length; i++) {
      const to = rowAt(i);
      for (let k = 0; k < lanes.length - 1; k++) {
        p.push(...from[k], ...from[k + 1], ...to[k + 1], ...from[k], ...to[k + 1], ...to[k]);
        sides.push(lanes[k], lanes[k + 1], lanes[k + 1], lanes[k], lanes[k + 1], lanes[k]);
      }
      from = to;
    }
    return { p, sides };
  };

  const runMeshes: THREE.Mesh[] = [];
  const runForFace = new Map<THREE.Mesh, RunPick[]>();
  const byDifficulty = new Map<string, number[]>();
  data.runs.forEach((r, i) => {
    const d = difficultyOf(r.difficulty);
    if (!byDifficulty.has(d)) byDifficulty.set(d, []);
    byDifficulty.get(d)!.push(i);
  });
  for (const [d, idxs] of byDifficulty) {
    const positions: number[] = [];
    const sides: number[] = [];
    const faces: RunPick[] = [];
    for (const i of idxs) {
      const { p, sides: edge } = ribbon(runPaths[i], RUN_WIDTH, runLift);
      for (const v of p) positions.push(v);
      for (const v of edge) sides.push(v);
      const pick = { index: i, name: data.runs[i].name, difficulty: d };
      for (let t = 0; t < p.length / 9; t++) faces.push(pick);
    }
    const geo = track(new THREE.BufferGeometry());
    geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute("side", new THREE.Float32BufferAttribute(sides, 1));
    const mat = track(
      new THREE.MeshBasicMaterial({ color: DIFFICULTY[d].color, transparent: true, depthWrite: false, opacity: d === "advanced" || d === "expert" ? 0.7 : 0.75, polygonOffset: true, polygonOffsetFactor: -2, side: THREE.DoubleSide }),
    );
    const mesh = new THREE.Mesh(geo, mat);
    mesh.renderOrder = 1;
    root.add(mesh);
    runMeshes.push(mesh);
    runForFace.set(mesh, faces);
  }

  // "My runs": skied runs drawn bright and a little wider on top, everything else faded back
  const highlightMat = track(new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, opacity: 0.95, polygonOffset: true, polygonOffsetFactor: -3, side: THREE.DoubleSide }));
  let highlight: THREE.Mesh | null = null;
  const highlightRuns = (names: Set<string> | null): THREE.Box3 | null => {
    if (highlight) {
      root.remove(highlight);
      highlight.geometry.dispose();
      highlight = null;
    }
    for (const m of runMeshes) {
      const mat = m.material as THREE.MeshBasicMaterial;
      mat.userData.base ??= mat.opacity;
      mat.opacity = names ? 0.12 : mat.userData.base;
    }
    if (!names?.size) return null;
    const positions: number[] = [];
    const sides: number[] = [];
    const colors: number[] = [];
    const col = new THREE.Color();
    data.runs.forEach((r, i) => {
      if (!r.name || !names.has(r.name)) return;
      const { p, sides: edge } = ribbon(runPaths[i], RUN_WIDTH * 1.2, runLift + 0.6);
      for (const v of p) positions.push(v);
      for (const v of edge) sides.push(v);
      col.set(DIFFICULTY[difficultyOf(r.difficulty)].color);
      for (let k = 0; k < p.length / 3; k++) colors.push(col.r, col.g, col.b);
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
    geo.setAttribute("side", new THREE.Float32BufferAttribute(sides, 1));
    highlight = new THREE.Mesh(geo, highlightMat);
    highlight.renderOrder = 2;
    root.add(highlight);
    if (!positions.length) return null;
    geo.computeBoundingBox();
    root.updateMatrixWorld();
    return geo.boundingBox!.clone().applyMatrix4(root.matrixWorld);
  };
  disposables.push({ dispose: () => highlight?.geometry.dispose() });

  // --- trees, kept off the runs. With a satellite forest layer the cut runs are already open ground,
  // so the mask only keeps trees off the drawn ribbons (±15 m); a wide margin wiped out real tree
  // islands between close runs (Deer Valley's Stein's Way / Perseverance). Without one, clear widely.
  const MASK_M = 10;
  const pad = data.forest ? 1 : 4;
  const mCols = Math.ceil(widthM / MASK_M);
  const mRows = Math.ceil(depthM / MASK_M);
  const clear = new Uint8Array(mCols * mRows);
  const mark = (x: number, z: number, r: number) => {
    const cc = Math.floor((x + hw) / MASK_M);
    const rr = Math.floor((z + hd) / MASK_M);
    for (let dr = -r; dr <= r; dr++)
      for (let dc = -r; dc <= r; dc++) {
        const C = cc + dc;
        const R = rr + dr;
        if (C >= 0 && R >= 0 && C < mCols && R < mRows) clear[R * mCols + C] = 1;
      }
  };
  for (const path of runPaths) for (const [x, z] of densify(path, 5)) mark(x, z, pad);
  for (const l of data.lifts) for (const [x, z] of densify(l.coords.map(([lon, lat]) => terrain.toXZ(lon, lat)), 5)) mark(x, z, 1);
  for (const p of data.parks ?? []) for (const [x, z] of densify(p.coords.map(([lon, lat]) => terrain.toXZ(lon, lat)), 5)) mark(x, z, p.kind === "pipe" ? 6 : 4);

  const isClear = (x: number, z: number) =>
    Math.abs(x) < hw - 10 && Math.abs(z) < hd - 10 && !clear[Math.floor((z + hd) / MASK_M) * mCols + Math.floor((x + hw) / MASK_M)] && cliffs.rockFraction(x, z, 5) === 0 && cliffs.rockFraction(x, z, 12) < 0.2; // among scattered rock (Mayflower Bowl), never on it
  const slopeAt = (x: number, z: number) => {
    const dx = (terrain.yAt(x + 20, z) - terrain.yAt(x - 20, z)) / 40;
    const dz = (terrain.yAt(x, z + 20) - terrain.yAt(x, z - 20)) / 40;
    return Math.hypot(dx, dz);
  };
  const forest = data.forest;
  /** Satellite forest layer at a scene position: tree kind and real canopy height (m), or null if open. */
  const forestAt = (x: number, z: number): { kind: TreeKind; h: number } | null => {
    if (!forest) return null;
    const c = Math.floor((x + hw) / forest.cellM);
    const r = Math.floor((z + hd) / forest.cellM);
    if (c < 0 || r < 0 || c >= forest.cols || r >= forest.rows) return null;
    const v = forest.cells[r * forest.cols + c];
    if (v === "0") return null;
    const h = parseInt(forest.heights[r * forest.cols + c], 36) * 2;
    // Gambel oak / maple thin out above ~2,500 m; low deciduous canopy up there is young or stunted
    // aspen (Deer Valley's Mayflower Bowl), so draw it as aspen rather than oak thicket.
    if (v === "3" && terrain.elevationAt(x, z) > SCRUB_MAX_ELE_M) return { kind: "aspen", h: Math.max(h, 8) };
    return { kind: v === "1" ? "pine" : v === "2" ? "aspen" : "scrub", h };
  };
  /** Real canopy height (m) → model scale. */
  const sizeFor = (kind: TreeKind, h: number) => {
    const jitter = 0.75 + rand() * 0.5;
    if (kind === "scrub") return TREE_SCALE * Math.min(1.9, 0.9 + h / 8) * jitter;
    return (TREE_SCALE * Math.min(32, Math.max(9, h)) * jitter) / TREE_H;
  };

  const spots: Record<TreeKind, { x: number; z: number; s: number }[]> = { pine: [], aspen: [], scrub: [] };
  // One tree per STEP×STEP of forest: dense where the budget allows, wider on the giant maps
  // (Park City, Vail) so the tree count, and the frame rate, stays about where Deer Valley's is.
  const treeBudget = opts.mobile ? MOBILE_TREE_BUDGET : TREE_BUDGET;
  const minStep = opts.mobile ? 24 : 14;
  let woodedM2 = 0;
  if (forest) for (const ch of forest.cells) if (ch !== "0") woodedM2 += forest.cellM * forest.cellM;
  const STEP = forest ? Math.max(minStep, Math.sqrt(woodedM2 / treeBudget)) : opts.mobile ? 32 : 20;

  // Latitude + relief-aware natural alpine treeline & organic glade clustering for on-demand global terrain
  // (prevents wall-to-wall tree carpets on low-elevation maritime peaks like Niseko/Tuckerman AND
  // avoids barren valley floors on high-alpine European/Colorado tiles).
  const absLat = Math.abs(terrain.centerLat);
  const relief = Math.max(200, terrain.maxEle - terrain.minEle);
  const climaticTreeline = Math.max(1350, Math.min(3450, 3550 - Math.max(0, absLat - 34) * 95));
  const reliefTreeline = terrain.minEle + relief * 0.64;
  const effectiveTreeline = Math.min(3350, Math.max(Math.min(climaticTreeline, reliefTreeline), terrain.minEle + relief * 0.34));
  const treelineBand = Math.max(180, relief * 0.22);
  const gladeNoise = (x: number, z: number) =>
    0.5 +
    0.28 * Math.sin(x * 0.0032 + 1.1) * Math.cos(z * 0.0029 - 0.7) +
    0.22 * Math.sin((x + z) * 0.0068 - 2.3) * Math.cos((x - z) * 0.0054 + 0.5);

  for (let z = -hd + STEP / 2; z < hd; z += STEP)
    for (let x = -hw + STEP / 2; x < hw; x += STEP) {
      const tx = x + (rand() - 0.5) * STEP;
      const tz = z + (rand() - 0.5) * STEP;
      const sl = slopeAt(tx, tz);
      if (!isClear(tx, tz) || sl > 1.1) continue;
      if (forest) {
        const f = forestAt(tx, tz);
        if (!f || rand() < 0.08) continue;
        spots[f.kind].push({ x: tx, z: tz, s: sizeFor(f.kind, f.h) });
        // aspen grow in clonal groves and oak in thickets: tuck a smaller neighbour in beside them
        if (f.kind !== "pine" && rand() < 0.6) {
          const nx = tx + (rand() - 0.5) * 14;
          const nz = tz + (rand() - 0.5) * 14;
          if (isClear(nx, nz) && forestAt(nx, nz)?.kind === f.kind) spots[f.kind].push({ x: nx, z: nz, s: sizeFor(f.kind, f.h) * 0.8 });
        }
      } else {
        // Organic alpine treeline: dense conifer bands & glades below local treeline, tapering cleanly
        // into open alpine bowls, ridgelines, and steep couloirs (>35°).
        const ele = terrain.elevationAt(tx, tz);
        const above = (ele - (effectiveTreeline - treelineBand)) / treelineBand;
        if (above >= 1) continue;
        const elevFactor = above <= 0 ? 1 : 1 - above * above * (3 - 2 * above);
        const slopeFactor = sl < 0.55 ? 1 : Math.max(0.08, 1 - (sl - 0.55) / 0.45);
        const g = gladeNoise(tx, tz);
        const density = elevFactor * slopeFactor * (0.28 + 0.72 * Math.max(0, Math.min(1, (g - 0.24) / 0.58)));
        if (rand() > density * 0.78) continue;
        const isAspen = ele < effectiveTreeline - treelineBand * 0.45 && g > 0.66 && rand() < 0.28;
        const scale = TREE_SCALE * (0.55 + rand() * 0.5) * (0.75 + 0.25 * elevFactor);
        spots[isAspen ? "aspen" : "pine"].push({ x: tx, z: tz, s: scale });
      }
    }

  // Normalize total procedural tree count on global tiles so huge bboxes never turn into a solid green blob.
  if (!forest) {
    const maxProcedural = opts.mobile ? 12_000 : 40_000;
    const total = spots.pine.length + spots.aspen.length;
    if (total > maxProcedural) {
      const keep = maxProcedural / total;
      spots.pine = spots.pine.filter(() => rand() < keep);
      spots.aspen = spots.aspen.filter(() => rand() < keep);
    }
  }

  const surface = track(createSurface(data, terrain, { relief: images.relief, normals: shape && images.detail ? images.detail.normals : null }, { cliffs, spots, isCut: (x, z) => !!clear[Math.floor((z + hd) / MASK_M) * mCols + Math.floor((x + hw) / MASK_M)] }, shape && !opts.mobile ? 1024 : 640));
  const lit = <T extends THREE.Material>(mat: T, vary = false) => track(alpine(mat, surface.uniforms, { vary }));
  for (const mesh of runMeshes) alpine(mesh.material as THREE.MeshBasicMaterial, surface.uniforms, { ribbon: true });
  alpine(highlightMat, surface.uniforms, { ribbon: true });
  const ground = track(
    createGround(
      data,
      terrain,
      shape,
      { ground: track(groundMaterial(surface.uniforms)), detail: track(groundMaterial(surface.uniforms, true)) },
      { stride: terrainStride, levels: opts.mobile ? MOBILE_LEVELS : DESKTOP_LEVELS },
    ),
  );
  const { surfaceMesh } = ground;
  root.add(ground.group);

  const treeMat = lit(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), true);
  const treeGeos: Record<TreeKind, [THREE.BufferGeometry, THREE.BufferGeometry]> = {
    pine: [track(clump((k) => conifer(false, k))), track(clump((k) => conifer(true, k)))],
    aspen: [track(clump(() => winterAspen())), track(clump(() => winterAspen(true)))],
    scrub: [track(scrubThicket()), track(scrubThicket(true))],
  };
  const detail: LodProps[] = [];
  const addDetail = (d: LodProps) => {
    root.add(d.group);
    detail.push(track(d));
  };
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const posVec = new THREE.Vector3();
  const scaleVec = new THREE.Vector3();
  for (const kind of Object.keys(spots) as TreeKind[]) {
    if (!spots[kind].length) continue;
    const placed: PropSpot[] = spots[kind].map((t) => {
      q.setFromAxisAngle(up, rand() * Math.PI * 2);
      posVec.set(t.x, terrain.yAt(t.x, t.z) - 0.6, t.z);
      scaleVec.set(t.s, t.s * (0.9 + rand() * 0.3), t.s);
      return { x: t.x, z: t.z, matrix: new THREE.Matrix4().compose(posVec, q, scaleVec) };
    });
    const [near, far] = treeGeos[kind];
    addDetail(createLodProps(`trees:${kind}`, placed, opts.mobile ? MOBILE_TREE_CHUNK_M : TREE_CHUNK_M, { near, far, material: treeMat, nearM: TREE_NEAR_M[opts.mobile ? "phone" : "computer"][kind], fullM: 1600, minShare: 0.12 }, rand));
  }

  // --- terrain parks (kickers, boxes, rails down the park line) and halfpipes (a U-channel swept down its line)
  const parkFeatures: ParkFeature[] = [];
  if (data.parks?.length) {
    const parkMat = lit(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }));
    const pieces = { kicker: track(kicker()), box: track(parkBox()), rail: track(parkRail()) };
    // what's laid down a park line, and how far apart: spaced so each hit is its own moment in a replay
    // (a real park packs them tighter, but back-to-back tricks get tiring to watch)
    const LINES: Record<ParkLine, { cycle: (keyof typeof pieces)[]; gap: number }> = {
      mixed: { cycle: ["kicker", "rail", "box"], gap: 170 },
      jumps: { cycle: ["kicker"], gap: 230 },
      jibs: { cycle: ["box", "rail"], gap: 140 },
    };
    const q = new THREE.Quaternion();
    const pitchQ = new THREE.Quaternion();
    const yAxis = new THREE.Vector3(0, 1, 0);
    const xAxis = new THREE.Vector3(1, 0, 0);
    for (const park of data.parks) {
      const path = densify(park.coords.map(([lon, lat]) => terrain.toXZ(lon, lat)), 3);
      if (path.length < 2) continue;
      if (park.kind === "pipe") {
        const geo = track(halfpipe(path, terrain));
        const fit = pipeFloor(path, terrain);
        parkFeatures.push({ kind: "pipe", park: park.name, path, floor0: fit.floor0, floorSlope: fit.slope, halfFlat: PIPE.FLAT / 2, radius: PIPE.R });
        const mesh = new THREE.Mesh(geo, parkMat);
        mesh.name = `pipe:${park.name ?? ""}`;
        root.add(mesh);
        continue;
      }
      let dist = 0;
      const { cycle, gap } = LINES[park.line ?? "mixed"];
      let next = 50; // clear of the lift station that often sits at the top of a park
      let k = 0;
      for (let i = 1; i < path.length - 1; i++) {
        const [x0, z0] = path[i - 1];
        const [x1, z1] = path[i];
        dist += Math.hypot(x1 - x0, z1 - z0);
        if (dist < next) continue;
        next += gap;
        const kind = cycle[k++ % cycle.length];
        const [xa, za] = path[Math.max(0, i - 3)];
        const [xb, zb] = path[Math.min(path.length - 1, i + 3)];
        const run = Math.hypot(xb - xa, zb - za) || 1;
        const pitch = Math.atan2(terrain.yAt(xa, za) - terrain.yAt(xb, zb), run); // downhill = forward (+z local)
        q.setFromAxisAngle(yAxis, Math.atan2(xb - xa, zb - za));
        pitchQ.setFromAxisAngle(xAxis, pitch);
        q.multiply(pitchQ);
        const mesh = new THREE.Mesh(pieces[kind], parkMat);
        mesh.position.set(x1, terrain.yAt(x1, z1) - 0.4, z1);
        mesh.quaternion.copy(q);
        mesh.scale.setScalar(PARK_SCALE);
        mesh.name = `park:${kind}`;
        root.add(mesh);
        // the line a skier rides, in world space (root is untransformed)
        mesh.updateMatrix();
        const [a, b] = RIDE_LINE[kind].map(([y, z]) => new THREE.Vector3(0, y, z).applyMatrix4(mesh.matrix));
        parkFeatures.push({ kind, park: park.name, start: { x: a.x, y: a.y, z: a.z }, end: { x: b.x, y: b.y, z: b.z } });
      }
    }
  }

  // --- lifts: straight cables between stations (never dipping into the snow), T-towers,
  // little red cabins/chairs hanging off the cable, chunky red stations at each end.
  const lineMaterials: LineMaterial[] = [];
  const cableMat = track(new LineMaterial({ color: 0x555a66, linewidth: 1.1, worldUnits: false, transparent: true, opacity: 0.8 }));
  lineMaterials.push(cableMat);

  // --- marked hike-to routes (boot packs): dashed amber lines hugging the snow
  if (data.hikes?.length) {
    const hikeMat = track(new LineMaterial({ color: 0xe0a020, linewidth: 2.2, worldUnits: false, dashed: true, dashSize: 16, gapSize: 10, transparent: true, opacity: 0.95 }));
    lineMaterials.push(hikeMat);
    for (const hike of data.hikes) {
      const path = densify(hike.coords.map(([lon, lat]) => terrain.toXZ(lon, lat)), 6);
      if (path.length < 2) continue;
      const g = new LineGeometry();
      g.setPositions(path.flatMap(([x, z]) => [x, terrain.yAt(x, z) + 3, z]));
      const line = new Line2(g, hikeMat);
      line.computeLineDistances();
      line.name = `hike:${hike.name ?? ""}`;
      root.add(line);
      disposables.push({ dispose: () => g.dispose() });
    }
  }
  const towers: { pos: THREE.Vector3; yaw: number }[] = [];
  const cabins: { pos: THREE.Vector3; yaw: number; gondola: boolean }[] = [];
  const stationSpots: { pos: THREE.Vector3; yaw: number; gondola: boolean }[] = [];
  const liftForStation: LiftPick[] = [];
  const liftBaseMap = new Map<string, THREE.Vector3>();
  const cableSegs: number[] = [];
  let hero: { bottom: THREE.Vector3; top: THREE.Vector3; rise: number } | null = null;
  for (const lift of data.lifts) {
    const gondola = lift.type === "gondola" || lift.type === "cable_car" || lift.type === "mixed_lift";
    const ends = lift.coords.map(([lon, lat]) => terrain.toXZ(lon, lat));
    const path = densify(ends, 10);
    const total = path.reduce((acc, p, i) => (i ? acc + Math.hypot(p[0] - path[i - 1][0], p[1] - path[i - 1][1]) : 0), 0) || 1;
    const first = path[0];
    const last = path[path.length - 1];
    const yaw = Math.atan2(last[0] - first[0], last[1] - first[1]);
    const y0 = terrain.yAt(...first) + CABLE_CLEARANCE;
    const y1 = terrain.yAt(...last) + CABLE_CLEARANCE;
    const pts: number[] = [];
    let along = 0;
    let sinceTower = 0;
    let sinceCabin = 0;
    const spacing = gondola ? CABIN_SPACING.gondola : CABIN_SPACING.chair;
    path.forEach(([x, z], i) => {
      if (i) {
        const step = Math.hypot(x - path[i - 1][0], z - path[i - 1][1]);
        along += step;
        sinceTower += step;
        sinceCabin += step;
      }
      const y = Math.max(y0 + ((y1 - y0) * along) / total, terrain.yAt(x, z) + CABLE_CLEARANCE);
      pts.push(x, y, z);
      if (sinceTower >= TOWER_SPACING && along < total - 60) {
        towers.push({ pos: new THREE.Vector3(x, y, z), yaw });
        sinceTower = 0;
      }
      if (sinceCabin >= spacing && along > 30 && along < total - 30) {
        cabins.push({ pos: new THREE.Vector3(x, y, z), yaw, gondola });
        sinceCabin = 0;
      }
    });
    const ya = terrain.yAt(...first);
    const yb = terrain.yAt(...last);
    const [bot, top] = ya < yb ? [first, last] : [last, first];
    if (lift.name && !liftBaseMap.has(lift.name)) {
      liftBaseMap.set(lift.name, new THREE.Vector3(bot[0], Math.min(ya, yb), bot[1]));
    }
    if (!hero || Math.abs(yb - ya) > hero.rise)
      hero = { bottom: new THREE.Vector3(bot[0], Math.min(ya, yb), bot[1]), top: new THREE.Vector3(top[0], Math.max(ya, yb), top[1]), rise: Math.abs(yb - ya) };
    // Batch all lift cables into a single LineSegments2 draw call.
    for (let k = 0; k + 5 < pts.length; k += 3) {
      cableSegs.push(pts[k], pts[k + 1], pts[k + 2], pts[k + 3], pts[k + 4], pts[k + 5]);
    }
    for (const [x, z] of [first, last]) {
      stationSpots.push({ pos: new THREE.Vector3(x, terrain.yAt(x, z), z), yaw, gondola });
      liftForStation.push({ name: lift.name, type: lift.type });
    }
  }
  if (cableSegs.length > 0) {
    const cableGeo = track(new LineSegmentsGeometry());
    cableGeo.setPositions(cableSegs);
    const cables = new LineSegments2(cableGeo, cableMat);
    cables.name = "lift-cables";
    root.add(cables);
  }

  const steel = lit(new THREE.MeshLambertMaterial({ color: "#5d646e", flatShading: true }));
  const red = lit(new THREE.MeshLambertMaterial({ color: LIFT_RED, flatShading: true }));
  const stationMat = lit(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }));
  const yAxis = new THREE.Vector3(0, 1, 0);
  const placeMat = new THREE.Matrix4();
  const placeQuat = new THREE.Quaternion();
  const defaultScale = new THREE.Vector3(1, 1, 1);
  const place = (mesh: THREE.InstancedMesh, i: number, p: THREE.Vector3, yaw: number, scale = defaultScale) => {
    placeQuat.setFromAxisAngle(yAxis, yaw);
    mesh.setMatrixAt(i, placeMat.compose(p, placeQuat, scale));
  };

  // T-tower: a pole (scaled to reach the cable) plus a crossbar across the line of the lift
  const poleGeo = track(new THREE.CylinderGeometry(1.4, 2.2, 1, 5));
  poleGeo.translate(0, 0.5, 0);
  const barGeo = track(new THREE.BoxGeometry(12 * PROP_SCALE, 1.4, 1.4));
  const poles = new THREE.InstancedMesh(poleGeo, steel, towers.length);
  const bars = new THREE.InstancedMesh(barGeo, steel, towers.length);
  const towerPos = new THREE.Vector3();
  const towerScale = new THREE.Vector3(1, 1, 1);
  towers.forEach((t, i) => {
    const ground = terrain.yAt(t.pos.x, t.pos.z);
    towerPos.set(t.pos.x, ground - 1, t.pos.z);
    towerScale.set(1, t.pos.y - ground + 2, 1);
    place(poles, i, towerPos, t.yaw, towerScale);
    towerPos.set(t.pos.x, t.pos.y + 1, t.pos.z);
    place(bars, i, towerPos, t.yaw);
  });

  // Cabins (gondolas) and chairs hang a few meters below the cable
  const S = PROP_SCALE;
  const gondolaGeo = track(mergeGeometries([new THREE.BoxGeometry(4, 4.4, 4.2).translate(0, -6.5, 0), new THREE.CylinderGeometry(0.25, 0.25, 4.5, 4).translate(0, -2.2, 0)]).scale(S, S, S));
  const chairGeo = track(mergeGeometries([new THREE.BoxGeometry(6, 0.8, 2.4).translate(0, -6, 0), new THREE.BoxGeometry(6, 2.4, 0.6).translate(0, -4.8, -1.1), new THREE.CylinderGeometry(0.2, 0.2, 5, 4).translate(0, -2.5, 0)]).scale(S, S, S));
  const gondolaCabins = cabins.filter((c) => c.gondola);
  const chairCabins = cabins.filter((c) => !c.gondola);
  const gondolaMesh = new THREE.InstancedMesh(gondolaGeo, red, gondolaCabins.length);
  const chairMesh = new THREE.InstancedMesh(chairGeo, red, chairCabins.length);
  gondolaCabins.forEach((c, i) => place(gondolaMesh, i, c.pos, c.yaw));
  chairCabins.forEach((c, i) => place(chairMesh, i, c.pos, c.yaw));

  // Stations: timber body under a snowy roof slab
  const stationParts = [
    paint(new THREE.BoxGeometry(18, 11, 26).translate(0, 5.5, 0), STATION_WALL),
    paint(new THREE.BoxGeometry(22, 3, 30).translate(0, 12.5, 0), STATION_ROOF),
  ];
  const stationGeo = track(mergeGeometries(stationParts).scale(S, S, S));
  stationParts.forEach((p) => p.dispose());
  const stations = new THREE.InstancedMesh(stationGeo, stationMat, stationSpots.length);
  const gondolaStationScale = new THREE.Vector3(1.3, 1.3, 1.3);
  stationSpots.forEach((st, i) => place(stations, i, st.pos, st.yaw, st.gondola ? gondolaStationScale : defaultScale));
  root.add(poles, bars, gondolaMesh, chairMesh, stations);
  disposables.push({ dispose: () => [poles, bars, gondolaMesh, chairMesh, stations].forEach((x) => x.dispose()) });

  const peaks = data.peaks.map((p) => {
    const [x, z] = terrain.toXZ(p.coord[0], p.coord[1]);
    return { name: p.name, ele: p.ele, position: new THREE.Vector3(x, terrain.yAt(x, z), z) };
  });

  const baseView = hero ? liftBaseView(terrain, hero) : null;
  const landmarkViews = (data.landmarks ?? []).map((l) => {
    const [x, z] = terrain.toXZ(l.coord[0], l.coord[1]);
    return { name: l.name, kind: l.kind, ...viewAt(terrain, x, z, l.kind === "pipe" || l.kind === "park" ? 240 : 700) };
  });
  const lines = skiLines(data, terrain, runPaths);
  const homeDirection = facing(terrain, runPaths);
  // from the plain grid, like the run stats everywhere else in the app
  const gridTerrain = shape ? createTerrain(data) : terrain;
  const runStats = runPaths.map((p) => analyzePolylineTerrain(p, gridTerrain));
  const setTerrainLayer = (layer: TerrainLayer) => {
    surface.uniforms.uLayerMode.value = layer === "slope" ? 1 : layer === "aspect" ? 2 : 0;
  };

  return {
    terrain,
    homeDirection,
    landmarkViews,
    lines,
    root,
    surface,
    updateDetail: (camera) => {
      ground.update(camera);
      detail.forEach((d) => d.update(camera));
    },
    surfaceMesh,
    setTerrainLayer,
    runStats,
    baseView,
    runGroup: runMeshes,
    highlightRuns,
    runMeshes,
    runForFace,
    stations,
    liftForStation,
    liftBases: [...liftBaseMap.entries()].map(([name, position]) => ({ name, position })),
    lineMaterials,
    peaks,
    parkFeatures,
    runRibbon: (i) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(ribbon(runPaths[i], RUN_WIDTH * 1.6, runLift + 1).p, 3));
      return g;
    },
    dispose: () => disposables.forEach((d) => d.dispose()),
  };
}
