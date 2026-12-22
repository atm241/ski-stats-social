"use client";

import { Search } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

interface MountainEntry {
  slug: string;
  name: string;
  resorts: string[];
  /** picture of its trail map */
  map: string | null;
}

export function MountainsDirectory({ mountains }: { mountains: MountainEntry[] }) {
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const filtered = mountains.filter(
    (m) => !q || m.name.toLowerCase().includes(q) || m.resorts.some((r) => r.toLowerCase().includes(q)),
  );

  return (
    <div className="space-y-4">
      <div className="relative max-w-md">
        <Search size={15} className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-ink-faint" aria-hidden />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={`Search ${mountains.length} mountains (Alta, Jackson Hole, Whistler…)`}
          aria-label="Search mountains"
          className="w-full rounded-xl border border-line bg-surface py-2.5 pr-4 pl-10 text-sm focus:border-accent focus:outline-none"
        />
      </div>

      {filtered.length > 0 ? (
        <ul className="grid grid-cols-2 gap-x-4 gap-y-6 md:grid-cols-3 lg:grid-cols-4">
          {filtered.map((m) => (
            <li key={m.slug}>
              <Link href={`/mountains/${m.slug}`} className="group block rounded-lg focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none">
                <div className="aspect-[7/4] overflow-hidden rounded-lg border border-line bg-raised transition-colors group-hover:border-ink-soft">
                  {m.map && (
                    // eslint-disable-next-line @next/next/no-img-element -- prebuilt, already small
                    <img src={m.map} alt="" width={560} height={320} loading="lazy" className="h-full w-full object-cover" />
                  )}
                </div>
                <div className="mt-2 leading-snug font-medium text-ink group-hover:text-accent">{m.name}</div>
                {m.resorts.length > 1 && <div className="text-xs text-ink-soft">{m.resorts.join(" + ")}</div>}
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="card p-6 text-sm text-ink-soft">
          We haven&apos;t mapped that one.{" "}
          <Link href="/explore" className="font-medium text-accent hover:underline">
            Look it up in Anywhere else
          </Link>
          , which covers about 4,900 resorts and any backcountry peak.
        </p>
      )}
    </div>
  );
}
