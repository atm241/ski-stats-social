"use client";

import { ArrowRight, Box, Compass, Radio, Search } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

interface MountainEntry {
  slug: string;
  name: string;
  resorts: string[];
}

export function MountainsDirectory({ mountains }: { mountains: MountainEntry[] }) {
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const filtered = mountains.filter(
    (m) => !q || m.name.toLowerCase().includes(q) || m.resorts.some((r) => r.toLowerCase().includes(q)),
  );

  return (
    <div className="space-y-4">
      <div className="relative">
        <Search size={15} className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-ink-faint" aria-hidden />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={`Search ${mountains.length} prebuilt 3D mountains (Park City, Jackson Hole, Alta, Whistler…)`}
          aria-label="Search 3D mountains"
          className="w-full rounded-xl border border-line bg-surface py-2.5 pr-4 pl-10 text-sm focus:border-accent focus:outline-none"
        />
      </div>

      <ul className="card divide-y divide-line overflow-hidden">
        {filtered.map((m) => (
          <li key={m.slug} className="flex flex-wrap items-center gap-3 px-5 py-3.5 transition-colors hover:bg-raised">
            <Link href={`/mountains/${m.slug}`} className="group flex min-w-0 flex-1 items-center gap-3">
              <Box size={18} className="shrink-0 text-accent" aria-hidden />
              <div className="min-w-0 flex-1">
                <div className="truncate font-medium group-hover:text-accent">{m.name}</div>
                {m.resorts.length > 1 && <div className="truncate text-xs text-ink-soft">{m.resorts.join(" + ")}</div>}
              </div>
            </Link>
            <div className="flex items-center gap-1.5 text-xs">
              <Link href={`/mountains/${m.slug}/planner`} title="3D Tour Planner" className="btn-ghost px-2.5 py-1 text-xs">
                <Compass size={12} className="text-accent" aria-hidden /> Plan
              </Link>
              <Link href={`/mountains/${m.slug}/radar`} title="Live Crew Radar" className="btn-ghost px-2.5 py-1 text-xs">
                <Radio size={12} className="text-good" aria-hidden /> Radar
              </Link>
              <Link href={`/mountains/${m.slug}`} aria-label={`Open ${m.name} in 3D`} className="p-1 text-ink-faint hover:text-ink">
                <ArrowRight size={15} aria-hidden />
              </Link>
            </div>
          </li>
        ))}
        {filtered.length === 0 && <li className="p-6 text-center text-sm text-ink-soft">No prebuilt mountain matched — try the Global 3D Atlas above!</li>}
      </ul>
    </div>
  );
}
