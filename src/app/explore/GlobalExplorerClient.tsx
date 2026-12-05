"use client";

import { Compass, Globe2, MapPin, Search } from "lucide-react";
import { useEffect, useState } from "react";
import { TourPlanner3D } from "@/components/TourPlanner3D";

interface Spot {
  name: string;
  region: string;
  lat: number;
  lon: number;
  radiusKm?: number;
}

const FEATURED_SPOTS: Spot[] = [
  { name: "Chamonix – Aiguille du Midi", region: "France", lat: 45.879, lon: 6.887, radiusKm: 3.5 },
  { name: "Zermatt – Matterhorn", region: "Switzerland", lat: 45.983, lon: 7.73, radiusKm: 3.8 },
  { name: "Niseko United", region: "Japan", lat: 42.862, lon: 140.688, radiusKm: 3.4 },
  { name: "Verbier – 4 Vallées", region: "Switzerland", lat: 46.096, lon: 7.228, radiusKm: 3.5 },
  { name: "Revelstoke", region: "British Columbia", lat: 50.958, lon: -118.163, radiusKm: 3.5 },
  { name: "Teton Pass Backcountry", region: "Wyoming (BC)", lat: 43.4975, lon: -110.958, radiusKm: 3.2 },
  { name: "Tuckerman Ravine", region: "New Hampshire (BC)", lat: 44.262, lon: -71.298, radiusKm: 2.8 },
  { name: "Cerro Catedral", region: "Argentina", lat: -41.168, lon: -71.441, radiusKm: 3.2 },
];

interface ResortHit {
  id: string;
  name: string;
  country: string | null;
  lat: number;
  lon: number;
}

export function GlobalExplorerClient({ signedIn, initialSpot }: { signedIn: boolean; initialSpot?: Spot }) {
  const [spot, setSpot] = useState<Spot>(initialSpot ?? FEATURED_SPOTS[0]);
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<ResortHit[]>([]);
  const [customLat, setCustomLat] = useState(String(spot.lat));
  const [customLon, setCustomLon] = useState(String(spot.lon));
  const [customName, setCustomName] = useState("");

  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) return;
    const controller = new AbortController();
    const id = window.setTimeout(async () => {
      try {
        const res = await fetch(`/api/resorts?q=${encodeURIComponent(q)}`, { signal: controller.signal });
        if (res.ok) {
          const data = (await res.json()) as { results: ResortHit[] };
          setHits(data.results);
        }
      } catch {
        // ignore abort
      }
    }, 180);
    return () => {
      window.clearTimeout(id);
      controller.abort();
    };
  }, [query]);

  const visibleHits = query.trim().length < 2 ? [] : hits;

  function selectSpot(next: Spot) {
    setSpot(next);
    setCustomLat(String(next.lat));
    setCustomLon(String(next.lon));
    setHits([]);
    setQuery("");
  }

  function onLoadCustom(e: React.FormEvent) {
    e.preventDefault();
    const lat = Number(customLat);
    const lon = Number(customLon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 75 || Math.abs(lon) > 180) return;
    setSpot({
      name: customName.trim() || `Backcountry (${lat.toFixed(3)}, ${lon.toFixed(3)})`,
      region: "Custom coordinates",
      lat,
      lon,
      radiusKm: 3.2,
    });
  }

  const slugKey = `global:${spot.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "peak"}`;
  const dataUrl = `/api/mountains/on-demand?lat=${spot.lat}&lon=${spot.lon}&name=${encodeURIComponent(spot.name)}&radiusKm=${spot.radiusKm ?? 3.2}`;

  return (
    <div className="space-y-6">
      <div className="card space-y-4 p-5">
        <div className="grid gap-4 lg:grid-cols-2">
          {/* Global 4,900+ Resort Search */}
          <div className="relative space-y-1.5">
            <label className="label flex items-center gap-1.5">
              <Search size={12} className="text-accent" aria-hidden /> Search 4,900+ global resorts
            </label>
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Try Chamonix, Niseko, St. Anton, Hakuba, La Grave…"
              className="w-full rounded-lg border border-line bg-raised px-3 py-2 text-sm"
            />
            {visibleHits.length > 0 && (
              <ul className="absolute z-30 mt-1 max-h-64 w-full divide-y divide-line overflow-y-auto rounded-xl border border-line-strong bg-surface shadow-2xl">
                {visibleHits.map((r) => (
                  <li key={r.id}>
                    <button
                      type="button"
                      onClick={() => selectSpot({ name: r.name, region: r.country ?? "Global", lat: r.lat, lon: r.lon })}
                      className="flex w-full items-center justify-between px-3.5 py-2.5 text-left text-sm hover:bg-raised"
                    >
                      <span className="truncate font-medium">{r.name}</span>
                      <span className="ml-2 shrink-0 text-xs text-ink-soft">{r.country}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Custom Backcountry Coordinates */}
          <form onSubmit={onLoadCustom} className="space-y-1.5">
            <label className="label flex items-center gap-1.5">
              <Compass size={12} className="text-accent" aria-hidden /> Or jump to any backcountry peak (lat / lon)
            </label>
            <div className="flex flex-wrap gap-2">
              <input
                value={customLat}
                onChange={(e) => setCustomLat(e.target.value)}
                placeholder="Lat"
                aria-label="Latitude"
                className="num w-24 rounded-lg border border-line bg-raised px-2.5 py-2 text-sm"
              />
              <input
                value={customLon}
                onChange={(e) => setCustomLon(e.target.value)}
                placeholder="Lon"
                aria-label="Longitude"
                className="num w-28 rounded-lg border border-line bg-raised px-2.5 py-2 text-sm"
              />
              <input
                value={customName}
                onChange={(e) => setCustomName(e.target.value)}
                placeholder="Zone name"
                aria-label="Zone name"
                className="min-w-0 flex-1 rounded-lg border border-line bg-raised px-2.5 py-2 text-sm"
              />
              <button type="submit" className="btn-primary px-3 py-2 text-xs">
                Build 3D
              </button>
            </div>
          </form>
        </div>

        {/* Iconic one-click global presets */}
        <div className="flex flex-wrap items-center gap-1.5 border-t border-line pt-3">
          <span className="mr-1 text-xs text-ink-faint">Iconic zones:</span>
          {FEATURED_SPOTS.map((s) => (
            <button
              key={s.name}
              type="button"
              onClick={() => selectSpot(s)}
              className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs transition-colors ${
                spot.name === s.name ? "border-accent/60 bg-accent/15 text-accent" : "border-line bg-raised text-ink-soft hover:text-ink"
              }`}
            >
              <MapPin size={10} aria-hidden /> {s.name}
            </button>
          ))}
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-xl font-semibold">
          <Globe2 size={18} className="text-accent" aria-hidden />
          {spot.name}
          <span className="text-sm font-normal text-ink-soft">· {spot.region}</span>
        </h2>
        <span className="num text-xs text-ink-faint">
          {spot.lat.toFixed(4)}°, {spot.lon.toFixed(4)}° · AWS Terrarium DEM + OSM Pistes
        </span>
      </div>

      <TourPlanner3D key={dataUrl} mountainKey={slugKey} dataUrl={dataUrl} signedIn={signedIn} savedTours={[]} />
    </div>
  );
}
