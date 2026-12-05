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

export interface DangerRose {
  upper: Record<Compass8, DangerLevel>;
  middle: Record<Compass8, DangerLevel>;
  lower: Record<Compass8, DangerLevel>;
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
  rose: DangerRose;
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
      problems?: { data?: { aspects?: string[]; elevations?: string[]; type?: { display?: string } } }[];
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

  const stripHtml = (s?: string) => (s ? s.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim() : "");
  const travelAdvice =
    stripHtml(report.highlights) ||
    stripHtml(report.summary) ||
    "Check the full Avalanche Canada bulletin before entering backcountry terrain.";

  // Build aspect/elevation rose using exact AvCan Alpine / Treeline / Below-Treeline ratings + problem aspects
  const problemAspects = new Set<Compass8>();
  for (const p of report.problems ?? []) {
    for (const raw of p.data?.aspects ?? []) {
      const key = raw.trim().toUpperCase() as Compass8;
      if (COMPASS_8.includes(key)) problemAspects.add(key);
    }
  }
  const hasAspects = problemAspects.size > 0 && problemAspects.size < 8;
  const fillBand = (bandLvl: DangerLevel): Record<Compass8, DangerLevel> =>
    Object.fromEntries(
      COMPASS_8.map((c) => {
        if (bandLvl < 1) return [c, -1 as DangerLevel];
        const lvl = hasAspects && !problemAspects.has(c) ? clampDanger(Math.max(1, bandLvl - 1)) : bandLvl;
        return [c, lvl];
      }),
    ) as Record<Compass8, DangerLevel>;

  const rose: DangerRose =
    dangerLevel >= 1
      ? {
          upper: fillBand(alp >= 1 ? alp : dangerLevel),
          middle: fillBand(tln >= 1 ? tln : dangerLevel),
          lower: fillBand(btl >= 1 ? btl : clampDanger(Math.max(1, dangerLevel - 1))),
        }
      : buildDangerRose(-1, travelAdvice);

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
    rose,
    sourceLabel: "Avalanche Canada",
  };
}

