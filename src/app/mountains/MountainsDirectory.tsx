"use client";

import { Search, Snowflake } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { type MountainSnow, SNOW_SORTS, snowInches, snowingNowText, type SnowReport, type SnowSort, sortBySnow, updatedAgo } from "@/lib/snowReportShared";

interface MountainEntry {
  slug: string;
  name: string;
  resorts: string[];
  /** picture of its trail map */
  map: string | null;
}

export function MountainsDirectory({ mountains, snow: initialSnow }: { mountains: MountainEntry[]; snow: SnowReport | null }) {
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<SnowSort>("next");
  const { report, failed } = useSnowReport(initialSnow);
  const snow = useMemo(() => new Map(report?.mountains.map((s) => [s.slug, s])), [report]);
  const q = query.trim().toLowerCase();
  const filtered = sortBySnow(
    mountains.filter((m) => !q || m.name.toLowerCase().includes(q) || m.resorts.some((r) => r.toLowerCase().includes(q))),
    snow,
    report ? sort : "name",
  );
  const snowingNow = snowingNowText(sortBySnow(mountains, snow, "next").filter((m) => snow.get(m.slug)?.snowingNow).map((m) => m.name));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative w-full max-w-md">
          <Search size={15} className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-ink-faint" aria-hidden />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={`Search ${mountains.length} mountains (Alta, Jackson Hole, Whistler…)`}
            aria-label="Search mountains"
            className="w-full rounded-xl border border-line bg-surface py-2.5 pr-4 pl-10 text-sm focus:border-accent focus:outline-none"
          />
        </div>
        {report && (
          <div role="group" aria-label="Sort mountains by" className="flex rounded-lg border border-line bg-surface p-0.5">
            {SNOW_SORTS.map((o) => (
              <button
                key={o.id}
                type="button"
                onClick={() => setSort(o.id)}
                aria-pressed={sort === o.id}
                className={`rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${sort === o.id ? "bg-ink text-bg" : "text-ink-soft hover:text-ink"}`}
              >
                {o.label}
              </button>
            ))}
          </div>
        )}
      </div>

      <p className="flex min-h-5 items-center gap-1.5 text-sm text-ink-soft" aria-live="polite">
        {report
          ? snowingNow && (
              <>
                <Snowflake size={14} className="shrink-0 text-vert" aria-hidden /> {snowingNow}
              </>
            )
          : failed
            ? "Snow totals aren't available right now."
            : "Loading snow totals…"}
      </p>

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
                {snow.has(m.slug) && <SnowLine snow={snow.get(m.slug)!} />}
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

      {report && (
        <p className="border-t border-line pt-4 text-xs text-ink-soft">
          Summit snow, updated <span suppressHydrationWarning>{updatedAgo(report.updatedAt)}</span>. Next 3 days is a forecast from several weather models. Past 24 hours is
          measured at a nearby SNOTEL station where there is one, and estimated by the models elsewhere. Weather data by{" "}
          <a href="https://open-meteo.com/" className="underline hover:text-ink">
            Open-Meteo
          </a>
          .
        </p>
      )}
    </div>
  );
}

function SnowLine({ snow }: { snow: MountainSnow }) {
  const range = snow.next72MinIn != null && snow.next72MaxIn != null && Math.round(snow.next72MinIn) !== Math.round(snow.next72MaxIn);
  return (
    <dl className="mt-1.5 flex gap-5">
      <div>
        <dt className="text-xs text-ink-soft">Next 3 days</dt>
        <dd className={`num text-lg leading-tight font-semibold ${(snow.next72In ?? 0) > 0.05 ? "text-vert" : "text-ink-soft"}`}>
          {snowInches(snow.next72In)}″
          {range && (
            <span className="ml-1.5 text-xs font-normal text-ink-soft">
              {snowInches(snow.next72MinIn)}–{snowInches(snow.next72MaxIn)}″
            </span>
          )}
        </dd>
      </div>
      <div>
        <dt className="text-xs text-ink-soft">Past 24h</dt>
        <dd className="num text-lg leading-tight font-semibold text-ink">{snowInches(snow.past24In)}″</dd>
      </div>
    </dl>
  );
}

/** The report the server had ready, or one fetched after the page loads. */
function useSnowReport(initial: SnowReport | null) {
  const [report, setReport] = useState(initial);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (initial) return;
    let live = true;
    fetch("/api/mountains/snow")
      .then((r) => (r.ok ? (r.json() as Promise<{ report: SnowReport | null }>) : { report: null }))
      .catch(() => ({ report: null }))
      .then(({ report }) => {
        if (!live) return;
        setReport(report);
        setFailed(!report);
      });
    return () => {
      live = false;
    };
  }, [initial]);
  return { report, failed };
}
