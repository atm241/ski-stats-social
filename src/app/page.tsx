import { ExternalLink, Upload } from "lucide-react";
import Link from "next/link";
import { Avatar } from "@/components/Avatar";
import type { DifficultyKey, FeedDayItem, FeedElevationSegment } from "@/components/FeedHeroCard";
import { FeedView } from "@/components/FeedView";
import { normDifficulty } from "@/components/ui";
import type { Segment } from "@/lib/analysis/types";
import { currentUser } from "@/lib/auth";
import { fetchAvalancheBulletin } from "@/lib/avalanche";
import { DANGER_META, type AvalancheBulletin, type DangerLevel } from "@/lib/avalancheShared";
import { prisma } from "@/lib/db";
import { leaderboard, seasonsWithData, totals } from "@/lib/days";
import { feet, milestoneProgress, toFeet } from "@/lib/format";
import { listMountains, loadMountain } from "@/lib/mountain/registry";
import { buildRoutePreview } from "@/lib/routePreview";
import { currentSeasonKey, seasonLabel } from "@/lib/season";
import { feedDays } from "@/lib/views";
import { fetchAlpineWeather, type AlpineWeather } from "@/lib/weather";

const compactFmt = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });

function compactVert(verticalM: number): string {
  const ft = toFeet(verticalM);
  if (ft >= 10_000) return `${(ft / 1000).toFixed(1)}k`;
  return `${Math.round(ft).toLocaleString("en-US")} ft`;
}

function parseProfile(segmentsJson: string): FeedElevationSegment[] {
  try {
    const segs = JSON.parse(segmentsJson) as Segment[];
    if (!Array.isArray(segs)) return [];
    const out: FeedElevationSegment[] = [];
    for (const s of segs) {
      if (s.kind === "run" || s.kind === "lift" || s.kind === "skin") {
        if (Number.isFinite(s.startEle) && Number.isFinite(s.endEle)) {
          out.push({ kind: s.kind, startEle: s.startEle, endEle: s.endEle });
        }
      }
    }
    return out;
  } catch {
    return [];
  }
}

async function loadFocusConditions(slug: string): Promise<{ weather: AlpineWeather | null; avalanche: AvalancheBulletin | null }> {
  try {
    const data = await loadMountain(slug);
    let lo = Infinity;
    let hi = -Infinity;
    for (const h of data.grid.heights) {
      if (h < lo) lo = h;
      if (h > hi) hi = h;
    }
    const [west, south, east, north] = data.bbox;
    const lat = (south + north) / 2;
    const lon = (west + east) / 2;
    const [weather, avalanche] = await Promise.all([
      fetchAlpineWeather(lat, lon, hi, { slug, baseEleM: lo, summitEleM: hi }).catch(() => null),
      fetchAvalancheBulletin(lat, lon).catch(() => null),
    ]);
    return { weather, avalanche };
  } catch {
    return { weather: null, avalanche: null };
  }
}

