import * as THREE from "three";

/**
 * Thousands of small props (trees, crags) drawn only as well as you can see them: they're sorted into
 * ground chunks, off-screen chunks are skipped, close ones get the full model, and far ones a simpler
 * model and fewer of them (the ground texture carries the forest from there).
 */

export interface PropSpot {
  x: number;
  z: number;
  matrix: THREE.Matrix4;
}

export interface LodLevels {
  near: THREE.BufferGeometry;
  /** null: not drawn at all past `nearM` */
  far: THREE.BufferGeometry | null;
  material: THREE.Material;
  /** the full model is used up to this distance (m) */
  nearM: number;
  /** every prop is drawn up to this distance, then fewer and fewer */
  fullM: number;
  /** share still drawn however far away */
  minShare: number;
}

/** Share of a chunk's props worth drawing at a distance. */
export const shareAt = (distM: number, fullM: number, minShare: number) => (distM <= fullM ? 1 : Math.max(minShare, (fullM / distM) ** 1.5));

export function createLodProps(name: string, spots: PropSpot[], chunkM: number, lv: LodLevels, rand: () => number) {
  const group = new THREE.Group();
  group.name = name;
  const byChunk = new Map<string, PropSpot[]>();
  for (const s of spots) {
    const key = `${Math.floor(s.x / chunkM)},${Math.floor(s.z / chunkM)}`;
    const list = byChunk.get(key);
    if (list) list.push(s);
    else byChunk.set(key, [s]);
  }
  lv.near.computeBoundingSphere();
  const reach = lv.near.boundingSphere!.center.length() + lv.near.boundingSphere!.radius;
  const chunks: { sphere: THREE.Sphere; near: THREE.InstancedMesh; far: THREE.InstancedMesh | null; total: number }[] = [];
  const at = new THREE.Vector3();
  for (const list of byChunk.values()) {
    // shuffled, so drawing only the first part of the list thins the chunk evenly
    for (let i = list.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [list[i], list[j]] = [list[j], list[i]];
    }
    const box = new THREE.Box3();
    let scale = 0;
    const near = new THREE.InstancedMesh(lv.near, lv.material, list.length);
    list.forEach((s, i) => {
      near.setMatrixAt(i, s.matrix);
      box.expandByPoint(at.setFromMatrixPosition(s.matrix));
      scale = Math.max(scale, s.matrix.getMaxScaleOnAxis());
    });
    const sphere = box.getBoundingSphere(new THREE.Sphere());
    sphere.radius += reach * scale;
    near.boundingSphere = sphere;
    near.name = name;
    group.add(near);
    let far: THREE.InstancedMesh | null = null;
    if (lv.far) {
      far = new THREE.InstancedMesh(lv.far, lv.material, 0);
      far.instanceMatrix = near.instanceMatrix; // one copy of the positions on the GPU
      far.boundingSphere = sphere;
      far.visible = false;
      far.name = `${name}:far`;
      group.add(far);
    }
    chunks.push({ sphere, near, far, total: list.length });
  }
  return {
    group,
    /** Picks each chunk's model and count for this camera position. */
    update(camera: THREE.Vector3) {
      for (const c of chunks) {
        const dist = Math.max(0, camera.distanceTo(c.sphere.center) - c.sphere.radius);
        const close = dist < lv.nearM;
        const count = Math.ceil(c.total * shareAt(dist, lv.fullM, lv.minShare));
        c.near.visible = close;
        c.near.count = count;
        if (c.far) {
          c.far.visible = !close;
          c.far.count = count;
        }
      }
    },
    dispose() {
      for (const c of chunks) {
        c.near.dispose();
        c.far?.dispose();
      }
    },
  };
}
export type LodProps = ReturnType<typeof createLodProps>;
