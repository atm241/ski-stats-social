export const COMPASS_8 = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"] as const;
export type Compass8 = (typeof COMPASS_8)[number];

export type DangerLevel = -1 | 1 | 2 | 3 | 4 | 5;

export interface DangerMeta {
  level: DangerLevel;
  label: string;
  color: string;
  textColor: string;
  short: string;
}

/** Official North American Public Avalanche Danger Scale colors & labels. */
export const DANGER_META: Record<DangerLevel, DangerMeta> = {
  [-1]: { level: -1, label: "No Rating", color: "#475569", textColor: "#cbd5e1", short: "Off-season / no active rating" },
  1: { level: 1, label: "Low", color: "#4caf50", textColor: "#052e16", short: "Generally safe avalanche conditions" },
  2: { level: 2, label: "Moderate", color: "#facc15", textColor: "#422006", short: "Heightened conditions on specific terrain" },
  3: { level: 3, label: "Considerable", color: "#f97316", textColor: "#431407", short: "Dangerous avalanche conditions" },
  4: { level: 4, label: "High", color: "#ef4444", textColor: "#ffffff", short: "Very dangerous avalanche conditions" },
  5: { level: 5, label: "Extreme", color: "#18181b", textColor: "#f87171", short: "Avoid all avalanche terrain" },
};

/** Ratings by elevation band, exactly as the center publishes them (-1 where a band is unrated). */
export interface ElevationRatings {
  alpine: DangerLevel;
  treeline: DangerLevel;
  belowTreeline: DangerLevel;
}

export interface AvalancheBulletin {
  zoneName: string;
  centerName: string;
  centerId: string;
  state: string | null;
  dangerLevel: DangerLevel;
  travelAdvice: string;
  link: string | null;
  startDate: string | null;
  endDate: string | null;
  offSeason: boolean;
  /**
   * Null when the center only gives one rating for the whole region. Never estimate these: people
   * choose terrain from them.
   */
  elevationRatings: ElevationRatings | null;
  /** Provider attribution shown in the footer (e.g. "NAC / avalanche.org", "Avalanche Canada", "SLF (CC BY 4.0)") */
  sourceLabel?: string;
}

const DANGER_NAME_MAP: Record<string, DangerLevel> = {
  low: 1,
  moderate: 2,
  considerable: 3,
  high: 4,
  very_high: 5,
  extreme: 5,
  no_rating: -1,
  no_snow: -1,
};

export function dangerFromString(raw: unknown): DangerLevel {
  if (typeof raw === "number") return clampDanger(raw);
  if (typeof raw !== "string") return -1;
  const key = raw.trim().toLowerCase().replace(/[\s-]+/g, "_");
  if (key in DANGER_NAME_MAP) return DANGER_NAME_MAP[key];
  const parsed = Number(key);
  return Number.isFinite(parsed) ? clampDanger(parsed) : -1;
}

const stripHtml = (s?: string) => (s ? s.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim() : "");

/** Parses an Avalanche Canada `/forecasts/en/products/point` JSON response into an AvalancheBulletin. */
export function parseAvCanPoint(json: unknown): AvalancheBulletin | null {
  if (!json || typeof json !== "object") return null;
  const root = json as {
    area?: { name?: string };
    report?: {
      title?: string;
      highlights?: string;
      summary?: string;
      dateIssued?: string;
      validUntil?: string;
      dangerRatings?: {
        ratings?: {
          alp?: { rating?: { value?: string } };
          tln?: { rating?: { value?: string } };
          btl?: { rating?: { value?: string } };
        };
      }[];
    };
    url?: string;
  };
  const report = root.report;
  if (!report) return null;

  const firstDay = report.dangerRatings?.[0]?.ratings;
  const alp = dangerFromString(firstDay?.alp?.rating?.value);
  const tln = dangerFromString(firstDay?.tln?.rating?.value);
  const btl = dangerFromString(firstDay?.btl?.rating?.value);
  const maxLvl = Math.max(alp, tln, btl) as DangerLevel;
  const dangerLevel = maxLvl >= 1 ? maxLvl : -1;

  const travelAdvice =
    stripHtml(report.highlights) ||
    stripHtml(report.summary) ||
    "Check the full Avalanche Canada bulletin before entering backcountry terrain.";

  return {
    zoneName: report.title?.trim() || root.area?.name?.trim() || "Canada Forecast Region",
    centerName: "Avalanche Canada",
    centerId: "AVCAN",
    state: "CA",
    dangerLevel,
    travelAdvice: travelAdvice.slice(0, 320),
    link: typeof root.url === "string" && /^https?:\/\//i.test(root.url) ? root.url : "https://avalanche.ca",
    startDate: report.dateIssued ?? null,
    endDate: report.validUntil ?? null,
    offSeason: dangerLevel < 1,
    elevationRatings: dangerLevel >= 1 ? { alpine: alp, treeline: tln, belowTreeline: btl } : null,
    sourceLabel: "Avalanche Canada",
  };
}