export default async function Home() {
  const [me, seasons, mountains] = await Promise.all([currentUser(), seasonsWithData(), listMountains()]);
  const season = seasons.includes(currentSeasonKey()) ? currentSeasonKey() : (seasons[0] ?? currentSeasonKey());
  const [board, { days: feed, everyone }, myDays] = await Promise.all([
    leaderboard(season, "vertical", "public", { limit: 5, me: me?.id }),
    feedDays(me, 12),
    me ? prisma.skiDay.findMany({ where: { userId: me.id, seasonKey: season, flagged: false } }) : Promise.resolve([]),
  ]);

  const feedIds = feed.map((d) => d.id);
  const feedMetaRows = feedIds.length
    ? await prisma.skiDay.findMany({
        where: { id: { in: feedIds } },
        select: {
          id: true,
          track: true,
          segments: true,
          photos: { take: 1, orderBy: { createdAt: "asc" }, select: { id: true } },
          _count: { select: { comments: true, dayLikes: true } },
          dayLikes: me ? { where: { userId: me.id }, select: { userId: true } } : false,
          runs: { select: { difficulty: true } },
        },
      })
    : [];

  const metaByDay = new Map(feedMetaRows.map((r) => [r.id, r]));

  const resortToSlug = new Map<string, string>();
  for (const m of mountains) {
    resortToSlug.set(m.name, m.slug);
    for (const r of m.resorts) resortToSlug.set(r, m.slug);
  }

  const feedItems: FeedDayItem[] = feed.map((d) => {
    const meta = metaByDay.get(d.id);
    const difficulties: Partial<Record<DifficultyKey, number>> = {};
    if (meta?.runs) {
      for (const r of meta.runs) {
        const key = normDifficulty(r.difficulty) as DifficultyKey | null;
        if (key) difficulties[key] = (difficulties[key] ?? 0) + 1;
      }
    }
    return {
      id: d.id,
      localDate: d.localDate,
      resortName: d.resortName,
      kind: d.kind,
      verticalM: d.verticalM,
      uphillM: d.uphillM,
      distanceM: d.distanceM,
      maxSpeedMps: d.maxSpeedMps,
      runCount: d.runCount,
      liftCount: d.liftCount,
      skiTimeS: d.skiTimeS,
      liftTimeS: d.liftTimeS,
      skinTimeS: d.skinTimeS,
      peakEleM: d.peakEleM,
      flagged: d.flagged,
      caption: d.caption,
      firstPhotoId: meta?.photos[0]?.id ?? null,
      commentCount: meta?._count.comments ?? 0,
      kudosCount: meta?._count.dayLikes ?? 0,
      likedByMe: (meta?.dayLikes?.length ?? 0) > 0,
      mountainSlug: d.resortName ? (resortToSlug.get(d.resortName) ?? null) : null,
      profile: meta?.segments ? parseProfile(meta.segments) : [],
      routePreview: buildRoutePreview(meta?.track, meta?.segments),
      difficulties,
      user: {
        id: d.user.id,
        username: d.user.username,
        displayName: d.user.displayName,
        color: d.user.color,
        avatarUpdatedAt: d.user.avatarUpdatedAt,
      },
    };
  });

  const t = totals(myDays);
  const myRank = board.mine?.rank;
  const topSpeedMps = Math.max(0, ...myDays.map((d) => d.maxSpeedMps));
  const totalRuns = myDays.reduce((s, d) => s + d.runCount, 0);
  const milestone = milestoneProgress(t.verticalM);
  const milestonePct = Math.round(milestone.pct * 100);

  // Pick the most relevant mountain for live avalanche & weather conditions.
  const resortCounts = new Map<string, number>();
  for (const d of myDays) {
    if (d.resortName) resortCounts.set(d.resortName, (resortCounts.get(d.resortName) ?? 0) + 1);
  }
  const topResorts = [...resortCounts.entries()].sort((a, b) => b[1] - a[1]);
  let homeMountain: { slug: string; name: string; days: number } | null = null;
  for (const [name, count] of topResorts) {
    const slug = resortToSlug.get(name);
    if (slug) {
      const entry = mountains.find((m) => m.slug === slug);
      homeMountain = { slug, name: entry?.name ?? name, days: count };
      break;
    }
  }

  const focusMountainSlug =
    homeMountain?.slug ??
    feedItems.find((f) => f.mountainSlug)?.mountainSlug ??
    mountains.find((m) => m.slug === "alta-snowbird")?.slug ??
    mountains.find((m) => m.slug === "park-city")?.slug ??
    mountains[0]?.slug ??
    null;

  const focusMountain = focusMountainSlug ? (mountains.find((m) => m.slug === focusMountainSlug) ?? null) : null;
  const { weather, avalanche } = focusMountainSlug ? await loadFocusConditions(focusMountainSlug) : { weather: null, avalanche: null };
  const dangerMeta = avalanche ? DANGER_META[avalanche.dangerLevel] : null;
  const podium = board.rows.slice(0, 3);

  return (
    <div className="space-y-8">
      {!me && (
        <section className="border-b border-line pt-1 pb-7">
          <div className="max-w-2xl space-y-3">
            <h1 className="text-3xl font-bold tracking-tight text-ink sm:text-4xl">Ski logbook &amp; mountain conditions</h1>
            <p className="text-base leading-relaxed text-ink-soft">
              Track resort laps and backcountry tours, check live avalanche bulletins and snowfall forecasts, and inspect 3D slope-angle terrain.
            </p>
            <div className="flex flex-wrap gap-2.5 pt-2">
              <Link href="/login" className="btn-primary font-semibold">
                Sign in
              </Link>
              <Link href="/mountains" className="btn-ghost">
                Mountains
              </Link>
              <Link href="/explore" className="btn-ghost">
                Backcountry map
              </Link>
            </div>
          </div>
        </section>
      )}

      {/* Main Feed + Conditions & Standings Rail */}
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
        <div className="lg:col-span-8">
          <FeedView days={feedItems} everyone={everyone} signedIn={!!me} viewerId={me?.id ?? null} />
        </div>

        <aside className="flex flex-col gap-5 lg:col-span-4">
          {/* Brand-new account onboarding prompt */}
          {me && t.days === 0 && (
            <section className="card space-y-3.5 p-5">
              <div>
                <h2 className="text-base font-semibold tracking-tight text-ink">Log your first ski day</h2>
                <p className="mt-1 text-sm leading-relaxed text-ink-soft">
                  Import GPX, Slopes, Garmin, or Strava files to see route maps, named runs, and vertical totals.
                </p>
              </div>
              <Link href="/upload" className="btn-primary w-full py-2! font-semibold">
                <Upload size={14} aria-hidden />
                Upload a day
              </Link>
              <p className="text-xs leading-relaxed text-ink-faint">
                On iPhone Slopes: Upload → Browse → iCloud Drive → Slopes → GPSLogs to batch-import your season.
              </p>
            </section>
          )}

          {/* Live Conditions & Avalanche Card */}
          <section className="card flex flex-col gap-4 p-5">
            <header className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="label">Conditions &amp; avalanche</div>
                <h2 className="mt-0.5 truncate text-base font-semibold tracking-tight text-ink">
                  {focusMountain ? focusMountain.name : "Mountains"}
                </h2>
              </div>
              {focusMountain && (
                <Link href={`/mountains/${focusMountain.slug}`} className="shrink-0 text-xs font-medium text-accent hover:text-accent-strong">
                  3D Map →
                </Link>
              )}
            </header>

            {avalanche && dangerMeta && (
              <div className="space-y-2.5 border-t border-line pt-3.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className="inline-flex items-center rounded px-2 py-0.5 text-[11px] font-bold tracking-wide uppercase"
                    style={{ background: dangerMeta.color, color: dangerMeta.textColor }}
                  >
                    {avalanche.dangerLevel >= 1 ? `${avalanche.dangerLevel} · ${dangerMeta.label}` : dangerMeta.label}
                  </span>
                  <span className="truncate text-xs font-medium text-ink">{avalanche.zoneName}</span>
                </div>

                <div className="flex items-center gap-1" aria-label={`Avalanche danger level ${avalanche.dangerLevel} of 5`}>
                  {([1, 2, 3, 4, 5] as DangerLevel[]).map((lvl) => {
                    const m = DANGER_META[lvl];
                    const active = avalanche.dangerLevel === lvl;
                    return (
                      <span
                        key={lvl}
                        className={`h-1.5 flex-1 rounded-sm ${active ? "ring-1 ring-ink" : "opacity-25"}`}
                        style={{ background: m.color }}
                        title={`${lvl} · ${m.label}`}
                      />
                    );
                  })}
                </div>

                <p className="line-clamp-2 text-xs leading-relaxed text-ink-soft">{avalanche.travelAdvice}</p>

                {avalanche.link && (
                  <a
                    href={avalanche.link}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-accent hover:underline"
                  >
                    {avalanche.centerName} bulletin <ExternalLink size={10} aria-hidden />
                  </a>
                )}
              </div>
            )}

            {weather && (
              <div className="space-y-2 border-t border-line pt-3.5">
                <div className="grid grid-cols-4 divide-x divide-line rounded-lg border border-line bg-raised py-2.5 text-center">
                  <div className="px-1">
                    <div className="text-[10px] font-medium text-ink-soft uppercase">Temp</div>
                    <div className="num mt-0.5 text-sm font-semibold text-ink">{weather.tempF}°</div>
                  </div>
                  <div className="px-1">
                    <div className="text-[10px] font-medium text-ink-soft uppercase">Wind</div>
                    <div className="num mt-0.5 text-sm font-semibold text-ink">{weather.windMph}</div>
                  </div>
                  <div className="px-1">
                    <div className="text-[10px] font-medium text-ink-soft uppercase">24h</div>
                    <div className={`num mt-0.5 text-sm font-semibold ${weather.snowfall24hIn > 0 ? "text-good" : "text-ink"}`}>
                      {weather.snowfall24hIn > 0 ? `+${weather.snowfall24hIn}` : weather.snowfall24hIn}&Prime;
                    </div>
                  </div>
                  <div className="px-1">
                    <div className="text-[10px] font-medium text-ink-soft uppercase">72h</div>
                    <div className={`num mt-0.5 text-sm font-semibold ${weather.snowfall72hIn > 0 ? "text-vert" : "text-ink"}`}>
                      {weather.snowfall72hIn > 0 ? `+${weather.snowfall72hIn}` : weather.snowfall72hIn}&Prime;
                    </div>
                  </div>
                </div>
                {weather.snow24FromSnotel && (
                  <p className="text-[11px] text-ink-faint">24h total verified by nearby SNOTEL station.</p>
                )}
              </div>
            )}

            {!avalanche && !weather && focusMountain && (
              <p className="border-t border-line pt-3 text-xs leading-relaxed text-ink-soft">
                Open {focusMountain.name} for 3D slope-angle terrain, forecast snowfall, and avalanche bulletins.
              </p>
            )}

            {focusMountain && (
              <div className="grid grid-cols-2 gap-2">
                <Link href={`/mountains/${focusMountain.slug}`} className="btn-primary px-3! py-1.5! text-xs! font-semibold!">
                  3D &amp; conditions
                </Link>
                <Link href={`/mountains/${focusMountain.slug}/planner`} className="btn-ghost px-3! py-1.5! text-xs!">
                  Tour planner
                </Link>
              </div>
            )}

            {mountains.length > 0 && (
              <ul className="divide-y divide-line border-t border-line pt-1">
                {mountains
                  .filter((m) => m.slug !== focusMountain?.slug)
                  .slice(0, 4)
                  .map((m) => (
                    <li key={m.slug}>
                      <Link href={`/mountains/${m.slug}`} className="flex items-center justify-between py-2 text-sm text-ink transition-colors hover:text-accent">
                        <span className="truncate">{m.name}</span>
                        <span className="text-xs text-ink-faint">→</span>
                      </Link>
                    </li>
                  ))}
              </ul>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3 text-xs">
              <Link href="/mountains" className="font-medium text-ink-soft hover:text-ink">
                All {mountains.length} mountains →
              </Link>
              <Link href="/explore" className="font-medium text-accent hover:text-accent-strong">
                Backcountry &amp; global →
              </Link>
            </div>
          </section>

          {/* Season Summary (flattened hairline grid) */}
          {me && t.days > 0 && (
            <section className="card flex flex-col gap-4 p-5">
              <header className="flex items-baseline justify-between gap-2">
                <div className="min-w-0">
                  <div className="label">{seasonLabel(season)} season</div>
                  <div className="mt-0.5 truncate text-sm font-semibold text-ink">
                    {me.displayName}
                    {myRank && <span className="num ml-1.5 text-xs font-normal text-ink-soft">#{myRank}</span>}
                  </div>
                </div>
                <Link href={`/u/${me.username}`} className="shrink-0 text-xs font-medium text-accent hover:text-accent-strong">
                  Stats →
                </Link>
              </header>

              <div className="space-y-1.5">
                <div className="flex items-baseline gap-1.5">
                  <span className="num text-3xl leading-none font-bold tracking-tight text-vert">{feet(t.verticalM)}</span>
                  <span className="text-xs font-medium text-ink-soft">ft vert</span>
                </div>
                <div
                  className="h-1.5 w-full overflow-hidden rounded-full bg-raised"
                  role="progressbar"
                  aria-valuenow={milestonePct}
                  aria-valuemin={0}
                  aria-valuemax={100}
                >
                  <div className="h-full rounded-full bg-vert" style={{ width: `${Math.max(milestonePct, t.verticalM > 0 ? 3 : 0)}%` }} />
                </div>
                <span className="num block text-[11px] text-ink-faint">
                  {milestone.ft >= milestone.next
                    ? "Milestone cleared"
                    : `${Math.round(milestone.next - milestone.ft).toLocaleString("en-US")} ft to ${compactFmt.format(milestone.next)}`}
                </span>
              </div>

              <div className="grid grid-cols-2 border-t border-line">
                <div className="border-r border-b border-line py-2.5 pr-3">
                  <div className="text-[11px] text-ink-soft">Days</div>
                  <div className="num mt-0.5 text-lg font-semibold text-ink">{t.days}</div>
                </div>
                <div className="border-b border-line py-2.5 pl-3">
                  <div className="text-[11px] text-ink-soft">Top speed</div>
                  <div className="num mt-0.5 text-lg font-semibold text-ink">
                    {topSpeedMps > 0 ? (topSpeedMps * 2.23694).toFixed(1) : "0"}
                    <span className="ml-1 font-sans text-xs font-normal text-ink-soft">mph</span>
                  </div>
                </div>
                <div className="border-r border-line pt-2.5 pr-3">
                  <div className="text-[11px] text-ink-soft">Runs</div>
                  <div className="num mt-0.5 text-lg font-semibold text-ink">{totalRuns}</div>
                </div>
                <div className="pt-2.5 pl-3">
                  <div className="text-[11px] text-ink-soft">Mountains</div>
                  <div className="num mt-0.5 text-lg font-semibold text-ink">{t.resorts}</div>
                </div>
              </div>

              <Link href="/upload" className="btn-ghost w-full py-1.5! text-xs! font-medium!">
                <Upload size={13} aria-hidden />
                Upload day
              </Link>
            </section>
          )}

          {/* Season Standings */}
          <section className="card flex flex-col gap-3 p-5">
            <header className="flex items-center justify-between gap-2">
              <h2 className="text-[15px] font-semibold tracking-tight text-ink">Season standings</h2>
              <Link href="/leaderboard" className="text-xs font-medium text-accent hover:text-accent-strong">
                View all →
              </Link>
            </header>

            {podium.length > 0 ? (
              <ul className="divide-y divide-line">
                {podium.map((row) => {
                  const isMe = me?.id === row.user.id;
                  return (
                    <li key={row.user.id}>
                      <Link
                        href={`/u/${row.user.username}`}
                        className={`flex items-center justify-between gap-3 py-2.5 text-sm transition-colors hover:text-accent ${isMe ? "font-semibold" : ""}`}
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <span className="num w-5 shrink-0 text-xs font-semibold text-ink-faint">{row.rank}</span>
                          <Avatar user={row.user} size={28} />
                          <div className="min-w-0">
                            <div className="truncate text-sm font-medium text-ink">{row.user.displayName}</div>
                            <div className="num truncate text-[11px] text-ink-faint">
                              {row.days} {row.days === 1 ? "day" : "days"} · {row.resorts} {row.resorts === 1 ? "resort" : "resorts"}
                            </div>
                          </div>
                        </div>
                        <span className="num shrink-0 text-sm font-semibold text-ink">{compactVert(row.verticalM)}</span>
                      </Link>
                    </li>
                  );
                })}

                {board.mine && board.mine.rank > 3 && (
                  <li>
                    <Link
                      href={`/u/${board.mine.user.username}`}
                      className="flex items-center justify-between gap-3 py-2.5 text-sm transition-colors hover:text-accent"
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span className="num w-5 shrink-0 text-xs font-semibold text-accent">{board.mine.rank}</span>
                        <Avatar user={board.mine.user} size={28} />
                        <div className="min-w-0">
                          <div className="truncate text-sm font-semibold text-ink">{board.mine.user.displayName}</div>
                          <div className="text-[11px] text-ink-soft">Your rank · {seasonLabel(season)}</div>
                        </div>
                      </div>
                      <span className="num shrink-0 text-sm font-semibold text-accent">{compactVert(board.mine.verticalM)}</span>
                    </Link>
                  </li>
                )}
              </ul>
            ) : (
              <p className="text-sm text-ink-soft">No ranked vertical yet for {seasonLabel(season)}.</p>
            )}
          </section>
        </aside>
      </div>
    </div>
  );
}
