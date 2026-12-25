"use client";

import { Plus, Search, Snowflake } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { StarButton, useFavorites } from "@/components/FavoriteButton";
import { SnowDays } from "@/components/SnowDays";
import { mountainGroups, type MountainSnow, SNOW_SORTS, snowInches, snowingNowText, type SnowReport, type SnowSort, sortBySnow, updatedAgo } from "@/lib/snowReportShared";

interface MountainEntry {
  slug: string;
  name: string;
  resorts: string[];
  region: string;
  /** picture of its trail map */
  map: string | null;
}

export function MountainsDirectory({
  mountains,
  snow: initialSnow,
  mine,
}: {
  mountains: MountainEntry[];
  snow: SnowReport | null;
  /** Null when signed out. */
  mine: { favorites: string[]; suggested: string[] } | null;
}) {
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<SnowSort>("region");
  const { favorites, toggle } = useFavorites(mine?.favorites ?? []);
  const { report, failed } = useSnowReport(initialSnow);
  const snow = useMemo(() => new Map(report?.mountains.map((s) => [s.slug, s])), [report]);
  const starred = new Set(favorites);
  const q = query.trim().toLowerCase();
  const groups = mountainGroups(
    mountains.filter((m) => !q || m.name.toLowerCase().includes(q) || m.region.toLowerCase().includes(q) || m.resorts.some((r) => r.toLowerCase().includes(q))),
    { snow, sort: report ? sort : "region", favorites: starred, searching: !!q },
  );
  const snowingNow = snowingNowText(sortBySnow(mountains, snow, "next").filter((m) => snow.get(m.slug)?.snowingNow).map((m) => m.name));
  const suggested = (mine?.suggested ?? []).flatMap((slug) => mountains.find((m) => m.slug === slug) ?? []);

  return (
    <div className="space-y-6">
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="relative w-full max-w-md">
            <Search size={15} className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-ink-faint" aria-hidden />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={`Search ${mountains.length} mountains`}
              aria-label="Search mountains"
              className="w-full rounded-xl border border-line bg-surface py-2.5 pr-4 pl-10 text-sm focus:border-accent"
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
                  title={o.long}
                  className={`tap rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${sort === o.id ? "bg-raised text-ink" : "text-ink-soft hover:text-ink"}`}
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
      </div>

      {!favorites.length && !q && (
        <div className="rounded-xl border border-line bg-surface px-4 py-3.5 text-sm text-ink-soft">
          <p>Star the mountains you ski to keep them at the top and hear when a big storm is coming.</p>
          {suggested.length > 0 && (
            <div className="mt-2.5 flex flex-wrap gap-2">
              {suggested.map((m) => (
                <button key={m.slug} type="button" onClick={() => void toggle(m.slug)} className="btn-ghost tap px-3! py-1.5! text-sm!">
                  <Plus size={14} aria-hidden /> {m.name}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {groups.map((g) => (
        <section key={g.title}>
          <h2 className="mb-2 text-lg font-semibold tracking-tight">{g.title}</h2>
          <ul className="card divide-y divide-line overflow-hidden">
            {g.mountains.map((m) => (
              <MountainRow
                key={m.slug}
                mountain={m}
                snow={snow.get(m.slug)}
                week={sort === "week"}
                star={<StarButton name={m.name} on={starred.has(m.slug)} onToggle={() => void toggle(m.slug)} signInFrom={mine ? undefined : "/mountains"} />}
              />
            ))}
          </ul>
        </section>
      ))}

      {!groups.length && (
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
          Summit snow, updated <span suppressHydrationWarning>{updatedAgo(report.updatedAt)}</span>. Each day runs from 6am to 6am the next morning, and is the middle of several weather models. Past 24 hours
          is measured at a nearby SNOTEL station where there is one, and estimated by the models elsewhere. Weather data by{" "}
          <a href="https://open-meteo.com/" className="underline hover:text-ink">
            Open-Meteo
          </a>
          .
        </p>
      )}
    </div>
  );
}

function MountainRow({ mountain: m, snow, week, star }: { mountain: MountainEntry; snow: MountainSnow | undefined; /** total up seven days rather than three */ week: boolean; star: React.ReactNode }) {
  return (
    <li className="flex items-start gap-1 pr-4 pl-1 transition-colors hover:bg-raised/60 md:items-center">
      <div className="pt-2 md:pt-0">{star}</div>
      <Link href={`/mountains/${m.slug}`} className="group grid min-w-0 flex-1 gap-x-6 gap-y-3 py-3.5 md:grid-cols-[minmax(0,1fr)_10rem_21rem] md:items-center">
        <div className="flex min-w-0 items-center gap-3">
          {m.map && (
            // eslint-disable-next-line @next/next/no-img-element -- prebuilt, already small
            <img src={m.map} alt="" width={560} height={320} loading="lazy" className="hidden h-11 w-[77px] shrink-0 rounded-md border border-line object-cover sm:block" />
          )}
          <div className="min-w-0">
            <div className="font-medium text-ink group-hover:text-accent">{m.name}</div>
            {m.resorts.length > 1 && <div className="truncate text-xs text-ink-soft">{m.resorts.join(" + ")}</div>}
          </div>
        </div>
        {snow && (
          <>
            <dl className="flex gap-5 md:justify-between md:gap-2">
              <Total label="Past 24h" value={snow.past24In} className="text-ink" />
              <Total label={week ? "Next 7 days" : "Next 3 days"} value={week ? snow.next7dIn : snow.next72In} className="text-vert" />
            </dl>
            <SnowDays days={snow.days} />
          </>
        )}
      </Link>
    </li>
  );
}

function Total({ label, value, className }: { label: string; value: number | null; className: string }) {
  return (
    <div className="flex items-baseline gap-1.5 md:block">
      <dt className="text-xs text-ink-soft">{label}</dt>
      <dd className={`num text-lg leading-tight font-semibold ${(value ?? 0) > 0.05 ? className : "text-ink-soft"}`}>{snowInches(value)}″</dd>
    </div>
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
