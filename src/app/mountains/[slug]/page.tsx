import { Armchair, Compass, Heart, Radio } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Avatar } from "@/components/Avatar";
import { CompletionCard } from "@/components/Completion";
import { runCatalog } from "@/lib/completion";
import { DayCard } from "@/components/DayCard";
import { FavoriteButton } from "@/components/FavoriteButton";
import { LiftWaitPanel } from "@/components/LiftWaitPanel";
import { MountainIntelPanel } from "@/components/MountainIntelPanel";
import { MountainPlans } from "@/components/MountainPlans";
import { MountainViewer, type MountainPin } from "@/components/MountainViewer";
import { RunOpenings } from "@/components/RunOpenings";
import { Difficulty, SectionTitle } from "@/components/ui";
import { prisma } from "@/lib/db";
import { totals } from "@/lib/days";
import { favoriteMountains } from "@/lib/favorites";
import { FEATURES } from "@/lib/features";
import { feet } from "@/lib/format";
import { listMountains, loadMountain } from "@/lib/mountain/registry";
import { mountainLineCards, mountainPulses } from "@/lib/pulses";
import { PULSE_TAG_META } from "@/lib/pulsesShared";
import { currentSeasonKey, seasonLabel } from "@/lib/season";
import { skiPlansOnly } from "@/lib/skiPlans";
import { currentUser } from "@/lib/auth";
import { fetchAvalancheBulletin } from "@/lib/avalanche";
import { friendIds } from "@/lib/social";
import { liftWaitForecast } from "@/lib/liftWaitsServer";
import { ropeReports } from "@/lib/ropeReports";
import { runOpenings } from "@/lib/runOpenings";
import { busiestTrails } from "@/lib/runs";
import { mountainCompletions, trailStats } from "@/lib/stats";
import { mountainStoryPins } from "@/lib/storyPins";
import { STORY_PIN_META } from "@/lib/storyPinsShared";
import { visibleDays } from "@/lib/privacy";
import { snowInches } from "@/lib/snowReportShared";
import { fetchAlpineWeather } from "@/lib/weather";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const m = (await listMountains()).find((x) => x.slug === slug);
  return { title: m?.name ?? "Not found" };
}

