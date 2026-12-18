import { ArrowRight, Box, CloudSnow, Compass, Globe2, MapPin, Scale, Sparkles, Trophy, Upload } from "lucide-react";
import Link from "next/link";
import { Avatar } from "@/components/Avatar";
import type { DifficultyKey, FeedDayItem, FeedElevationSegment } from "@/components/FeedHeroCard";
import { FeedView } from "@/components/FeedView";
import { normDifficulty } from "@/components/ui";
import type { Segment } from "@/lib/analysis/types";
import { currentUser } from "@/lib/auth";
import { APP_NAME, TAGLINE } from "@/lib/brand";
import { prisma } from "@/lib/db";
import { leaderboard, seasonsWithData, totals } from "@/lib/days";
import { feet, milestoneProgress, toFeet } from "@/lib/format";
import { listMountains } from "@/lib/mountain/registry";
import { currentSeasonKey, seasonLabel } from "@/lib/season";
import { feedDays } from "@/lib/views";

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

  // Find the user's most-skied resort that matches a 3D mountain hub for 1-tap Powcast & 3D access.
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

  const podium = board.rows.slice(0, 3);

  return (
    <div className="space-y-8">
      {!me && (
        <section className="card relative overflow-hidden px-6 py-14 sm:px-12">
          <div className="pointer-events-none absolute -top-24 -right-24 h-80 w-80 rounded-full bg-accent/12 blur-3xl" />
          <div className="pointer-events-none absolute -bottom-24 left-1/3 h-64 w-64 rounded-full bg-speed/8 blur-3xl" />
          <div className="relative max-w-xl">
            <div className="label text-accent">Every turn, counted</div>
            <h1 className="mt-3 text-4xl font-bold tracking-tight sm:text-5xl">{APP_NAME}</h1>
            <p className="mt-4 text-lg text-ink-soft">
              {TAGLINE} Import from Slopes, Garmin, Strava or any GPX file and get run-by-run stats, named trails and a 3D replay of your day.
            </p>
            <div className="mt-8 flex flex-wrap gap-2.5">
              <Link href="/login" className="btn-primary font-semibold">
                Get started <ArrowRight size={15} aria-hidden />
              </Link>
              <Link href="/leaderboard" className="btn-ghost">
                Leaderboard
              </Link>
            </div>
          </div>
        </section>
      )}

      {/* Quick-launch studio hub — compact horizontal rail on mobile so Recent Days stays above the fold */}
      <section className={`flex gap-2.5 overflow-x-auto pb-1 sm:grid sm:grid-cols-2 sm:gap-3 sm:overflow-visible sm:pb-0 ${me ? "lg:grid-cols-5" : "lg:grid-cols-4"}`}>
        <Link href="/explore" className="card group flex shrink-0 items-center gap-3 px-3.5 py-3 transition-colors hover:border-line-strong hover:bg-raised sm:shrink sm:p-4">
          <Globe2 size={18} className="shrink-0 text-accent" aria-hidden />
          <div className="min-w-0">
            <div className="text-sm font-semibold whitespace-nowrap group-hover:text-accent sm:whitespace-normal">Global 3D Atlas</div>
            <div className="text-xs whitespace-nowrap text-ink-soft sm:whitespace-normal">4,900+ resorts &amp; BC</div>
          </div>
        </Link>
        <Link href="/challenges" className="card group flex shrink-0 items-center gap-3 px-3.5 py-3 transition-colors hover:border-line-strong hover:bg-raised sm:shrink sm:p-4">
          <Trophy size={18} className="shrink-0 text-warn" aria-hidden />
          <div className="min-w-0">
            <div className="text-sm font-semibold whitespace-nowrap group-hover:text-accent sm:whitespace-normal">Crew Challenges</div>
            <div className="text-xs whitespace-nowrap text-ink-soft sm:whitespace-normal">Season goals &amp; clubs</div>
          </div>
        </Link>
        <Link href="/trips/plan" className="card group flex shrink-0 items-center gap-3 px-3.5 py-3 transition-colors hover:border-line-strong hover:bg-raised sm:shrink sm:p-4">
          <Compass size={18} className="shrink-0 text-accent" aria-hidden />
          <div className="min-w-0">
            <div className="text-sm font-semibold whitespace-nowrap group-hover:text-accent sm:whitespace-normal">Crew Trip Planner</div>
            <div className="text-xs whitespace-nowrap text-ink-soft sm:whitespace-normal">Vote on 3D resorts</div>
          </div>
        </Link>
        {me && (
          <Link href="/fit" className="card group flex shrink-0 items-center gap-3 px-3.5 py-3 transition-colors hover:border-line-strong hover:bg-raised sm:shrink sm:p-4">
            <Sparkles size={18} className="shrink-0 text-accent" aria-hidden />
            <div className="min-w-0">
              <div className="text-sm font-semibold whitespace-nowrap group-hover:text-accent sm:whitespace-normal">3D Fit Studio</div>
              <div className="text-xs whitespace-nowrap text-ink-soft sm:whitespace-normal">Customize 3D gear</div>
            </div>
          </Link>
        )}
        <Link href="/mountains/compare" className="card group flex shrink-0 items-center gap-3 px-3.5 py-3 transition-colors hover:border-line-strong hover:bg-raised sm:shrink sm:p-4">
          <Scale size={18} className="shrink-0 text-accent" aria-hidden />
          <div className="min-w-0">
            <div className="text-sm font-semibold whitespace-nowrap group-hover:text-accent sm:whitespace-normal">Compare 3D</div>
            <div className="text-xs whitespace-nowrap text-ink-soft sm:whitespace-normal">Terrain &amp; lift waits</div>
          </div>
        </Link>
      </section>

      {/* Asymmetric 2-Column Layout: 8-Col Main Feed + 4-Col Telemetry Rail */}
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
        <div className="lg:col-span-8">
          <FeedView days={feedItems} everyone={everyone} signedIn={!!me} viewerId={me?.id ?? null} />
        </div>

        <aside className="flex flex-col gap-6 lg:col-span-4">
          {/* 1. Zero-day onboarding (brand-new friend) or Your Season Telemetry Bento */}
          {me && t.days === 0 && (
            <section className="card relative flex flex-col gap-4 overflow-hidden p-5">
              <div className="pointer-events-none absolute -top-16 -right-16 h-44 w-44 rounded-full bg-accent/15 blur-3xl" aria-hidden />
              <div className="relative">
                <div className="label flex items-center gap-1.5 text-accent">
                  <Sparkles size={12} aria-hidden />
                  Welcome, {me.displayName}
                </div>
                <h2 className="mt-1 text-lg font-bold tracking-tight">Import your first ski day</h2>
                <p className="mt-1.5 text-sm leading-relaxed text-ink-soft">
                  Got Slopes, Strava, Garmin, or Ski Tracks? Drop your files to join the leaderboard &amp; unlock 3D replays.
                </p>
              </div>
              <Link href="/upload" className="btn-primary relative w-full py-2.5! font-semibold">
                <Upload size={15} aria-hidden />
                Upload your first day
              </Link>
              <p className="card-raised relative p-3 text-xs leading-relaxed text-ink-soft">
                <span className="font-semibold text-ink">iPhone Slopes tip:</span> tap Upload → Browse → iCloud Drive → Slopes → GPSLogs to
                batch-import your whole season.
              </p>
            </section>
          )}
          {me && t.days > 0 && (
            <section className="card flex flex-col gap-4 p-5">
              <header className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="label">Your {seasonLabel(season)} Season</div>
                  <div className="mt-0.5 truncate text-sm font-semibold text-ink">
                    {me.displayName}
                    {myRank && <span className="num ml-1.5 text-xs font-medium text-speed">#{myRank}</span>}
                  </div>
                </div>
                <span className="num shrink-0 rounded-md border border-accent/30 bg-accent/15 px-2 py-0.5 text-xs font-semibold text-accent">
                  {milestonePct}% Goal
                </span>
              </header>

              <div className="flex flex-col gap-1.5">
                <div className="flex items-baseline gap-2">
                  <span className="font-mono text-3xl leading-none font-extrabold tracking-tight text-vert tabular-nums">
                    {feet(t.verticalM)}
                  </span>
                  <span className="num text-sm text-ink-soft">ft vert</span>
                </div>
                <div
                  className="mt-1 h-2 w-full overflow-hidden rounded-full border border-line bg-raised"
                  role="progressbar"
                  aria-valuenow={milestonePct}
                  aria-valuemin={0}
                  aria-valuemax={100}
                >
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-accent-strong to-accent"
                    style={{ width: `${Math.max(milestonePct, t.verticalM > 0 ? 3 : 0)}%` }}
                  />
                </div>
                <span className="num text-xs text-ink-soft">
                  {milestone.ft >= milestone.next
                    ? "Every milestone cleared"
                    : `${Math.round(milestone.next - milestone.ft).toLocaleString("en-US")} ft to ${compactFmt.format(milestone.next)} target`}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div className="card-raised flex flex-col gap-0.5 p-3">
                  <span className="label">Days</span>
                  <span className="num text-2xl font-bold text-ink">{t.days}</span>
                </div>
                <div className="card-raised flex flex-col gap-0.5 p-3">
                  <span className="label">Top Speed</span>
                  <span className="num text-2xl font-bold text-speed">
                    {topSpeedMps > 0 ? (topSpeedMps * 2.23694).toFixed(1) : "0"}
                    <span className="ml-1 text-xs font-medium text-ink-soft">mph</span>
                  </span>
                </div>
                <div className="card-raised flex flex-col gap-0.5 p-3">
                  <span className="label">Runs</span>
                  <span className="num text-2xl font-bold text-good">{totalRuns}</span>
                </div>
                <div className="card-raised flex flex-col gap-0.5 p-3">
                  <span className="label">Resorts</span>
                  <span className="num text-2xl font-bold text-ink">{t.resorts}</span>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2 pt-1">
                <Link href={`/u/${me.username}`} className="btn-ghost px-3! py-1.5! text-xs!">
                  Season stats
                </Link>
                <Link href="/upload" className="btn-primary px-3! py-1.5! text-xs! font-semibold!">
                  <Upload size={13} aria-hidden />
                  Upload day
                </Link>
              </div>
            </section>
          )}

          {/* 2. Crew Podium Card */}
          <section className="card flex flex-col gap-4 p-5">
            <header className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Trophy size={16} className="shrink-0 text-speed" aria-hidden />
                <h2 className="text-[15px] font-semibold tracking-tight">Season Podium</h2>
              </div>
              <Link href="/leaderboard" className="text-xs font-medium text-accent hover:text-accent-strong">
                View All →
              </Link>
            </header>

            {podium.length > 0 ? (
              <ul className="flex flex-col gap-2">
                {podium.map((row) => {
                  const isFirst = row.rank === 1;
                  const isMe = me?.id === row.user.id;
                  return (
                    <li key={row.user.id}>
                      <Link
                        href={`/u/${row.user.username}`}
                        className={`flex items-center justify-between gap-3 rounded-xl border p-3 transition-colors hover:bg-hover ${
                          isFirst ? "border-line-strong bg-raised" : "border-line bg-raised"
                        } ${isMe ? "ring-1 ring-accent/40" : ""}`}
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <span className={`num w-6 shrink-0 text-sm font-bold ${isFirst ? "text-speed" : "text-ink-soft"}`}>
                            #{String(row.rank).padStart(2, "0")}
                          </span>
                          <Avatar user={row.user} size={32} />
                          <div className="min-w-0">
                            <div className="truncate text-sm font-semibold text-ink">{row.user.displayName}</div>
                            <div className="num truncate text-[11px] text-ink-soft">
                              {row.days} {row.days === 1 ? "day" : "days"} · {row.resorts} {row.resorts === 1 ? "resort" : "resorts"}
                            </div>
                          </div>
                        </div>
                        <span className={`num shrink-0 text-sm font-bold ${isFirst ? "text-vert" : "text-ink"}`}>
                          {compactVert(row.verticalM)}
                        </span>
                      </Link>
                    </li>
                  );
                })}

                {board.mine && board.mine.rank > 3 && (
                  <li className="border-t border-line pt-2">
                    <Link
                      href={`/u/${board.mine.user.username}`}
                      className="flex items-center justify-between gap-3 rounded-xl border border-accent/35 bg-accent/10 p-3 transition-colors hover:bg-accent/15"
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span className="num w-6 shrink-0 text-sm font-bold text-accent">
                          #{String(board.mine.rank).padStart(2, "0")}
                        </span>
                        <Avatar user={board.mine.user} size={32} />
                        <div className="min-w-0">
                          <div className="truncate text-sm font-semibold text-ink">{board.mine.user.displayName}</div>
                          <div className="text-[11px] text-ink-soft">Your rank · {seasonLabel(season)}</div>
                        </div>
                      </div>
                      <span className="num shrink-0 text-sm font-bold text-vert">{compactVert(board.mine.verticalM)}</span>
                    </Link>
                  </li>
                )}
              </ul>
            ) : (
              <p className="text-sm text-ink-soft">No ranked vertical yet for {seasonLabel(season)}.</p>
            )}
          </section>

          {/* 3. Quick 3D & Powcast Card */}
          <section className="card flex flex-col gap-4 p-5">
            <header className="flex items-start justify-between gap-2">
              <div>
                <div className="label flex items-center gap-1.5 text-accent">
                  <CloudSnow size={12} aria-hidden />
                  3D &amp; Powcast
                </div>
                <h2 className="mt-0.5 text-base font-semibold tracking-tight">
                  {homeMountain ? homeMountain.name : "3D Mountain Explorer"}
                </h2>
              </div>
              {mountains.length > 0 && (
                <Link href="/mountains" className="shrink-0 text-xs font-medium text-accent hover:text-accent-strong">
                  All {mountains.length} →
                </Link>
              )}
            </header>

            {homeMountain ? (
              <div className="card-raised flex flex-col gap-3 p-4">
                <p className="text-xs leading-relaxed text-ink-soft">
                  Your most-skied resort this season ({homeMountain.days} {homeMountain.days === 1 ? "day" : "days"}). Jump straight into live
                  Powcast snow totals, 3D terrain, and crew lines.
                </p>
                <Link href={`/mountains/${homeMountain.slug}`} className="btn-primary w-full py-2! text-xs! font-semibold!">
                  <Box size={14} aria-hidden />
                  Open {homeMountain.name} 3D &amp; Powcast
                </Link>
              </div>
            ) : (
              <div className="card-raised flex flex-col gap-3 p-4">
                <p className="text-xs leading-relaxed text-ink-soft">
                  Explore interactive 3D ski resorts, 5-day multi-model Powcast forecasts, trail difficulty breakdowns, and live crew runs.
                </p>
                <Link href="/mountains" className="btn-primary w-full py-2! text-xs! font-semibold!">
                  <Box size={14} aria-hidden />
                  Explore 3D &amp; Powcast
                </Link>
              </div>
            )}

            {mountains.length > 0 && (
              <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-raised">
                {mountains
                  .filter((m) => m.slug !== homeMountain?.slug)
                  .slice(0, 5)
                  .map((m) => (
                    <li key={m.slug}>
                      <Link href={`/mountains/${m.slug}`} className="flex items-center gap-2.5 px-3.5 py-2.5 text-sm transition-colors hover:bg-hover">
                        <Box size={14} className="shrink-0 text-accent" aria-hidden />
                        <span className="flex-1 truncate text-ink">{m.name}</span>
                        <MapPin size={12} className="shrink-0 text-ink-faint" aria-hidden />
                      </Link>
                    </li>
                  ))}
              </ul>
            )}
          </section>
        </aside>
      </div>
    </div>
  );
}
