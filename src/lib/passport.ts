import "server-only";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Day } from "./dayRecord";
import { listMountains } from "./mountain/registry";
import type { Resort } from "./resorts/types";

let globalResortCountCache: number | null = null;
function globalResortCount(): number {
  if (globalResortCountCache !== null) return globalResortCountCache;
  try {
    const raw = JSON.parse(readFileSync(join(process.cwd(), "data", "resorts.json"), "utf8")) as Resort[];
    globalResortCountCache = raw.length;
  } catch {
    globalResortCountCache = 4900;
  }
  return globalResortCountCache;
}

export interface PassportResort {
  name: string;
  country: string;
  days: number;
  verticalM: number;
  mountainSlug: string | null;
}

export interface SkiPassport {
  totalGlobalResorts: number;
  resortsVisited: number;
  countriesVisited: number;
  mappedMountainsVisited: number;
  countries: { country: string; resorts: PassportResort[] }[];
}

/**
 * Global Ski Passport across ~4,900 OpenSkiMap resorts: built strictly from days the viewer may see.
 */
export async function buildSkiPassport(visibleDays: Day[]): Promise<SkiPassport> {
  const mountains = await listMountains();
  const slugByResort = new Map<string, string>();
  for (const m of mountains) for (const r of m.resorts) slugByResort.set(r, m.slug);

  const byKey = new Map<string, PassportResort>();
  for (const d of visibleDays) {
    if (d.flagged || !d.resortName || d.kind === "backcountry") continue;
    const country = d.resortCountry ?? "Other";
    const key = `${country}|${d.resortName}`;
    const cur = byKey.get(key) ?? {
      name: d.resortName,
      country,
      days: 0,
      verticalM: 0,
      mountainSlug: slugByResort.get(d.resortName) ?? null,
    };
    cur.days++;
    cur.verticalM += d.verticalM;
    byKey.set(key, cur);
  }

  const byCountry = new Map<string, PassportResort[]>();
  for (const r of byKey.values()) {
    byCountry.set(r.country, [...(byCountry.get(r.country) ?? []), r]);
  }
  const countries = [...byCountry.entries()]
    .map(([country, resorts]) => ({ country, resorts: resorts.sort((a, b) => b.days - a.days || b.verticalM - a.verticalM) }))
    .sort((a, b) => b.resorts.length - a.resorts.length || a.country.localeCompare(b.country));

  const mappedSlugs = new Set([...byKey.values()].map((r) => r.mountainSlug).filter(Boolean));
  return {
    totalGlobalResorts: globalResortCount(),
    resortsVisited: byKey.size,
    countriesVisited: countries.length,
    mappedMountainsVisited: mappedSlugs.size,
    countries,
  };
}
