import { describe, expect, it } from "vitest";
import type { MountainData } from "@/lib/mountain/types";
import { buildMountainPlaqueStl } from "./stl";

function makeMountain(): MountainData {
  const cols = 12;
  const rows = 10;
  const heights: number[] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const dx = c - cols / 2;
      const dy = r - rows / 2;
      heights.push(2000 + Math.max(0, 600 - (dx * dx + dy * dy) * 20));
    }
  }
  return {
    slug: "plaque-test",
    name: "Plaque Test",
    bbox: [-111.55, 40.58, -111.45, 40.66],
    grid: { cols, rows, cellM: 200, widthM: 2200, depthM: 1800, heights },
    runs: [],
    lifts: [],
    peaks: [],
    attribution: "",
  };
}

function vKey(view: DataView, offset: number): string {
  return `${view.getFloat32(offset, true).toFixed(3)},${view.getFloat32(offset + 4, true).toFixed(3)},${view.getFloat32(offset + 8, true).toFixed(3)}`;
}

describe("buildMountainPlaqueStl", () => {
  it("emits a strictly watertight manifold binary STL with valid unit normals", () => {
    const mountain = makeMountain();
    const res = buildMountainPlaqueStl(mountain, [], { sizeMm: 120, baseMm: 5, reliefMm: 20, maxCells: 12, embossTrack: false });
    expect(res.buffer.byteLength).toBe(84 + res.triangles * 50);

    const view = new DataView(res.buffer);
    expect(view.getUint32(80, true)).toBe(res.triangles);

    const directedEdges = new Map<string, number>();
    let offset = 84;
    for (let t = 0; t < res.triangles; t++) {
      const nx = view.getFloat32(offset, true);
      const ny = view.getFloat32(offset + 4, true);
      const nz = view.getFloat32(offset + 8, true);
      const nLen = Math.hypot(nx, ny, nz);
      expect(Number.isFinite(nLen)).toBe(true);
      expect(nLen).toBeCloseTo(1, 3);

      const v0 = vKey(view, offset + 12);
      const v1 = vKey(view, offset + 24);
      const v2 = vKey(view, offset + 36);
      for (const [a, b] of [[v0, v1], [v1, v2], [v2, v0]]) {
        const key = `${a}->${b}`;
        directedEdges.set(key, (directedEdges.get(key) ?? 0) + 1);
      }
      offset += 50;
    }

    // Strict closed manifold: every directed half-edge appears once and has an exact opposite twin.
    for (const [key, count] of directedEdges) {
      expect(count).toBe(1);
      const [a, b] = key.split("->");
      expect(directedEdges.get(`${b}->${a}`)).toBe(1);
    }
  });

  it("raises terrain relief when embossTrack is enabled", () => {
    const mountain = makeMountain();
    const track: [number, number][] = [
      [-111.52, 40.61],
      [-111.5, 40.62],
      [-111.48, 40.63],
    ];
    const plain = buildMountainPlaqueStl(mountain, [], { sizeMm: 100, baseMm: 5, reliefMm: 20, maxCells: 12, embossTrack: false });
    const embossed = buildMountainPlaqueStl(mountain, track, { sizeMm: 100, baseMm: 5, reliefMm: 20, maxCells: 12, embossTrack: true, ridgeMm: 2 });
    expect(embossed.triangles).toBe(plain.triangles);
    expect(embossed.heightMm).toBeGreaterThan(plain.heightMm);
  });
});