/**
 * Finds the Swiss SLF forecast for a point in the CAAML v6 GeoJSON feed, which has one feature per warning
 * region. Ratings differ between regions, so a point outside them all gets null, not a neighbour's.
 */
export function parseSlfGeoJson(json: unknown, lat: number, lon: number): AvalancheBulletin | null {
  const features = (json as { features?: unknown } | null)?.features;
  if (!Array.isArray(features)) return null;

  type SlfFeature = {
    geometry?: { type: string; coordinates: unknown } | null;
    properties?: {
      validTime?: { startTime?: string; endTime?: string };
      regions?: { regionID?: string; name?: string }[];
      dangerRatings?: { mainValue?: string }[];
      highlights?: string;
      avalancheActivity?: { highlights?: string; comment?: string };
      snowpackStructure?: { comment?: string };
    };
  };
  const hit = (features as SlfFeature[]).find((f) => pointInGeoJsonGeometry(lon, lat, f.geometry))?.properties;
  if (!hit) return null;

  const dangerLevel = (hit.dangerRatings ?? [])
    .map((r) => dangerFromString(r.mainValue))
    .reduce<DangerLevel>((max, v) => (v > max ? v : max), -1);
  const travelAdvice =
    stripHtml(hit.highlights) ||
    stripHtml(hit.avalancheActivity?.highlights) ||
    stripHtml(hit.avalancheActivity?.comment) ||
    stripHtml(hit.snowpackStructure?.comment) ||
    "Check the full SLF avalanche bulletin before touring.";

  return {
    zoneName: hit.regions?.[0]?.name?.trim() || "Swiss forecast region",
    centerName: "SLF Switzerland",
    centerId: "SLF",
    state: "EU",
    dangerLevel,
    travelAdvice: travelAdvice.slice(0, 320),
    link: "https://www.slf.ch/en/avalanche-bulletin-and-snow-situation.html",
    startDate: hit.validTime?.startTime ?? null,
    endDate: hit.validTime?.endTime ?? null,
    offSeason: dangerLevel < 1,
    elevationRatings: null,
    sourceLabel: "SLF (CC BY 4.0)",
  };
}

/** Parses a Norway NVE / Varsom `AvalancheWarningByCoordinates/Simple` JSON array. */
export function parseVarsomWarning(json: unknown): AvalancheBulletin | null {
  if (!Array.isArray(json) || !json.length) return null;
  const w = json[0] as {
    RegionName?: string;
    DangerLevel?: string | number;
    MainText?: string;
    ValidFrom?: string;
    ValidTo?: string;
  };
  if (!w || typeof w !== "object") return null;
  const dangerLevel = dangerFromString(w.DangerLevel);
  const travelAdvice =
    (typeof w.MainText === "string" && w.MainText.trim()) ||
    "Check Varsom.no for the full Norwegian avalanche warning before touring.";

  return {
    zoneName: w.RegionName?.trim() || "Norway Forecast Region",
    centerName: "NVE / Varsom",
    centerId: "VARSOM",
    state: "NO",
    dangerLevel,
    travelAdvice: travelAdvice.slice(0, 320),
    link: "https://www.varsom.no/en/avalanche-bulletins/",
    startDate: w.ValidFrom ?? null,
    endDate: w.ValidTo ?? null,
    offSeason: dangerLevel < 1,
    elevationRatings: null,
    sourceLabel: "NVE / Varsom (NLOD)",
  };
}

