/**
 * Relief maps for the 3D mountain: per-pixel ground normals and sky visibility, plus the cast shadows
 * of the terrain itself. Pure maths on height grids (row 0 = north edge), shared by the bake script,
 * the viewer's fallback for mountains without a baked image, and tests.
 */

const SKY_DIRS = 12;
/** Distances (m) sampled along each direction when working out how much sky a spot sees. */
const SKY_STEPS = [20, 45, 80, 130, 200, 300, 450, 650, 900];

/**
 * RGBA bytes: r/g = true (unexaggerated) unit normal x/z as 0..255, b = share of open sky, a = 255.
 * Uneven cell sizes are fine; edges clamp. With `part`, only that rectangle is worked out and returned
 * (it can hang over the edges), still seeing the ground all around it.
 */
export function computeRelief(heights: ArrayLike<number>, cols: number, rows: number, cellX: number, cellZ: number, part = { c: 0, r: 0, cols, rows }): Uint8ClampedArray {
  const at = (c: number, r: number) => heights[Math.max(0, Math.min(rows - 1, r)) * cols + Math.max(0, Math.min(cols - 1, c))];
  const out = new Uint8ClampedArray(part.cols * part.rows * 4);
  const probes: { dc: number; dr: number; dist: number }[][] = [];
  for (let d = 0; d < SKY_DIRS; d++) {
    const a = (d / SKY_DIRS) * Math.PI * 2;
    const seen = new Set<string>();
    const line: { dc: number; dr: number; dist: number }[] = [];
    for (const s of SKY_STEPS) {
      const dc = Math.round((Math.cos(a) * s) / cellX);
      const dr = Math.round((Math.sin(a) * s) / cellZ);
      if ((!dc && !dr) || seen.has(`${dc},${dr}`)) continue;
      seen.add(`${dc},${dr}`);
      line.push({ dc, dr, dist: Math.hypot(dc * cellX, dr * cellZ) });
    }
    probes.push(line);
  }
  for (let pr = 0; pr < part.rows; pr++)
    for (let pc = 0; pc < part.cols; pc++) {
      const c = Math.max(0, Math.min(cols - 1, part.c + pc));
      const r = Math.max(0, Math.min(rows - 1, part.r + pr));
      const h = heights[r * cols + c];
      // Sobel gradient: softer than plain differences, so survey noise doesn't sparkle under the light
      const gx = (at(c + 1, r - 1) + 2 * at(c + 1, r) + at(c + 1, r + 1) - at(c - 1, r - 1) - 2 * at(c - 1, r) - at(c - 1, r + 1)) / (8 * cellX);
      const gz = (at(c - 1, r + 1) + 2 * at(c, r + 1) + at(c + 1, r + 1) - at(c - 1, r - 1) - 2 * at(c, r - 1) - at(c + 1, r - 1)) / (8 * cellZ);
      const inv = 1 / Math.sqrt(1 + gx * gx + gz * gz);
      let sky = 0;
      for (const line of probes) {
        let slope = 0;
        for (const p of line) slope = Math.max(slope, (at(c + p.dc, r + p.dr) - h) / p.dist);
        sky += 1 / (1 + slope * slope); // cos² of the horizon angle
      }
      const i = (pr * part.cols + pc) * 4;
      out[i] = (-gx * inv * 0.5 + 0.5) * 255;
      out[i + 1] = (-gz * inv * 0.5 + 0.5) * 255;
      out[i + 2] = (sky / SKY_DIRS) * 255;
      out[i + 3] = 255;
    }
  return out;
}

/**
 * Where ridges block the sun: 255 = fully lit, 0 = in shadow, with a soft edge. One sweep away from
 * the sun carries the shadow line along, so it costs the same whatever the shadow length.
 * `sun` points toward the sun in scene axes (x east, y up, z south); heights are in scene metres.
 */
export function castShadows(heights: ArrayLike<number>, cols: number, rows: number, cellX: number, cellZ: number, sun: readonly [number, number, number], softM = 14): Uint8Array {
  const out = new Uint8Array(cols * rows).fill(255);
  const flat = Math.hypot(sun[0], sun[2]);
  if (flat < 1e-4) return out;
  if (sun[1] <= 0) return out.fill(0);
  // step one cell along the axis the sun mostly comes from, a fraction of a cell along the other
  const sx = sun[0] / cellX;
  const sz = sun[2] / cellZ;
  const alongX = Math.abs(sx) >= Math.abs(sz);
  const major = alongX ? Math.sign(sx) : Math.sign(sz);
  const minor = alongX ? sz / Math.abs(sx) : sx / Math.abs(sz);
  const stepM = Math.hypot(alongX ? cellX : minor * cellX, alongX ? minor * cellZ : cellZ);
  const drop = (stepM * sun[1]) / flat;
  const nMajor = alongX ? cols : rows;
  const nMinor = alongX ? rows : cols;
  const idx = (a: number, b: number) => (alongX ? b * cols + a : a * cols + b);
  let prev = new Float32Array(nMinor);
  let cur = new Float32Array(nMinor);
  for (let k = 0; k < nMajor; k++) {
    const a = major > 0 ? nMajor - 1 - k : k;
    for (let b = 0; b < nMinor; b++) {
      const h = heights[idx(a, b)];
      let line = h;
      if (k > 0) {
        const f = Math.max(0, Math.min(nMinor - 1, b + minor));
        const b0 = Math.min(nMinor - 2, Math.floor(f));
        const t = f - b0;
        line = (nMinor > 1 ? prev[b0] * (1 - t) + prev[b0 + 1] * t : prev[0]) - drop;
      }
      out[idx(a, b)] = Math.round(255 * Math.max(0, Math.min(1, 1 - (line - h) / softM)));
      cur[b] = Math.max(h, line);
    }
    [prev, cur] = [cur, prev];
  }
  return out;
}