/** Parses an EAWS CAAML v6 JSON bulletin feed (ALBINA / avalanche.report or Switzerland SLF). */
export function parseCaamlV6Bulletin(
  json: unknown,
  opts: { centerName: string; centerId: string; sourceLabel: string; fallbackLink: string; regionPrefix?: string },
): AvalancheBulletin | null {
  if (!json || typeof json !== "object") return null;
  const bulletins = (json as { bulletins?: unknown[] }).bulletins;
  if (!Array.isArray(bulletins) || !bulletins.length) return null;

  type CaamlBulletin = {
    validTime?: { startTime?: string; endTime?: string };
    regions?: { regionID?: string; name?: string }[];
    dangerRatings?: { mainValue?: string; elevation?: { lowerBound?: string; upperBound?: string } }[];
    avalancheProblems?: { aspects?: string[]; problemType?: string }[];
    avalancheActivity?: { highlights?: string; comment?: string };
    snowpackStructure?: { comment?: string };
  };

  const list = bulletins as CaamlBulletin[];
  const hit =
    (opts.regionPrefix
      ? list.find((b) => b.regions?.some((r) => r.regionID?.startsWith(opts.regionPrefix!)))
      : undefined) ?? list[0];
  if (!hit) return null;

  const ratings = (hit.dangerRatings ?? []).map((r) => dangerFromString(r.mainValue)).filter((v) => v >= 1);
  const dangerLevel = ratings.length ? (Math.max(...ratings) as DangerLevel) : -1;
  const lowRating = ratings.length ? (Math.min(...ratings) as DangerLevel) : -1;

  const travelAdvice =
    hit.avalancheActivity?.highlights?.trim() ||
    hit.avalancheActivity?.comment?.trim() ||
    hit.snowpackStructure?.comment?.trim() ||
    `Check the official ${opts.centerName} CAAML bulletin before touring.`;

  const problemAspects = new Set<Compass8>();
  for (const p of hit.avalancheProblems ?? []) {
    for (const raw of p.aspects ?? []) {
      const key = raw.trim().toUpperCase() as Compass8;
      if (COMPASS_8.includes(key)) problemAspects.add(key);
    }
  }
  const hasAspects = problemAspects.size > 0 && problemAspects.size < 8;
  const band = (lvl: DangerLevel): Record<Compass8, DangerLevel> =>
    Object.fromEntries(
      COMPASS_8.map((c) => [c, lvl < 1 ? -1 : hasAspects && !problemAspects.has(c) ? clampDanger(Math.max(1, lvl - 1)) : lvl]),
    ) as Record<Compass8, DangerLevel>;

  const rose: DangerRose =
    dangerLevel >= 1
      ? {
          upper: band(dangerLevel),
          middle: band(dangerLevel),
          lower: band(lowRating >= 1 ? lowRating : clampDanger(Math.max(1, dangerLevel - 1))),
        }
      : buildDangerRose(-1, travelAdvice);

  return {
    zoneName: hit.regions?.[0]?.name?.trim() || opts.centerName,
    centerName: opts.centerName,
    centerId: opts.centerId,
    state: "EU",
    dangerLevel,
    travelAdvice: travelAdvice.slice(0, 320),
    link: opts.fallbackLink,
    startDate: hit.validTime?.startTime ?? null,
    endDate: hit.validTime?.endTime ?? null,
    offSeason: dangerLevel < 1,
    rose,
    sourceLabel: opts.sourceLabel,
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
    rose: buildDangerRose(dangerLevel, travelAdvice),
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

const ASPECT_KEYWORDS: Record<Compass8, RegExp> = {
  N: /\b(north|northerly|n-facing|shaded)\b/i,
  NE: /\b(northeast|ne\b|north-east|leeward|wind[- ]?loaded)/i,
  E: /\b(east|easterly|e-facing|leeward|wind[- ]?loaded)/i,
  SE: /\b(southeast|se\b|south-east|solar)\b/i,
  S: /\b(south|southerly|s-facing|solar|wet)\b/i,
  SW: /\b(southwest|sw\b|south-west|solar)\b/i,
  W: /\b(west|westerly|w-facing)\b/i,
  NW: /\b(northwest|nw\b|north-west|shaded)\b/i,
};

/**
 * Derives an aspect × elevation danger rose from the NAC danger level and bulletin travel advice.
 * Upper alpine slopes carry the peak regional rating; lower/sheltered elevations step down when
 * advice doesn't cite all elevations, and specifically called-out aspects stay highlighted.
 */
export function buildDangerRose(dangerLevel: DangerLevel, travelAdvice: string): DangerRose {
  const empty = (): Record<Compass8, DangerLevel> =>
    Object.fromEntries(COMPASS_8.map((c) => [c, -1 as DangerLevel])) as Record<Compass8, DangerLevel>;

  if (dangerLevel < 1) {
    return { upper: empty(), middle: empty(), lower: empty() };
  }

  const mentioned = new Set<Compass8>();
  for (const c of COMPASS_8) {
    if (ASPECT_KEYWORDS[c].test(travelAdvice)) mentioned.add(c);
  }
  const hasSpecific = mentioned.size > 0 && mentioned.size < 8;
  const allElev = /\ball elevations\b/i.test(travelAdvice);

  const upper = empty();
  const middle = empty();
  const lower = empty();

  for (const c of COMPASS_8) {
    const isColdOrLee = c === "N" || c === "NE" || c === "E" || c === "NW";
    const hot = hasSpecific ? mentioned.has(c) : isColdOrLee || dangerLevel >= 3;
    const upperLvl = clampDanger(hot ? dangerLevel : Math.max(1, dangerLevel - 1));
    const midLvl = clampDanger(hot ? dangerLevel : Math.max(1, dangerLevel - 1));
    const lowLvl = clampDanger(allElev ? dangerLevel : Math.max(1, dangerLevel - (hot ? 1 : 2)));
    upper[c] = upperLvl;
    middle[c] = midLvl;
    lower[c] = lowLvl;
  }

  return { upper, middle, lower };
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

  const aspectKey = (COMPASS_8.includes(tour.aspect as Compass8) ? tour.aspect : "N") as Compass8;
  const aspectRating = bulletin.rose.upper[aspectKey];
  const dangerName = DANGER_META[bulletin.dangerLevel].label;

  if ((bulletin.dangerLevel >= 4 && avyPct >= 10) || (bulletin.dangerLevel >= 3 && avyPct >= 30 && aspectRating >= 3)) {
    return {
      severity: "high",
      headline: `High exposure: ${dangerName} danger on ${tour.aspect} terrain`,
      detail: `${avyPct}% of this route crosses 27–45° slopes (max ${tour.maxPitchDeg}°) on ${tour.aspect} aspects rated ${DANGER_META[aspectRating].label} by ${bulletin.centerName}. Consider lower-angle (<27°) ridges or sheltered trees.`,
    };
  }

  if (bulletin.dangerLevel >= 2 && avyPct >= 20) {
    return {
      severity: "caution",
      headline: `Caution: ${dangerName} danger · ${avyPct}% avy-angle terrain`,
      detail: `Route hits ${tour.maxPitchDeg}° on ${tour.aspect} aspects (${bulletin.centerName}). Evaluate wind slabs, test stability, and space out across steeper pitches.`,
    };
  }

  return {
    severity: "low",
    headline: `Lower exposure (${dangerName} regional danger)`,
    detail: `Only ${avyPct}% of this tour enters 27–45° terrain (max ${tour.maxPitchDeg}°). Still carry beacon, shovel, probe, and read the full ${bulletin.centerName} bulletin.`,
  };
}
