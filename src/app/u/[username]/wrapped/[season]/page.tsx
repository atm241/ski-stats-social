import { ArrowDownRight, ArrowLeft, Award, Box, CalendarDays, Flame, Gauge, Globe2, Hash, Mountain, Play, Sparkles, Timer, Users, Wrench } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Avatar } from "@/components/Avatar";
import { MountainViewer } from "@/components/MountainViewer";
import { Difficulty, DIFFICULTY_COLOR, DIFFICULTY_NAME, DIFFICULTY_ORDER, SectionTitle, Stat } from "@/components/ui";
import { currentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { longestStreak, totals } from "@/lib/days";
import { duration, feet, miles, mph, prettyDate } from "@/lib/format";
import { loadMountain, mountainSlugForResort } from "@/lib/mountain/registry";
import { buildSkiPassport } from "@/lib/passport";
import { visibleDays } from "@/lib/privacy";
import { seasonLabel } from "@/lib/season";
import { trailStats } from "@/lib/stats";
import { loadProfile } from "@/lib/views";
import { CopyWrappedButton } from "./CopyWrappedButton";

export async function generateMetadata({ params }: { params: Promise<{ username: string; season: string }> }) {
  const { username, season } = await params;
  const u = await prisma.user.findUnique({ where: { username }, select: { displayName: true } });
  return { title: u ? `${u.displayName} · ${seasonLabel(season)} Wrapped` : "Not found" };
}

export default async function SeasonWrappedPage({ params }: { params: Promise<{ username: string; season: string }> }) {
  const { username, season } = await params;
  const me = await currentUser();
  const profile = await loadProfile(username, me, season);
  if (!profile) notFound();

  const { user, days } = profile;
  const visible = days.filter((d) => !d.flagged);
  const visibleDayIds = visible.map((d) => d.id);
  const t = totals(visible);
  const totalRuns = visible.reduce((a, d) => a + d.runCount, 0);
  const totalLifts = visible.reduce((a, d) => a + d.liftCount, 0);
  const topSpeed = Math.max(0, ...visible.map((d) => d.maxSpeedMps));
  const peakEle = Math.max(0, ...visible.map((d) => d.peakEleM));
  const streak = longestStreak(visible);
  const bestDay = visible.reduce<(typeof visible)[number] | null>((best, d) => (!best || d.verticalM > best.verticalM ? d : best), null);
  const everests = Math.round(((t.verticalM * 3.28084) / 29032) * 10) / 10;

  // Pick home 3D mountain (most visible days, tie-break by vertical)
  const byResort = new Map<string, { name: string; days: number; verticalM: number }>();
  for (const d of visible) {
    if (!d.resortName) continue;
    const prev = byResort.get(d.resortName) ?? { name: d.resortName, days: 0, verticalM: 0 };
    prev.days++;
    prev.verticalM += d.verticalM;
    byResort.set(d.resortName, prev);
  }
  const rankedResorts = [...byResort.values()].sort((a, b) => b.days - a.days || b.verticalM - a.verticalM);
  let hero: { slug: string; name: string; days: number; verticalM: number; skiedRuns: string[]; totalTrails: number } | null = null;
  for (const r of rankedResorts) {
    const slug = await mountainSlugForResort(r.name);
    if (!slug) continue;
    const [mt, skied] = await Promise.all([
      loadMountain(slug),
      visibleDayIds.length
        ? prisma.runTrail.findMany({
            where: { mountain: slug, run: { dayId: { in: visibleDayIds } } },
            distinct: ["trail"],
            select: { trail: true },
          })
        : Promise.resolve([]),
    ]);
    const totalTrails = new Set(mt.runs.map((run) => run.name).filter(Boolean)).size;
    hero = { slug, name: mt.name, days: r.days, verticalM: r.verticalM, skiedRuns: skied.map((s) => s.trail), totalTrails };
    break;
  }

  const visWhere = await visibleDays(me);
  const [trails, passport, companionRows, topGearRow] = await Promise.all([
    trailStats({ userId: user.id, seasonKey: season }, visWhere),
    buildSkiPassport(visible),
    visibleDayIds.length
      ? prisma.dayCompanion.findMany({
          where: { dayId: { in: visibleDayIds }, companionDay: visWhere },
          include: { companionDay: { select: { user: true } } },
        })
      : Promise.resolve([]),
    visibleDayIds.length
      ? prisma.skiDay.groupBy({
          by: ["gearId"],
          where: { id: { in: visibleDayIds }, gearId: { not: null } },
          _count: { gearId: true },
          _sum: { verticalM: true },
          orderBy: { _count: { gearId: "desc" } },
          take: 1,
        })
      : Promise.resolve([]),
  ]);

  // Aggregate top ski buddy
  const buddyMap = new Map<string, { user: (typeof companionRows)[number]["companionDay"]["user"]; days: number; runs: number; lifts: number }>();
  for (const row of companionRows) {
    const u = row.companionDay.user;
    const prev = buddyMap.get(u.id) ?? { user: u, days: 0, runs: 0, lifts: 0 };
    prev.days++;
    prev.runs += row.runs;
    prev.lifts += row.lifts;
    buddyMap.set(u.id, prev);
  }
  const topBuddy = [...buddyMap.values()].sort((a, b) => b.days - a.days || b.runs - a.runs)[0] ?? null;

  const topGear =
    topGearRow[0]?.gearId
      ? {
          item: await prisma.gearItem.findUnique({ where: { id: topGearRow[0].gearId }, select: { name: true, brand: true, lengthCm: true, waistMm: true } }),
          days: topGearRow[0]._count.gearId,
          verticalM: topGearRow[0]._sum.verticalM ?? 0,
        }
      : null;

  const favoriteTrail = trails.trails[0] ?? null;
  const diffTotal = Object.values(trails.byDifficulty).reduce((a, b) => a + b, 0);
  const bestDaySlug = bestDay ? await mountainSlugForResort(bestDay.resortName) : null;

  return (
    <div className="space-y-8">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <Avatar user={user} size={56} />
          <div>
            <Link href={`/u/${user.username}?season=${season}`} className="inline-flex items-center gap-1 text-xs text-ink-soft hover:text-ink">
              <ArrowLeft size={12} aria-hidden /> Back to @{user.username}
            </Link>
            <h1 className="mt-0.5 flex items-center gap-2 text-3xl font-semibold tracking-tight sm:text-4xl">
              <Sparkles size={24} className="text-accent" aria-hidden />
              {seasonLabel(season)} Wrapped
            </h1>
            <p className="text-sm text-ink-soft">{user.displayName}&apos;s season in 3D</p>
          </div>
        </div>
        <CopyWrappedButton title={`${user.displayName} · ${seasonLabel(season)} Ski Wrapped on Gapr`} />
      </header>

      {visible.length === 0 ? (
        <div className="card p-10 text-center text-sm text-ink-soft">No visible ski days for {seasonLabel(season)} yet.</div>
      ) : (
        <>
          {hero && (
            <section className="space-y-3">
              <SectionTitle
                right={
                  <Link href={`/mountains/${hero.slug}`} className="inline-flex items-center gap-1 text-accent hover:text-accent-strong">
                    <Box size={13} aria-hidden /> Explore {hero.name} →
                  </Link>
                }
              >
                Home mountain · {hero.days} {hero.days === 1 ? "day" : "days"} · {hero.skiedRuns.length}/{hero.totalTrails} trails conquered
              </SectionTitle>
              <div className="overflow-hidden rounded-2xl border border-line shadow-lg">
                <MountainViewer slug={hero.slug} skiedRuns={hero.skiedRuns} initialMine initialMood="alpenglow" />
              </div>
            </section>
          )}

          {/* Hero stats */}
          <section className="card grid grid-cols-2 gap-x-6 gap-y-6 p-6 sm:grid-cols-4">
            <div className="col-span-2">
              <Stat label="Season vertical" value={feet(t.verticalM)} unit="ft" icon={ArrowDownRight} accent="var(--color-vert)" size="lg" />
              <p className="num mt-1.5 text-xs text-ink-soft">
                {everests >= 0.1 ? `${everests.toFixed(1)}× Mt. Everest` : "Every turn counts"} · {miles(t.distanceM)} mi skied
              </p>
            </div>
            <div>
              <Stat label="Days on snow" value={String(t.days)} icon={CalendarDays} size="lg" />
              {streak.length >= 2 && (
                <p className="num mt-1.5 inline-flex items-center gap-1 text-xs text-warn">
                  <Flame size={12} aria-hidden /> {streak.length}-day streak
                </p>
              )}
            </div>
            <div>
              <Stat label="Runs & lifts" value={String(totalRuns)} unit="runs" icon={Hash} size="lg" />
              <p className="num mt-1.5 text-xs text-ink-soft">
                {totalLifts} lift rides · {duration(t.skiTimeS * 1000)} skiing
              </p>
            </div>
            <Stat label="Top speed" value={mph(topSpeed)} unit="mph" icon={Gauge} accent="var(--color-speed)" />
            <Stat label="Highest peak" value={feet(peakEle)} unit="ft" icon={Mountain} />
            <Stat label="Ski time" value={duration(t.skiTimeS * 1000)} icon={Timer} />
            <Stat label="Resorts" value={String(passport.resortsVisited)} unit={passport.countriesVisited > 1 ? `in ${passport.countriesVisited} countries` : undefined} icon={Globe2} />
          </section>

          {/* Season superlatives */}
          <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {bestDay && (
              <div className="card flex flex-col justify-between gap-4 p-5">
                <div>
                  <div className="label flex items-center gap-1.5">
                    <Award size={12} className="text-vert" aria-hidden /> Biggest day
                  </div>
                  <div className="num mt-2 text-2xl font-semibold text-vert">+{feet(bestDay.verticalM)} ft</div>
                  <div className="mt-1 text-sm font-medium">{bestDay.resortName ?? "Backcountry"}</div>
                  <div className="num text-xs text-ink-soft">
                    {prettyDate(bestDay.localDate)} · {bestDay.runCount} runs · {mph(bestDay.maxSpeedMps)} mph
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <Link href={`/days/${bestDay.id}`} className="btn-ghost text-xs">
                    View day →
                  </Link>
                  {bestDaySlug && (
                    <Link href={`/days/${bestDay.id}/replay`} className="btn-primary text-xs">
                      <Play size={12} fill="currentColor" aria-hidden /> 3D replay
                    </Link>
                  )}
                </div>
              </div>
            )}

            {favoriteTrail && (
              <div className="card flex flex-col justify-between gap-4 p-5">
                <div>
                  <div className="label">Most-lapped trail</div>
                  <div className="mt-2 flex items-center gap-2 text-xl font-semibold">
                    <Difficulty level={favoriteTrail.difficulty} size={12} />
                    <span className="truncate">{favoriteTrail.name}</span>
                  </div>
                  <div className="num mt-1 text-sm text-ink-soft">
                    {favoriteTrail.runs} {favoriteTrail.runs === 1 ? "lap" : "laps"} · +{feet(favoriteTrail.verticalM)} ft
                  </div>
                </div>
                <Link href={`/mountains/${favoriteTrail.mountain}/runs/${encodeURIComponent(favoriteTrail.name)}`} className="btn-ghost w-fit text-xs">
                  Trail leaderboard →
                </Link>
              </div>
            )}

            {topBuddy && (
              <div className="card flex flex-col justify-between gap-4 p-5">
                <div>
                  <div className="label flex items-center gap-1.5">
                    <Users size={12} className="text-accent" aria-hidden /> Top ski buddy
                  </div>
                  <div className="mt-3 flex items-center gap-3">
                    <Avatar user={topBuddy.user} size={40} />
                    <div className="min-w-0">
                      <div className="truncate font-semibold">{topBuddy.user.displayName}</div>
                      <div className="num text-xs text-ink-soft">
                        {topBuddy.days} {topBuddy.days === 1 ? "day" : "days"} · {topBuddy.runs} shared runs · {topBuddy.lifts} chairs
                      </div>
                    </div>
                  </div>
                </div>
                <Link href={`/u/${topBuddy.user.username}`} className="btn-ghost w-fit text-xs">
                  View profile →
                </Link>
              </div>
            )}

            {topGear?.item && (
              <div className="card flex flex-col justify-between gap-4 p-5">
                <div>
                  <div className="label flex items-center gap-1.5">
                    <Wrench size={12} className="text-accent" aria-hidden /> Daily driver
                  </div>
                  <div className="mt-2 text-xl font-semibold">{topGear.item.name}</div>
                  <div className="num mt-1 text-xs text-ink-soft">
                    {[topGear.item.brand, topGear.item.lengthCm ? `${topGear.item.lengthCm} cm` : null, topGear.item.waistMm ? `${topGear.item.waistMm} mm` : null].filter(Boolean).join(" · ")}
                  </div>
                  <div className="num mt-2 text-sm text-ink-soft">
                    {topGear.days} {topGear.days === 1 ? "day" : "days"} · +{feet(topGear.verticalM)} ft
                  </div>
                </div>
              </div>
            )}

            {diffTotal > 0 && (
              <div className="card space-y-3 p-5 sm:col-span-2 lg:col-span-1">
                <div className="label">Terrain DNA</div>
                <div className="flex h-3 gap-0.5 overflow-hidden rounded-full">
                  {DIFFICULTY_ORDER.filter((d) => trails.byDifficulty[d]).map((d) => (
                    <div key={d} style={{ flexGrow: trails.byDifficulty[d], background: DIFFICULTY_COLOR[d] }} />
                  ))}
                </div>
                <ul className="space-y-1.5 text-sm">
                  {DIFFICULTY_ORDER.filter((d) => trails.byDifficulty[d]).map((d) => (
                    <li key={d} className="flex items-center gap-2">
                      <Difficulty level={d} size={10} />
                      <span className="text-ink-soft">{DIFFICULTY_NAME[d]}</span>
                      <span className="num ml-auto text-xs">{Math.round((trails.byDifficulty[d] / diffTotal) * 100)}%</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
