import "server-only";
import {
  buildDangerRose,
  clampDanger,
  parseAvCanPoint,
  parseCaamlV6Bulletin,
  parseVarsomWarning,
  pointInGeoJsonGeometry,
  type AvalancheBulletin,
} from "./avalancheShared";

interface NacFeature {
  geometry?: { type: string; coordinates: unknown } | null;
  properties?: {
    name?: string;
    center?: string;
    center_id?: string;
    state?: string;
    danger_level?: number;
    travel_advice?: string;
    link?: string;
    start_date?: string;
    end_date?: string;
    off_season?: boolean;
  };
}

interface NacMapLayer {
  features?: NacFeature[];
}

const NAC_URL = "https://api.avalanche.org/v2/public/products/map-layer";
const AVCAN_POINT_URL = "https://avcan-services-api.prod.avalanche.ca/forecasts/en/products/point";
const SLF_CAAML_URL = "https://aws.slf.ch/api/bulletin/caaml/en/json";
const ALBINA_CAAML_URL = "https://static.avalanche.report/bulletins/latest/EUREGIO_en_CAAMLv6.json";
const VARSOM_BASE = "https://api01.nve.no/hydrology/forecast/avalanche/v6.3.2/api/AvalancheWarningByCoordinates/Simple";

const CACHE_TTL_MS = 30 * 60_000;
const FETCH_HEADERS = { Accept: "application/json", "User-Agent": "GaprSkiApp/1.0 (https://gapr.app)" };

let cachedNac: { features: NacFeature[]; at: number } | null = null;
const bulletinCache = new Map<string, { value: AvalancheBulletin | null; at: number }>();

function getCached(key: string): AvalancheBulletin | null | undefined {
  const hit = bulletinCache.get(key);
  if (!hit) return undefined;
  if (Date.now() - hit.at >= CACHE_TTL_MS) {
    bulletinCache.delete(key);
    return undefined;
  }
  return hit.value;
}

function setCached(key: string, value: AvalancheBulletin | null) {
  if (bulletinCache.size >= 64) {
    const oldest = bulletinCache.keys().next().value;
    if (oldest) bulletinCache.delete(oldest);
  }
  bulletinCache.set(key, { value, at: Date.now() });
}

