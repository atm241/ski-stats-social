import type { StoredTrack } from "@/lib/analysis/process";
import type { Segment } from "@/lib/analysis/types";
import { createProjector, pathD } from "./map2d";
import MAPS from "./maps.json";

/** Pictures of the built mountains (scripts/build-maps.ts), and a day's track drawn on one. */
type MapInfo = { bbox: [number, number, number, number]; width: number; height: number };
const maps = MAPS as unknown as Record<string, MapInfo | undefined>;

export const smallMapUrl = (slug: string) => (maps[slug] ? `/maps/small/${slug}.webp` : null);

export interface DayMap {
  /** the mountain's map, placed at 0,0 with this size; null when the resort has no map */
  image: { url: string; width: number; height: number } | null;
  /** SVG viewBox framing the track: [x, y, width, height] */
  view: [number, number, number, number];
  runs: string;
  lifts: string;
}

const ASPECT = 2;
const MAX_POINTS = 400;

/** The day's runs and lifts as SVG paths, framed on its mountain map. Null without enough GPS points. */
export function dayMap(track: StoredTrack, segments: Segment[], slug: string | null): DayMap | null {
  const { pts, t0 } = track;
  if (pts.length < 2) return null;
  const info = slug ? maps[slug] : undefined;

  let bbox = info?.bbox;
  if (!bbox) {
    const lats = pts.map((p) => p[1]);
    const lons = pts.map((p) => p[2]);
    bbox = [Math.min(...lons), Math.min(...lats), Math.max(...lons), Math.max(...lats)];
    if (bbox[0] === bbox[2] || bbox[1] === bbox[3]) return null;
  }
  const proj = createProjector(bbox, info?.width ?? 600);

  const step = Math.max(1, Math.ceil(pts.length / MAX_POINTS));
  const slice = (s: Segment) => {
    const inside = pts.filter((p) => p[0] >= (s.startT - t0) / 1000 && p[0] <= (s.endT - t0) / 1000);
    return inside.filter((_, i) => i % step === 0 || i === inside.length - 1).map((p): [number, number] => [p[2], p[1]]);
  };
  const drawn = segments.filter((s) => s.kind === "run" || s.kind === "lift" || s.kind === "skin").map((s) => ({ kind: s.kind, coords: slice(s) }));
  const shown = drawn.filter((d) => d.coords.length > 1);
  if (!shown.length) return null;

  const xy = shown.flatMap((d) => d.coords).map(([lon, lat]) => proj.project(lon, lat));
  const [x0, x1] = [Math.min(...xy.map((p) => p[0])), Math.max(...xy.map((p) => p[0]))];
  const [y0, y1] = [Math.min(...xy.map((p) => p[1])), Math.max(...xy.map((p) => p[1]))];
  // room around the track, but never so close that the map turns to mush
  const width = Math.max((x1 - x0) * 1.2, (y1 - y0) * 1.2 * ASPECT, info ? info.width * 0.3 : 1);
  const height = width / ASPECT;
  const place = (mid: number, size: number, max: number | undefined) =>
    max === undefined || size > max ? mid - size / 2 : Math.max(0, Math.min(max - size, mid - size / 2));
  const round = (v: number) => Math.round(v * 10) / 10;

  return {
    image: info && slug ? { url: `/maps/${slug}.webp`, width: info.width, height: info.height } : null,
    view: [round(place((x0 + x1) / 2, width, info?.width)), round(place((y0 + y1) / 2, height, info?.height)), round(width), round(height)],
    runs: shown.filter((d) => d.kind === "run").map((d) => pathD(d.coords, proj)).join(""),
    lifts: shown.filter((d) => d.kind !== "run").map((d) => pathD(d.coords, proj)).join(""),
  };
}