export function clampDanger(n: number): DangerLevel {
  if (!Number.isFinite(n) || n < 1) return -1;
  if (n >= 5) return 5;
  return Math.round(n) as DangerLevel;
}

/** Ray-casting point-in-polygon ring check (`ring` = `[lon, lat][]`). */
export function pointInRing(lon: number, lat: number, ring: number[][]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0];
    const yi = ring[i][1];
    const xj = ring[j][0];
    const yj = ring[j][1];
    const hit = yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi || 1e-12) + xi;
    if (hit) inside = !inside;
  }
  return inside;
}

export function pointInPolygon(lon: number, lat: number, rings: number[][][]): boolean {
  if (!rings.length || !pointInRing(lon, lat, rings[0])) return false;
  for (let i = 1; i < rings.length; i++) {
    if (pointInRing(lon, lat, rings[i])) return false; // inside a hole
  }
  return true;
}

export function pointInGeoJsonGeometry(
  lon: number,
  lat: number,
  geom: { type: string; coordinates: unknown } | null | undefined,
): boolean {
  if (!geom || !Array.isArray(geom.coordinates)) return false;
  if (geom.type === "Polygon") {
    return pointInPolygon(lon, lat, geom.coordinates as number[][][]);
  }
  if (geom.type === "MultiPolygon") {
    for (const poly of geom.coordinates as number[][][][]) {
      if (pointInPolygon(lon, lat, poly)) return true;
    }
  }
  return false;
}

export interface TourRiskAssessment {
  severity: "info" | "low" | "caution" | "high";
  headline: string;
  detail: string;
}

/** Cross-checks a drawn 3D tour route against the live regional avalanche bulletin. */
export function assessTourAvalancheRisk(
  bulletin: AvalancheBulletin | null,
  tour: { aspect: string; maxPitchDeg: number; avyExposurePct: number },
): TourRiskAssessment {
  const avyPct = Math.round(tour.avyExposurePct * 100);
  if (!bulletin || bulletin.offSeason || bulletin.dangerLevel < 1) {
    return {
      severity: avyPct >= 35 ? "caution" : "info",
      headline: avyPct >= 35 ? `${avyPct}% prime avalanche slope angles (27–45°)` : "No active regional avalanche rating",
      detail:
        avyPct >= 35
          ? `Route reaches ${tour.maxPitchDeg}° on ${tour.aspect}-facing terrain. Check local snowpack observations before heading out.`
          : `Dominant ${tour.aspect} aspect with ${tour.maxPitchDeg}° max pitch. Confirm current local forecast before touring.`,
    };
  }

  const dangerName = DANGER_META[bulletin.dangerLevel].label;

  if ((bulletin.dangerLevel >= 4 && avyPct >= 10) || (bulletin.dangerLevel >= 3 && avyPct >= 30)) {
    return {
      severity: "high",
      headline: `High exposure: ${dangerName} regional danger`,
      detail: `${avyPct}% of this route crosses 27–45° slopes (max ${tour.maxPitchDeg}°), mostly ${tour.aspect}-facing. ${bulletin.centerName} rates the region ${dangerName}; read the full bulletin for which slopes are most dangerous. Consider slopes under 27°.`,
    };
  }

  if (bulletin.dangerLevel >= 2 && avyPct >= 20) {
    return {
      severity: "caution",
      headline: `Caution: ${dangerName} danger · ${avyPct}% avy-angle terrain`,
      detail: `Route hits ${tour.maxPitchDeg}° on ${tour.aspect} aspects. ${bulletin.centerName} rates the region ${dangerName}. Evaluate wind slabs, test stability, and space out across steeper pitches.`,
    };
  }

  return {
    severity: bulletin.dangerLevel >= 4 ? "caution" : "low",
    headline: `Lower exposure (${dangerName} regional danger)`,
    detail: `Only ${avyPct}% of this tour enters 27–45° terrain (max ${tour.maxPitchDeg}°). Still carry beacon, shovel, probe, and read the full ${bulletin.centerName} bulletin.`,
  };
}
