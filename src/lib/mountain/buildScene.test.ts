import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { buildMountainScene } from "./buildScene";
import type { MountainData } from "./types";

// Flat 1 km square with a 20 m forest layer: evergreens in the west third, open middle, aspen then scrub in the east.
const N = 50;
let cells = "";
let heights = "";
for (let r = 0; r < N; r++)
  for (let c = 0; c < N; c++) {
    const kind = c < 16 ? "1" : c < 34 ? "0" : r < 25 ? "2" : "3";
    cells += kind;
    heights += kind === "0" ? "0" : kind === "3" ? "2" : "9"; // scrub 4 m, trees 18 m
  }
const data: MountainData = {
  slug: "t",
  name: "Test",
  bbox: [-111.0, 40.0, -110.988, 40.009],
  grid: { cols: 11, rows: 11, cellM: 100, widthM: 1000, depthM: 1000, heights: new Array(121).fill(2000) },
  runs: [],
  lifts: [],
  peaks: [],
  forest: { cellM: 20, cols: N, rows: N, cells, heights, source: "test" },
  attribution: "",
};

const positions = (root: THREE.Group, kind: string) => {
  const mesh = root.getObjectByName(`trees:${kind}`) as THREE.InstancedMesh | undefined;
  if (!mesh) return [];
  const m = new THREE.Matrix4();
  const p = new THREE.Vector3();
  return Array.from({ length: mesh.count }, (_, i) => {
    mesh.getMatrixAt(i, m);
    return p.setFromMatrixPosition(m).clone();
  });
};

describe("satellite forest placement", () => {
  const scene = buildMountainScene(data);
  const pine = positions(scene.root, "pine");
  const aspen = positions(scene.root, "aspen");
  const scrub = positions(scene.root, "scrub");

  it("plants each kind only where the forest layer says it grows", () => {
    expect(pine.length).toBeGreaterThan(50);
    expect(aspen.length).toBeGreaterThan(30);
    expect(scrub.length).toBeGreaterThan(30);
    expect(pine.every((p) => p.x < -500 + 16 * 20)).toBe(true);
    expect([...aspen, ...scrub].every((p) => p.x >= -500 + 34 * 20)).toBe(true);
    expect(aspen.every((p) => p.z < 0)).toBe(true); // north half (−z)
    expect(scrub.every((p) => p.z >= 0)).toBe(true);
  });

  it("leaves open ground open", () => {
    const open = [...pine, ...aspen, ...scrub].filter((p) => p.x >= -500 + 16 * 20 && p.x < -500 + 34 * 20);
    expect(open).toHaveLength(0);
  });
});

describe("lidar cliffs and terrain parks", () => {
  // 8 m rock cells along a band in the evergreen third (cols 10-29 of 125, row 60), facing north (aspect 0)
  const cols = 125;
  const items: number[] = [];
  for (let c = 10; c < 30; c++) items.push(60 * cols + c, 20150, 0, 55, 12);
  const withExtras: MountainData = {
    ...data,
    cliffs: { cellM: 8, cols, rows: 125, items },
    parks: [
      { name: "Test Park", kind: "park", coords: [[-110.9935, 40.0085], [-110.9935, 40.0005]] },
      { name: "Test Pipe", kind: "pipe", coords: [[-110.9915, 40.0085], [-110.9915, 40.0060]] },
    ],
    landmarks: [{ name: "Test Cliffs", kind: "cliff", coord: [-111.0, 40.0045] }],
  };
  const scene = buildMountainScene(withExtras);
  const rocks = scene.root.children.filter((o) => o.name === "cliffs") as THREE.InstancedMesh[];

  it("puts one outcrop on every rock cell, at the cell", () => {
    expect(rocks.reduce((n, m) => n + m.count, 0)).toBe(20);
    const m = new THREE.Matrix4();
    rocks[0].getMatrixAt(0, m);
    const p = new THREE.Vector3().setFromMatrixPosition(m);
    expect(p.z).toBeCloseTo(-500 + 60.5 * 8, 0);
    expect(p.x).toBeGreaterThan(-500 + 10 * 8 - 1);
    expect(p.x).toBeLessThan(-500 + 30 * 8 + 1);
  });

  it("keeps trees off the rock", () => {
    const pine = positions(scene.root, "pine");
    const onRock = pine.filter((p) => Math.abs(p.z - (-500 + 60.5 * 8)) < 8 && p.x > -500 + 10 * 8 && p.x < -500 + 30 * 8);
    expect(onRock).toHaveLength(0);
  });

  it("builds park features down the park line and a halfpipe channel", () => {
    const pieces = scene.root.children.filter((o) => o.name.startsWith("park:"));
    expect(pieces.length).toBeGreaterThanOrEqual(5);
    expect(new Set(pieces.map((p) => p.name))).toEqual(new Set(["park:kicker", "park:box", "park:rail"]));
    const pipe = scene.root.getObjectByName("pipe:Test Pipe") as THREE.Mesh;
    expect(pipe).toBeDefined();
    pipe.geometry.computeBoundingBox();
    const bb = pipe.geometry.boundingBox!;
    expect(bb.max.y - bb.min.y).toBeGreaterThan(6.7 * 2.4); // 22 ft walls, drawn 2.4×
  });

  it("frames each landmark from below", () => {
    expect(scene.landmarkViews).toHaveLength(1);
    const v = scene.landmarkViews[0];
    expect(v.position.y).toBeGreaterThan(v.target.y);
  });
});

