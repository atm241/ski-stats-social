import { createTerrain } from "./mountain/terrain";
import type { MountainData } from "./mountain/types";

/**
 * Projects a live skier coordinate onto a 3D mountain's runs & lifts to produce glanceable
 * semantic context ("68% down McConkey's Bowl · ETA base 2m" or "Riding Town Lift · 45%").
 */

export interface SemanticProjection {
  statusText: string;
  trailName: string | null;
  progressPct: number | null;
  etaMin: number | null;
  onLift: boolean;
}

function projectToPolyline(px: number, pz: number, pts: [number, number][]) {
  let bestDist2 = Infinity;
  let bestAlong = 0;
  let total = 0;
  const cum = [0];
  for (let i = 1; i < pts.length; i++) {
    total += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    cum.push(total);
  }
  if (total < 1) return { dist: Infinity, frac: 0, total: 0 };

  for (let i = 1; i < pts.length; i++) {
    const [ax, az] = pts[i - 1];
    const [bx, bz] = pts[i];
    const dx = bx - ax;
    const dz = bz - az;
    const len2 = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / len2));
    const qx = ax + dx * t;
    const qz = az + dz * t;
    const d2 = (px - qx) ** 2 + (pz - qz) ** 2;
    if (d2 < bestDist2) {
      bestDist2 = d2;
      bestAlong = cum[i - 1] + Math.sqrt(len2) * t;
    }
  }
  return { dist: Math.sqrt(bestDist2), frac: bestAlong / total, total };
}

export function projectOnMountain(mountain: MountainData, lat: number, lon: number, speedMps = 0): SemanticProjection {
  const terrain = createTerrain(mountain);
  const [px, pz] = terrain.toXZ(lon, lat);

  // Check named lifts first when very close & moving at chairlift speeds (<= 7.5 m/s)
  let bestLift: { name: string; dist: number; frac: number; total: number } | null = null;
  for (const l of mountain.lifts) {
    if (!l.name || l.coords.length < 2) continue;
    const pts = l.coords.map(([lo, la]) => terrain.toXZ(lo, la));
    const firstEle = terrain.elevationAt(pts[0][0], pts[0][1]);
    const lastEle = terrain.elevationAt(pts[pts.length - 1][0], pts[pts.length - 1][1]);
    // Orient base -> summit
    const oriented = firstEle <= lastEle ? pts : [...pts].reverse();
    const pr = projectToPolyline(px, pz, oriented);
    if (pr.dist < 45 && (!bestLift || pr.dist < bestLift.dist)) {
      bestLift = { name: l.name, dist: pr.dist, frac: pr.frac, total: pr.total };
    }
  }

  if (bestLift && speedMps <= 7.5) {
    const pct = Math.max(1, Math.min(99, Math.round(bestLift.frac * 100)));
    const remM = bestLift.total * (1 - bestLift.frac);
    const etaMin = Math.max(1, Math.round(remM / 4.5 / 60));
    return {
      statusText: `Riding ${bestLift.name} (${pct}%) · ETA top ${etaMin}m`,
      trailName: bestLift.name,
      progressPct: pct,
      etaMin,
      onLift: true,
    };
  }

  // Otherwise project onto closest named ski run (oriented summit -> base)
  let bestRun: { name: string; dist: number; frac: number; total: number } | null = null;
  for (const r of mountain.runs) {
    if (!r.name || r.coords.length < 2) continue;
    const pts = r.coords.map(([lo, la]) => terrain.toXZ(lo, la));
    const firstEle = terrain.elevationAt(pts[0][0], pts[0][1]);
    const lastEle = terrain.elevationAt(pts[pts.length - 1][0], pts[pts.length - 1][1]);
    const oriented = firstEle >= lastEle ? pts : [...pts].reverse();
    const pr = projectToPolyline(px, pz, oriented);
    if (pr.dist < 140 && (!bestRun || pr.dist < bestRun.dist)) {
      bestRun = { name: r.name, dist: pr.dist, frac: pr.frac, total: pr.total };
    }
  }

  if (bestRun) {
    const pct = Math.max(1, Math.min(99, Math.round(bestRun.frac * 100)));
    const remM = bestRun.total * (1 - bestRun.frac);
    const spd = speedMps >= 2.5 ? speedMps : 7.5;
    const etaMin = Math.max(1, Math.round(remM / spd / 60));
    const statusText = pct >= 90 ? `Finishing ${bestRun.name} · ETA base 1m` : `${pct}% down ${bestRun.name} · ETA base ${etaMin}m`;
    return { statusText, trailName: bestRun.name, progressPct: pct, etaMin, onLift: false };
  }

  // Fallback: nearest peak
  let bestPeak: { name: string; dist: number } | null = null;
  for (const p of mountain.peaks) {
    const [kx, kz] = terrain.toXZ(p.coord[0], p.coord[1]);
    const d = Math.hypot(px - kx, pz - kz);
    if (!bestPeak || d < bestPeak.dist) bestPeak = { name: p.name, dist: d };
  }

  return {
    statusText: bestPeak && bestPeak.dist < 1200 ? `Near ${bestPeak.name}` : `On ${mountain.name}`,
    trailName: null,
    progressPct: null,
    etaMin: null,
    onLift: false,
  };
}
