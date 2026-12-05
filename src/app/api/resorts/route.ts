import { readFileSync } from "node:fs";
import { join } from "node:path";
import { NextResponse } from "next/server";
import type { Resort } from "@/lib/resorts/types";

interface ResortEntry {
  id: string;
  name: string;
  country: string | null;
  lat: number;
  lon: number;
  maxEle: number | null;
}

let catalog: ResortEntry[] | null = null;

function getCatalog(): ResortEntry[] {
  if (!catalog) {
    const raw = JSON.parse(readFileSync(join(process.cwd(), "data", "resorts.json"), "utf8")) as Resort[];
    catalog = raw.map((r) => ({
      id: r.id,
      name: r.name,
      country: r.country,
      lat: +r.center[1].toFixed(5),
      lon: +r.center[0].toFixed(5),
      maxEle: r.maxEle ?? null,
    }));
  }
  return catalog;
}

/** Fast search across all ~4,900 global ski resorts for the On-Demand Global 3D Atlas. */
export async function GET(req: Request) {
  const q = (new URL(req.url).searchParams.get("q") ?? "").trim().toLowerCase();
  const all = getCatalog();
  if (!q) return NextResponse.json({ total: all.length, results: all.slice(0, 12) });
  const results = all
    .filter((r) => r.name.toLowerCase().includes(q) || (r.country && r.country.toLowerCase().includes(q)))
    .slice(0, 20);
  return NextResponse.json({ total: all.length, results });
}
