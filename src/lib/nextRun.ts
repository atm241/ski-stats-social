import type { LiftWaitSummary } from "./liftWaits";
import { waitForHour } from "./liftWaits";
import { analyzePolylineTerrain, sunExposureForAspect, type AspectCompass } from "./mountain/solar";
import { createTerrain, densify } from "./mountain/terrain";
import type { MountainData } from "./mountain/types";

export interface NextRunCandidate {
  name: string;
  difficulty: string;
  verticalDropM: number;
  maxPitchDeg: number;
  avgPitchDeg: number;
  aspect: AspectCompass;
  flatPct: number;
  servingLift: string | null;
  waitByHour: Record<number, number>; // hour -> median waitS
  allDayWaitS: number | null;
  unskied: boolean;
}

export interface NextRunPrefs {
  hour: number;
  noFlats?: boolean;
  snowStyle?: "cold" | "sunny";
  unskiedOnly?: boolean;
}

export interface NextRunRecommendation extends NextRunCandidate {
  waitS: number | null;
  score: number;
  reasons: string[];
}

/**
 * Precomputes lightweight candidate metadata for named runs on a mountain (on the server),
 * pairing each run with its nearest serving lift's wait profile and LiDAR pitch/flatness stats.
 */
export function buildNextRunCandidates(
  mountain: MountainData,
  liftWaits: LiftWaitSummary[],
  skiedRuns: ReadonlySet<string>,
): NextRunCandidate[] {
  const terrain = createTerrain(mountain);
  const waitMap = new Map(liftWaits.map((w) => [w.lift, w]));

  // Locate each named lift's top terminal (highest elevation endpoint)
  const liftTops: { name: string; x: number; z: number }[] = [];
  for (const l of mountain.lifts) {
    if (!l.name || l.coords.length < 2) continue;
    const a = terrain.toXZ(l.coords[0][0], l.coords[0][1]);
    const b = terrain.toXZ(l.coords[l.coords.length - 1][0], l.coords[l.coords.length - 1][1]);
    const top = terrain.elevationAt(a[0], a[1]) >= terrain.elevationAt(b[0], b[1]) ? a : b;
    liftTops.push({ name: l.name, x: top[0], z: top[1] });
  }

  // Group multi-segment runs by name, picking the longest segment for terrain stats
  const byName = new Map<string, { difficulty: string; path: [number, number][]; len: number }>();
  for (const r of mountain.runs) {
    if (!r.name || r.coords.length < 2) continue;
    const raw = r.coords.map(([lon, lat]) => terrain.toXZ(lon, lat));
    const path = densify(raw, 20);
    let len = 0;
    for (let i = 1; i < path.length; i++) len += Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]);
    const prev = byName.get(r.name);
    if (!prev || len > prev.len) byName.set(r.name, { difficulty: r.difficulty ?? "unknown", path, len });
  }

  const out: NextRunCandidate[] = [];
  for (const [name, info] of byName) {
    const stats = analyzePolylineTerrain(info.path, terrain);
    if (stats.verticalDropM < 60) continue;

    // Run start = higher endpoint
    const first = info.path[0];
    const last = info.path[info.path.length - 1];
    const start = terrain.elevationAt(first[0], first[1]) >= terrain.elevationAt(last[0], last[1]) ? first : last;

    let nearestLift: string | null = null;
    let bestDist = 550;
    for (const lt of liftTops) {
      const d = Math.hypot(lt.x - start[0], lt.z - start[1]);
      if (d < bestDist) {
        bestDist = d;
        nearestLift = lt.name;
      }
    }

    const summary = nearestLift ? waitMap.get(nearestLift) : undefined;
    const waitByHour: Record<number, number> = {};
    if (summary) {
      for (let h = 9; h <= 15; h++) {
        const w = waitForHour(summary, h, "all");
        if (w) waitByHour[h] = w.medianS;
      }
    }
    const allDay = summary ? waitForHour(summary, null, "all") : null;

    out.push({
      name,
      difficulty: info.difficulty,
      verticalDropM: stats.verticalDropM,
      maxPitchDeg: stats.maxPitchDeg,
      avgPitchDeg: stats.avgPitchDeg,
      aspect: stats.aspect,
      flatPct: stats.flatPct,
      servingLift: nearestLift,
      waitByHour,
      allDayWaitS: allDay?.medianS ?? null,
      unskied: !skiedRuns.has(name),
    });
  }
  return out;
}

/** Ranks candidate runs interactively in the browser based on hour, crowd avoidance, sun/snow style, and No-Flats. */
export function rankNextRuns(candidates: readonly NextRunCandidate[], prefs: NextRunPrefs, limit = 6): NextRunRecommendation[] {
  const scored: (NextRunRecommendation & { _raw: number })[] = [];

  for (const c of candidates) {
    if (prefs.unskiedOnly && !c.unskied) continue;
    if (prefs.noFlats && c.flatPct > 0.25) continue;

    const waitS = c.waitByHour[prefs.hour] ?? c.allDayWaitS;
    let score = 20;
    const reasons: string[] = [];

    if (waitS !== null) {
      if (waitS <= 180) {
        score += 24;
        reasons.push(`Short line (~${Math.max(1, Math.round(waitS / 60))}m on ${c.servingLift})`);
      } else if (waitS <= 360) {
        score += 10;
        reasons.push(`Moderate line (~${Math.round(waitS / 60)}m on ${c.servingLift})`);
      } else {
        score -= 16;
      }
    } else if (c.servingLift) {
      score += 6;
    }

    if (c.unskied) {
      score += 18;
      reasons.push("New trail to unlock");
    }

    const sun = sunExposureForAspect(c.aspect, prefs.hour);
    if (prefs.snowStyle === "sunny") {
      if (sun === "sunny") {
        score += 20;
        reasons.push(`Direct sun (${c.aspect}-facing)`);
      }
    } else {
      if (sun === "shaded" || c.aspect === "N" || c.aspect === "NE" || c.aspect === "NW") {
        score += 20;
        reasons.push(`Cold ${c.aspect}-facing snow`);
      }
    }

    if (prefs.noFlats && c.flatPct <= 0.08) {
      score += 8;
      reasons.push("Zero flat cat-tracks");
    }

    // Reward meaningful vertical drop
    score += Math.min(10, Math.round(c.verticalDropM / 60));

    scored.push({ ...c, waitS, score: Math.min(100, Math.max(0, score)), _raw: score, reasons: reasons.slice(0, 3) });
  }

  return scored
    .sort((a, b) => b._raw - a._raw || b.verticalDropM - a.verticalDropM)
    .slice(0, limit)
    .map(({ _raw, ...rest }) => {
      void _raw;
      return rest;
    });
}