async function fetchJsonSafe(url: string): Promise<unknown | null> {
  try {
    const res = await fetch(url, {
      headers: FETCH_HEADERS,
      signal: AbortSignal.timeout(4000),
      next: { revalidate: 1800 },
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

async function fetchNacMapLayer(): Promise<NacFeature[]> {
  if (cachedNac && Date.now() - cachedNac.at < CACHE_TTL_MS) {
    return cachedNac.features;
  }
  const json = (await fetchJsonSafe(NAC_URL)) as NacMapLayer | null;
  if (!json) return cachedNac?.features ?? [];
  const features = Array.isArray(json.features) ? json.features : [];
  cachedNac = { features, at: Date.now() };
  return features;
}

async function fetchUsBulletin(lat: number, lon: number): Promise<AvalancheBulletin | null> {
  const features = await fetchNacMapLayer();
  if (!features.length) return null;

  const hit = features.find((f) => pointInGeoJsonGeometry(lon, lat, f.geometry));
  if (!hit?.properties) return null;

  const p = hit.properties;
  const dangerLevel = p.off_season ? -1 : clampDanger(Number(p.danger_level ?? -1));
  const travelAdvice =
    typeof p.travel_advice === "string" && p.travel_advice.trim()
      ? p.travel_advice.trim()
      : p.off_season
        ? "Forecast center is currently off-season. Check recent snowpack observations before touring."
        : "Read the full regional avalanche advisory before entering backcountry terrain.";

  return {
    zoneName: p.name?.trim() || "Regional Forecast Zone",
    centerName: p.center?.trim() || "Avalanche Center",
    centerId: p.center_id?.trim() || "NAC",
    state: p.state?.trim() || null,
    dangerLevel,
    travelAdvice,
    link: typeof p.link === "string" && /^https?:\/\//i.test(p.link) ? p.link : null,
    startDate: p.start_date ?? null,
    endDate: p.end_date ?? null,
    offSeason: Boolean(p.off_season) || dangerLevel < 1,
    rose: buildDangerRose(dangerLevel, travelAdvice),
    sourceLabel: "NAC / avalanche.org",
  };
}

async function fetchCanadaBulletin(lat: number, lon: number): Promise<AvalancheBulletin | null> {
  const json = await fetchJsonSafe(`${AVCAN_POINT_URL}?lat=${lat.toFixed(4)}&long=${lon.toFixed(4)}`);
  return parseAvCanPoint(json);
}

async function fetchAlpsBulletin(lat: number, lon: number): Promise<AvalancheBulletin | null> {
  // Switzerland SLF covers ~45.8..47.85N, 5.95..10.5E; ALBINA Euregio covers Tyrol / South Tyrol / Trentino (~45.8..47.7N, 10.1..13.0E)
  const inSwiss = lat >= 45.8 && lat <= 47.85 && lon >= 5.95 && lon <= 10.55;
  if (inSwiss) {
    const json = await fetchJsonSafe(SLF_CAAML_URL);
    const parsed = parseCaamlV6Bulletin(json, {
      centerName: "SLF Switzerland",
      centerId: "SLF",
      sourceLabel: "SLF (CC BY 4.0)",
      fallbackLink: "https://www.slf.ch/en/avalanche-bulletin-and-snow-situation.html",
      regionPrefix: "CH-",
    });
    if (parsed) return parsed;
  }
  const inEuregio = lat >= 45.7 && lat <= 47.75 && lon >= 10.1 && lon <= 13.8;
  if (inEuregio) {
    const json = await fetchJsonSafe(ALBINA_CAAML_URL);
    return parseCaamlV6Bulletin(json, {
      centerName: "EAWS / Avalanche.report",
      centerId: "ALBINA",
      sourceLabel: "EAWS / avalanche.report",
      fallbackLink: "https://avalanche.report/bulletin/latest",
    });
  }
  return null;
}

async function fetchNorwayBulletin(lat: number, lon: number): Promise<AvalancheBulletin | null> {
  const json = await fetchJsonSafe(`${VARSOM_BASE}/${lat.toFixed(4)}/${lon.toFixed(4)}/2`);
  return parseVarsomWarning(json);
}

/**
 * Global $0/mo Official Avalanche Bulletin Router:
 * - United States (USFS / NAC `api.avalanche.org`)
 * - Canada (`avcan-services-api.prod.avalanche.ca`, no key)
 * - European Alps (Switzerland SLF `aws.slf.ch` CC BY 4.0 + Austria/Italy ALBINA `avalanche.report` CAAML v6)
 * - Norway (NVE / Varsom `api01.nve.no` NLOD)
 * Geo-gated so every request only calls the relevant regional provider, cached 30 min.
 */
export async function fetchAvalancheBulletin(lat: number, lon: number): Promise<AvalancheBulletin | null> {
  const cacheKey = `${lat.toFixed(2)},${lon.toFixed(2)}`;
  const cached = getCached(cacheKey);
  if (cached !== undefined) return cached;

  let result: AvalancheBulletin | null = null;

  // 1) North America: US (NAC) first, then Canada (Avalanche Canada) for lat >= 48.2
  if (lat >= 31 && lat <= 72 && lon >= -168 && lon <= -52) {
    result = await fetchUsBulletin(lat, lon);
    if (!result && lat >= 48.2 && lon >= -141 && lon <= -52) {
      result = await fetchCanadaBulletin(lat, lon);
    }
  } else if (lat >= 45.5 && lat <= 47.9 && lon >= 5.8 && lon <= 13.8) {
    // 2) European Alps (SLF Switzerland + ALBINA Tyrol / South Tyrol / Trentino)
    result = await fetchAlpsBulletin(lat, lon);
  } else if (lat >= 57.8 && lat <= 71.5 && lon >= 4.5 && lon <= 31.5) {
    // 3) Norway (NVE / Varsom)
    result = await fetchNorwayBulletin(lat, lon);
  }

  setCached(cacheKey, result);
  return result;
}
