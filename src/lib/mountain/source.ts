import type { MountainData } from "./types";

/**
 * Where the built mountain files live. Locally they're served from public/mountains; in production
 * set NEXT_PUBLIC_MOUNTAINS_URL to a CDN or bucket (absolute, e.g. https://cdn.example.com/mountains)
 * so the multi-megabyte JSON stays out of the app bundle and the git repo.
 */
export const MOUNTAINS_URL = (process.env.NEXT_PUBLIC_MOUNTAINS_URL || "/mountains").replace(/\/$/, "");

export const mountainUrl = (slug: string) => `${MOUNTAINS_URL}/${slug}.json`;

/** The mountain's baked relief image (scripts/build-relief.ts), next to its JSON. */
export const mountainReliefUrl = (slug: string) => `${MOUNTAINS_URL}/relief/${slug}.jpg`;

/** Real heights and normals for the steep parts, where the grid is too coarse (same script). */
export const mountainDetailUrl = (slug: string, file: "bin" | "jpg") => `${MOUNTAINS_URL}/detail/${slug}.${file}`;

/** index.json next to the mountain files: what's there, without opening every file. */
export const MOUNTAIN_INDEX = "index.json";

export interface MountainIndexEntry {
  slug: string;
  name: string;
  resorts: string[];
  /** Centre and highest point, for weather. Missing in an index written before these were added. */
  lat?: number;
  lon?: number;
  summitM?: number;
}

/** The centre and highest point of a built mountain. */
export function mountainPlace(d: Pick<MountainData, "bbox" | "grid">) {
  const [west, south, east, north] = d.bbox;
  let summitM = -Infinity;
  for (const h of d.grid.heights) if (h > summitM) summitM = h;
  return { lat: +((south + north) / 2).toFixed(5), lon: +((west + east) / 2).toFixed(5), summitM: Math.round(summitM) };
}