export default async function MountainPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  if (!/^[a-z0-9-]+$/.test(slug) || !(await listMountains()).some((m) => m.slug === slug)) notFound();
  const data = await loadMountain(slug);

  const FT = 3.28084;
  let lo = Infinity;
  let hi = -Infinity;
  for (const h of data.grid.heights) {
    if (h < lo) lo = h;
    if (h > hi) hi = h;
  }
  const vert = Math.round((hi - lo) * FT);

  // Who skis here: the most recent season with days at this mountain. The board shows people on
  // the public leaderboard plus you and your friends; every other list respects day visibility.
  const me = await currentUser();
  const [crew, visible] = await Promise.all([me ? friendIds(me.id).then((ids) => [me.id, ...ids]) : Promise.resolve<string[]>([]), visibleDays(me)]);
  const resorts = data.resorts ?? [data.name];
  const curSeason = currentSeasonKey();
  const [west, south, east, north] = data.bbox;
  const [hasCurSeason, latestDay, shownDays, shownDaysCount, boards, liftWaits, pulses, lineCards, storyPins, weather, avalanche, favorites, plans, openings, reports] = await Promise.all([
    prisma.skiDay.findFirst({ where: { resortName: { in: resorts }, flagged: false, seasonKey: curSeason }, select: { id: true } }),
    prisma.skiDay.findFirst({ where: { resortName: { in: resorts }, flagged: false }, orderBy: [{ localDate: "desc" }, { startedAt: "desc" }], select: { seasonKey: true } }),
    prisma.skiDay.findMany({ where: { AND: [{ resortName: { in: resorts }, flagged: false }, visible] }, include: { user: true }, orderBy: [{ localDate: "desc" }, { startedAt: "desc" }], take: 8 }),
    prisma.skiDay.count({ where: { AND: [{ resortName: { in: resorts }, flagged: false }, visible] } }),
    busiestTrails(slug, 12),
    FEATURES.liftQueues ? liftWaitForecast(slug) : [],
    FEATURES.fieldNotes ? mountainPulses(slug, me) : [],
    FEATURES.fieldNotes ? mountainLineCards(slug, me) : [],
    mountainStoryPins(slug, me),
    fetchAlpineWeather((south + north) / 2, (west + east) / 2, hi, { slug, baseEleM: lo, summitEleM: hi }),
    fetchAvalancheBulletin((south + north) / 2, (west + east) / 2),
    me ? favoriteMountains(me.id) : Promise.resolve<string[]>([]),
    me ? skiPlansOnly(me) : null,
    runOpenings(slug),
    ropeReports(slug, me),
  ]);
  const season = hasCurSeason ? curSeason : latestDay?.seasonKey;

  const [seasonDays, trails, crewDays] = await Promise.all([
    season
      ? prisma.skiDay.findMany({
          where: {
            resortName: { in: resorts },
            flagged: false,
            seasonKey: season,
            OR: [{ user: { globalBoard: true } }, ...(crew.length ? [{ userId: { in: crew } }] : [])],
          },
          include: { user: true },
        })
      : Promise.resolve([]),
    season ? trailStats({ mountain: slug, seasonKey: season }, visible) : Promise.resolve(null),
    crew.length
      ? prisma.skiDay.findMany({
          where: { AND: [{ resortName: { in: resorts }, flagged: false, userId: { in: crew } }, visible] },
          distinct: ["userId"],
          select: { userId: true, user: true },
        })
      : Promise.resolve([]),
  ]);

  const byUser = new Map<string, { user: (typeof seasonDays)[number]["user"]; days: typeof seasonDays }>();
  for (const d of seasonDays) byUser.set(d.userId, { user: d.user, days: [...(byUser.get(d.userId)?.days ?? []), d] });
  const board = [...byUser.values()].map((u) => ({ user: u.user, ...totals(u.days) })).sort((a, b) => b.verticalM - a.verticalM);

  // "Ski every run": your progress here (all seasons), and your friends' visible progress for comparison
  const progress = (
    await Promise.all(
      crewDays.map(async ({ userId, user }) => {
        const c = (await mountainCompletions(userId, slug, visible))[0];
        return c ? { user, c } : null;
      }),
    )
  ).filter((x) => x !== null);
  const myProgress = progress.find((p) => p.user.id === me?.id)?.c;
  const friendsProgress = progress.filter((p) => p.user.id !== me?.id).sort((a, b) => b.c.skied - a.c.skied);
  const catalog = runCatalog(data);
  const zoneOptions = [...new Set([...data.peaks.map((p) => p.name), ...catalog.keys()])];
  const pins: MountainPin[] = [
    ...pulses.map((p) => ({
      id: `p-${p.id}`,
      lat: p.lat,
      lon: p.lon,
      label: PULSE_TAG_META[p.tag].label,
      sub: p.zone,
      color: PULSE_TAG_META[p.tag].color,
      kind: "pulse" as const,
    })),
    ...lineCards.map((c) => ({
      id: `l-${c.id}`,
      lat: c.lat,
      lon: c.lon,
      label: c.name,
      sub: `${c.maxPitchDeg}° ${c.aspect}`,
      color: "#f59e0b",
      kind: "line" as const,
    })),
    ...storyPins.map((s) => ({
      id: `s-${s.id}`,
      lat: s.lat,
      lon: s.lon,
      label: s.title,
      sub: STORY_PIN_META[s.category].label,
      color: STORY_PIN_META[s.category].color,
      kind: "story" as const,
    })),
  ];

  return (
    <div className="space-y-8">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-1">
            <h1 className="text-3xl font-bold tracking-tight text-ink sm:text-4xl">{data.name}</h1>
            <FavoriteButton slug={slug} name={data.name} initial={favorites.includes(slug)} signedIn={!!me} />
          </div>
          <p className="num text-xs text-ink-soft">
            {catalog.size} runs · {data.lifts.filter((l) => l.name).length} lifts · {vert.toLocaleString()} ft vertical
          </p>
          {weather && (
            <a href="#forecast" className="num tap text-sm font-medium text-accent hover:underline">
              {snowInches(weather.snowfall24hIn)}″ past 24h · {snowInches(weather.snowfall72hIn)}″ next 3 days
            </a>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link href={`/mountains/${slug}/planner`} className="btn-ghost text-sm">
            <Compass size={14} className="text-accent" aria-hidden /> Tour planner
          </Link>
          {me && (
            <Link href={`/mountains/${slug}/radar`} className="btn-ghost text-sm">
              <Radio size={14} className="text-good" aria-hidden /> Crew radar
            </Link>
          )}
        </div>
      </header>
      <div className="space-y-2">
        <MountainViewer slug={slug} skiedRuns={myProgress?.skiedNames} liftWaits={liftWaits} pins={pins} canDropPin={!!me} />
        <p className="text-xs text-ink-faint">{data.attribution}</p>
      </div>

      {plans && <MountainPlans slug={slug} data={plans} />}

      {(openings || me) && <RunOpenings slug={slug} data={openings} reports={reports} runs={me ? [...catalog].map(([name, difficulty]) => ({ name, difficulty })) : null} />}

      <MountainIntelPanel slug={slug} canPost={!!me} zoneOptions={zoneOptions} weather={weather} avalanche={avalanche} pulses={pulses} lineCards={lineCards} storyPins={storyPins} />

      <LiftWaitPanel lifts={liftWaits} />

      {myProgress && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <section>
            <SectionTitle right="all seasons">Your runs here</SectionTitle>
            <CompletionCard c={myProgress} />
          </section>
          {friendsProgress.length > 0 && (
            <section className="lg:col-span-2">
              <SectionTitle>Friends&apos; progress</SectionTitle>
              <ol className="card divide-y divide-line overflow-hidden">
                {[{ user: me!, c: myProgress }, ...friendsProgress]
                  .sort((a, b) => b.c.skied - a.c.skied)
                  .map((p) => (
                    <li key={p.user.id}>
                      <Link href={`/u/${p.user.username}`} className="flex items-center gap-3 px-4 py-2.5 text-sm transition-colors hover:bg-raised">
                        <Avatar user={p.user} size={26} />
                        <span className="min-w-0 flex-1 truncate">{p.user.id === me?.id ? "You" : p.user.displayName}</span>
                        <span className="h-1.5 w-32 overflow-hidden rounded-full bg-hover" aria-hidden>
                          <span className="block h-full rounded-full bg-accent" style={{ width: `${Math.round((p.c.skied / p.c.total) * 100)}%` }} />
                        </span>
                        <span className="num w-24 text-right">
                          {p.c.skied}
                          <span className="text-ink-faint"> / {p.c.total}</span>
                        </span>
                      </Link>
                    </li>
                  ))}
              </ol>
            </section>
          )}
        </div>
      )}

      {season && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <section>
            <SectionTitle right={seasonLabel(season)}>Top skiers here</SectionTitle>
            <ol className="card space-y-2 p-4">
              {board.slice(0, 8).map((r, i) => (
                <li key={r.user.id}>
                  <Link href={`/u/${r.user.username}`} className="flex items-center gap-3 rounded-lg border border-line bg-raised px-3 py-2.5 text-sm transition-colors hover:border-line-strong hover:bg-hover">
                    <span className={`num w-5 text-right font-semibold ${i < 3 ? "text-accent" : "text-ink-faint"}`}>{String(i + 1).padStart(2, "0")}</span>
                    <Avatar user={r.user} size={28} />
                    <span className="min-w-0 flex-1 truncate font-medium text-ink">{r.user.displayName}</span>
                    <span className="num text-xs text-ink-soft">{r.days}d</span>
                    <span className={`num w-20 text-right font-semibold ${i === 0 ? "text-vert" : "text-ink"}`}>+{feet(r.verticalM)}</span>
                  </Link>
                </li>
              ))}
            </ol>
          </section>
          {trails && trails.trails.length > 0 && (
            <section>
              <SectionTitle>Most skied trails</SectionTitle>
              <ol className="card space-y-2 p-4 text-sm">
                {trails.trails.slice(0, 8).map((t) => (
                  <li key={t.name} className="flex items-center gap-2">
                    <Difficulty level={t.difficulty} size={10} />
                    <span className="min-w-0 truncate">{t.name}</span>
                    <span className="num ml-auto text-ink-soft">×{t.runs}</span>
                  </li>
                ))}
              </ol>
            </section>
          )}
          {trails && trails.lifts.length > 0 && (
            <section>
              <SectionTitle>Busiest lifts</SectionTitle>
              <ol className="card space-y-2 p-4 text-sm">
                {trails.lifts.slice(0, 8).map((l) => (
                  <li key={l.name} className="flex items-center gap-2">
                    <Armchair size={12} className="shrink-0 text-lift" aria-hidden />
                    <span className="min-w-0 truncate">{l.name}</span>
                    <span className="num ml-auto text-ink-soft">×{l.rides}</span>
                  </li>
                ))}
              </ol>
            </section>
          )}
        </div>
      )}

      {boards.length > 0 && (
        <section>
          <SectionTitle right="local legends and most liked runs">Trail leaderboards</SectionTitle>
          <ul className="card grid divide-line overflow-hidden sm:grid-cols-2 sm:[&>li:nth-child(odd)]:border-r">
            {boards.map((b) => (
              <li key={b.trail} className="border-b border-line">
                <Link href={`/mountains/${slug}/runs/${encodeURIComponent(b.trail)}`} className="flex items-center gap-3 px-4 py-2.5 text-sm transition-colors hover:bg-raised">
                  <Difficulty level={b.difficulty} size={10} />
                  <span className="min-w-0 flex-1 truncate">{b.trail}</span>
                  <span className="num text-xs text-ink-faint">{b.runs} runs</span>
                  <span className="num flex w-10 items-center justify-end gap-1 text-xs text-[#f472b6]">
                    {b.topLikes > 0 && (
                      <>
                        <Heart size={11} fill="currentColor" aria-hidden />
                        {b.topLikes}
                      </>
                    )}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {shownDays.length > 0 && (
        <section>
          <SectionTitle right={`${shownDaysCount} total`}>Recent days here</SectionTitle>
          <div className="card divide-y divide-line overflow-hidden">
            {shownDays.map((d) => (
              <DayCard key={d.id} day={d} user={d.user} />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
