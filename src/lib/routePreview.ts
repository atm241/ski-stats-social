import type { StoredTrack } from "@/lib/analysis/process";
import type { Segment } from "@/lib/analysis/types";

export interface FeedRoutePreview {
  paths: { kind: "run" | "lift" | "skin"; d: string }[];
  start: [number, number] | null;
  summit: [number, number] | null;
  minEleFt: number;
  maxEleFt: number;
  coordLabel: string;
}

type RouteKind = "run" | "lift" | "skin";

const M_TO_FT = 3.28084;
const MAX_POINTS = 180;
const PAD_X = 36;
const PAD_TOP = 28;
const PAD_BOTTOM = 44;

function formatCoord(lat: number, lon: number): string {
  const latH = lat >= 0 ? "N" : "S";
  const lonH = lon >= 0 ? "E" : "W";
  return `${Math.abs(lat).toFixed(2)}°${latH} ${Math.abs(lon).toFixed(2)}°${lonH}`;
}

function classifyTime(tMs: number, segs: Segment[]): "run" | "lift" | "skin" | "drive" | null {
  for (let i = 0; i < segs.length; i++) {
    const s = segs[i];
    if (tMs >= s.startT && tMs <= s.endT) {
      if (s.kind === "run" || s.kind === "lift" || s.kind === "skin" || s.kind === "drive") return s.kind;
      return null;
    }
  }
  return null;
}

interface TaggedPoint {
  lat: number;
  lon: number;
  ele: number;
  kind: RouteKind;
}

/**
 * Builds a compact, cosine-latitude-corrected SVG route preview from stored track + segment JSON
 * so feed cards render real ski tracks instead of decorative placeholder waves.
 */
export function buildRoutePreview(
  trackJson: string | StoredTrack | null | undefined,
  segmentsJson: string | null | undefined,
  width = 600,
  height = 220,
): FeedRoutePreview | null {
  if (!trackJson) return null;

  let parsedTrack: StoredTrack;
  try {
    parsedTrack = typeof trackJson === "string" ? (JSON.parse(trackJson) as StoredTrack) : trackJson;
  } catch {
    return null;
  }
  if (!parsedTrack || !Number.isFinite(parsedTrack.t0) || !Array.isArray(parsedTrack.pts) || parsedTrack.pts.length < 2) {
    return null;
  }

  let segs: Segment[] = [];
  if (segmentsJson) {
    try {
      const parsed = JSON.parse(segmentsJson);
      if (Array.isArray(parsed)) segs = parsed as Segment[];
    } catch {
      segs = [];
    }
  }

  const tagged: TaggedPoint[] = [];
  const fallback: TaggedPoint[] = [];

  for (const p of parsedTrack.pts) {
    if (!Array.isArray(p) || p.length < 4) continue;
    const [dt, lat, lon, ele] = p;
    if (!Number.isFinite(dt) || !Number.isFinite(lat) || !Number.isFinite(lon) || !Number.isFinite(ele)) continue;
    if (Math.abs(lat) > 90 || Math.abs(lon) > 180) continue;

    fallback.push({ lat, lon, ele, kind: "run" });
    if (segs.length > 0) {
      const k = classifyTime(parsedTrack.t0 + dt * 1000, segs);
      if (k === "run" || k === "lift" || k === "skin") {
        tagged.push({ lat, lon, ele, kind: k });
      }
    }
  }

  const source = tagged.length >= 2 ? tagged : fallback;
  if (source.length < 2) return null;

  // Downsample while preserving first and last point so RSC payloads stay compact.
  const sampled: TaggedPoint[] = [];
  const stride = Math.max(1, Math.ceil(source.length / MAX_POINTS));
  for (let i = 0; i < source.length; i += stride) {
    sampled.push(source[i]);
  }
  const lastSrc = source[source.length - 1];
  if (sampled[sampled.length - 1] !== lastSrc) {
    sampled.push(lastSrc);
  }

  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLon = Infinity;
  let maxLon = -Infinity;
  let minEle = Infinity;
  let maxEle = -Infinity;
  let summitIdx = 0;

  for (let i = 0; i < sampled.length; i++) {
    const p = sampled[i];
    if (p.lat < minLat) minLat = p.lat;
    if (p.lat > maxLat) maxLat = p.lat;
    if (p.lon < minLon) minLon = p.lon;
    if (p.lon > maxLon) maxLon = p.lon;
    if (p.ele < minEle) minEle = p.ele;
    if (p.ele > maxEle) {
      maxEle = p.ele;
      summitIdx = i;
    }
  }

  const midLat = (minLat + maxLat) / 2;
  const midLon = (minLon + maxLon) / 2;
  const cosLat = Math.max(0.15, Math.cos((midLat * Math.PI) / 180));

  const spanX = (maxLon - minLon) * cosLat;
  const spanY = maxLat - minLat;
  const innerW = Math.max(1, width - PAD_X * 2);
  const innerH = Math.max(1, height - PAD_TOP - PAD_BOTTOM);

  if (spanX < 1e-6 && spanY < 1e-6) return null;

  const scale = Math.min(
    spanX > 1e-6 ? innerW / spanX : Infinity,
    spanY > 1e-6 ? innerH / spanY : Infinity,
  );

  const drawW = spanX * scale;
  const drawH = spanY * scale;
  const offsetX = PAD_X + (innerW - drawW) / 2;
  const offsetY = PAD_TOP + (innerH - drawH) / 2;

  const project = (p: TaggedPoint): [number, number] => [
    +((p.lon - minLon) * cosLat * scale + offsetX).toFixed(1),
    +((maxLat - p.lat) * scale + offsetY).toFixed(1),
  ];

  // Group consecutive points by segment kind, keeping segment continuity at boundaries.
  const paths: { kind: RouteKind; d: string }[] = [];
  let curKind: RouteKind = sampled[0].kind;
  let curCoords: [number, number][] = [project(sampled[0])];

  for (let i = 1; i < sampled.length; i++) {
    const pt = sampled[i];
    const xy = project(pt);
    if (pt.kind !== curKind) {
      if (curCoords.length >= 2) {
        paths.push({
          kind: curKind,
          d: `M${curCoords[0][0]} ${curCoords[0][1]}${curCoords.slice(1).map((c) => `L${c[0]} ${c[1]}`).join("")}`,
        });
      }
      curKind = pt.kind;
      curCoords = [curCoords[curCoords.length - 1], xy];
    } else {
      curCoords.push(xy);
    }
  }
  if (curCoords.length >= 2) {
    paths.push({
      kind: curKind,
      d: `M${curCoords[0][0]} ${curCoords[0][1]}${curCoords.slice(1).map((c) => `L${c[0]} ${c[1]}`).join("")}`,
    });
  }

  return {
    paths,
    start: project(sampled[0]),
    summit: project(sampled[summitIdx]),
    minEleFt: Math.round(minEle * M_TO_FT),
    maxEleFt: Math.round(maxEle * M_TO_FT),
    coordLabel: formatCoord(midLat, midLon),
  };
}