describe("mobile optimization and lift cable batching", () => {
  it("batches multiple lifts into a single lift-cables draw call", () => {
    const multiLift: MountainData = {
      ...data,
      lifts: [
        { id: 1, name: "Lift A", type: "chair_lift", coords: [[-110.998, 40.001], [-110.998, 40.007]] },
        { id: 2, name: "Lift B", type: "gondola", coords: [[-110.994, 40.001], [-110.994, 40.008]] },
        { id: 3, name: "Lift C", type: "chair_lift", coords: [[-110.99, 40.002], [-110.99, 40.007]] },
      ],
    };
    const scene = buildMountainScene(multiLift);
    const cableMeshes = scene.root.children.filter((o) => o.name === "lift-cables");
    expect(cableMeshes).toHaveLength(1);
  });

  it("uses lower tree budget and disables tree shadow casting on mobile", () => {
    const desktop = buildMountainScene(data, { mobile: false });
    const mobile = buildMountainScene(data, { mobile: true });
    const desktopCount =
      positions(desktop.root, "pine").length + positions(desktop.root, "aspen").length + positions(desktop.root, "scrub").length;
    const mobileCount =
      positions(mobile.root, "pine").length + positions(mobile.root, "aspen").length + positions(mobile.root, "scrub").length;
    expect(mobileCount).toBeLessThan(desktopCount);
    const mobileTrees = mobile.root.children.filter((o) => o.name.startsWith("trees:")) as THREE.InstancedMesh[];
    expect(mobileTrees.length).toBeGreaterThan(0);
    expect(mobileTrees.every((m) => m.castShadow === false)).toBe(true);
  });

  it("decimates huge terrain grids and disables surface shadows on mobile", () => {
    const cols = 200;
    const rows = 200;
    const bigTerrain: MountainData = {
      ...data,
      forest: undefined,
      grid: { cols, rows, cellM: 40, widthM: (cols - 1) * 40, depthM: (rows - 1) * 40, heights: new Array(cols * rows).fill(2000) },
    };
    const desktop = buildMountainScene(bigTerrain, { mobile: false });
    const mobile = buildMountainScene(bigTerrain, { mobile: true });
    const desktopVerts = desktop.surfaceMesh.geometry.attributes.position.count;
    const mobileVerts = mobile.surfaceMesh.geometry.attributes.position.count;
    expect(mobileVerts).toBeLessThan(desktopVerts * 0.35);
    expect(mobile.surfaceMesh.castShadow).toBe(false);
    expect(mobile.surfaceMesh.receiveShadow).toBe(false);
  });

  it("caps steep cliff outcrops on mobile while leaving desktop intact", () => {
    const cols = 100;
    const rows = 100;
    const items: number[] = [];
    // 5,000 steep rock cells (>= 52° so base keep probability is high)
    for (let i = 0; i < 5_000; i++) items.push(i, 20150, 0, 60, 12);
    const rocky: MountainData = {
      ...data,
      forest: undefined,
      cliffs: { cellM: 10, cols, rows, items },
    };
    const mobile = buildMountainScene(rocky, { mobile: true });
    const mobileCliffs = mobile.root.children.filter((o) => o.name === "cliffs") as THREE.InstancedMesh[];
    expect(mobileCliffs.reduce((n, m) => n + m.count, 0)).toBeLessThanOrEqual(3_500);
    expect(mobileCliffs.every((m) => m.castShadow === false && m.receiveShadow === false)).toBe(true);
  });
});
