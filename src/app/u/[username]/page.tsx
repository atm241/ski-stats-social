import { AlertTriangle, ArrowDownRight, Box, CalendarDays, Compass, ExternalLink, Gauge, Globe2, Hash, MapPin, Route, Timer, TrendingUp, Armchair } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { unblockAction } from "@/app/actions";
import { Avatar } from "@/components/Avatar";
import { DayCard } from "@/components/DayCard";
import { FitBadge } from "@/components/FitBadge";
import { FollowButton } from "@/components/FollowButton";
import { MilestoneBar } from "@/components/MilestoneBar";
import { PersonalBests } from "@/components/PersonalBests";
import { SafetyActions } from "@/components/SafetyActions";
import { CompletionList } from "@/components/Completion";
import { SeasonChart } from "@/components/SeasonChart";
import { Difficulty, DIFFICULTY_COLOR, DIFFICULTY_NAME, DIFFICULTY_ORDER, SectionTitle, Stat } from "@/components/ui";
import { primaryGearLink } from "@/lib/affiliates";
import { currentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { duration, feet, miles, mph } from "@/lib/format";
import { buildSkiPassport } from "@/lib/passport";
import { effectiveTier } from "@/lib/plans";
import { visibleDays } from "@/lib/privacy";
import { userQuiver } from "@/lib/quiver";
import { hasBlocked } from "@/lib/safety";
import { seasonLabel } from "@/lib/season";
import { parseSkierKit } from "@/lib/skierKit";
import { trailStats } from "@/lib/stats";
import { formatDateRange } from "@/lib/tripCluster";
import { loadProfile } from "@/lib/views";

export async function generateMetadata({ params }: { params: Promise<{ username: string }> }) {
  const { username } = await params;
  const u = await prisma.user.findUnique({ where: { username }, select: { displayName: true } });
  return { title: u ? `${u.displayName} (@${username})` : "Not found" };
}

export default async function ProfilePage({ params, searchParams }: { params: Promise<{ username: string }>; searchParams: Promise<{ season?: string }> }) {
  const { username } = await params;
  const sp = await searchParams;
  const me = await currentUser();
  const profile = await loadProfile(username, me, sp.season);
  if (!profile) {
    if (!(await hasBlocked(me, username))) notFound();
    return (
      <div className="mx-auto max-w-sm space-y-4 pt-14 text-center">
        <h1 className="text-xl font-bold tracking-tight">You blocked @{username}</h1>
        <p className="text-sm text-ink-soft">You don&apos;t see each other anywhere on Gapr. If you unblock them, you&apos;ll each have to follow the other again.</p>
        <form action={unblockAction.bind(null, username)}>
          <button className="btn-ghost">Unblock</button>
        </form>
      </div>
    );
  }
  const { user, isMe, seasons, season, days, allDays, counted, totals: t, lifetime: allTime, following, completions, trips } = profile;
  const counts = { followers: profile.followers, following: profile.followingCount };
  const runs = counted.reduce((a, d) => a + d.runCount, 0);
  const topSpeed = Math.max(0, ...counted.map((d) => d.maxSpeedMps));
  const visibleCounted = days.filter((d) => !d.flagged);
  const visibleLifts = visibleCounted.reduce((a, d) => a + d.liftCount, 0);
  const visibleLiftWait = visibleCounted.reduce((a, d) => a + d.liftWaitS, 0);
  const [trails, passport, quiver] = await Promise.all([
    trailStats({ userId: user.id, seasonKey: season }, await visibleDays(me)),
    buildSkiPassport(allDays),
    userQuiver(user.id),
  ]);
  const activeQuiver = quiver.filter((g) => !g.retired);
  const dueForWax = isMe ? activeQuiver.filter((g) => g.needsWax) : [];
  const tier = effectiveTier(user);

  const resorts = new Map<string, { name: string; days: number; verticalM: number }>();
  for (const d of visibleCounted) {
    if (!d.resortId || d.kind === "backcountry") continue;
    const r = resorts.get(d.resortId) ?? { name: d.resortName!, days: 0, verticalM: 0 };
    r.days++;
    r.verticalM += d.verticalM;
    resorts.set(d.resortId, r);
  }
  const diffTotal = Object.values(trails.byDifficulty).reduce((a, b) => a + b, 0);

  return (
    <div className="space-y-8">
      <header className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <Avatar user={user} size={64} />
        <div className="min-w-0 flex-1 basis-56">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-3xl font-bold tracking-tight">{user.displayName}</h1>
            {tier === "founder" && (
              <span className="inline-flex items-center gap-1 rounded-md border border-accent/40 bg-accent/15 px-2 py-0.5 text-xs font-semibold text-accent">
                Founder{user.founderNumber ? ` #${user.founderNumber}` : ""}
              </span>
            )}
            {tier === "winter" && (
              <span className="chip text-xs font-medium text-accent">Winter Pass</span>
            )}
          </div>
          <p className="num mt-1 text-sm text-ink-soft">
            @{user.username} · {feet(allTime.verticalM)} ft lifetime · {allTime.days} {allTime.days === 1 ? "day" : "days"} · {counts.followers} {counts.followers === 1 ? "follower" : "followers"} · {counts.following} following
          </p>
          {user.kit && <FitBadge kit={parseSkierKit(user.kit)} />}
          {!isMe && me && (
            <div className="mt-2">
              <SafetyActions username={user.username} targetType="user" targetId={user.id} block />
            </div>
          )}
        </div>
        {profile.canFollow && <FollowButton username={user.username} following={following} />}
        {visibleCounted.length > 0 && (
          <Link href={`/u/${user.username}/wrapped/${season}`} className="btn-ghost">
            {seasonLabel(season)} Wrapped
          </Link>
        )}
        {isMe && (
          <Link href="/upload" className="btn-primary">
            Upload days
          </Link>
        )}
      </header>

      {isMe && dueForWax.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-warn/30 bg-warn/10 px-4 py-3 text-sm">
          <div className="flex items-center gap-2 text-warn">
            <AlertTriangle size={15} className="shrink-0" aria-hidden />
            <span>
              <strong>Time for a wax:</strong>{" "}
              {dueForWax.map((g) => `${g.name} (${feet(g.verticalSinceWaxM)} ft / ${g.daysSinceWax}d)`).join(", ")}
            </span>
          </div>
          <Link href="/settings?section=gear" className="text-xs font-medium text-ink hover:text-accent">
            Log a wax →
          </Link>
        </div>
      )}

      {seasons.length > 1 && (
        <nav className="flex gap-1 border-b border-line">
          {seasons.map((s) => (
            <Link key={s} href={`/u/${user.username}?season=${s}`} className={`-mb-px border-b-2 px-3 py-2 text-sm ${s === season ? "border-accent text-ink" : "border-transparent text-ink-soft hover:text-ink"}`}>
              {seasonLabel(s)}
            </Link>
          ))}
        </nav>
      )}

      <section className="card p-5">
        <div className="grid grid-cols-2 gap-x-6 gap-y-6 sm:grid-cols-4 lg:grid-cols-8">
          <div className="col-span-2">
            <Stat label={`${seasonLabel(season)} vertical`} value={feet(t.verticalM)} unit="ft" icon={ArrowDownRight} accent="var(--color-vert)" size="lg" />
          </div>
          <Stat label="Days" value={String(t.days)} icon={CalendarDays} />
          <Stat label="Runs" value={String(runs)} icon={Hash} />
          <Stat label="Top speed" value={mph(topSpeed)} unit="mph" icon={Gauge} accent="var(--color-speed)" />
          <Stat label="Distance" value={miles(t.distanceM)} unit="mi" icon={Route} />
          <Stat label="Ski time" value={duration(t.skiTimeS * 1000)} icon={Timer} />
          {t.uphillM > 0 ? <Stat label="Uphill" value={feet(t.uphillM)} unit="ft" icon={TrendingUp} accent="var(--color-uphill)" /> : <Stat label="Resorts" value={String(t.resorts)} icon={MapPin} />}
        </div>
        <div className="mt-6 border-t border-line pt-5">
          <MilestoneBar verticalM={t.verticalM} />
        </div>
      </section>

      {visibleCounted.length > 0 && (
        <section className="card p-5">
          <SectionTitle right={t.days > 0 ? <span className="num">{feet(t.verticalM / t.days)} ft / day avg</span> : undefined}>Vertical by day</SectionTitle>
          <SeasonChart days={days.map((d) => ({ id: d.id, localDate: d.localDate, resortName: d.resortName, verticalM: d.verticalM, runCount: d.runCount, flagged: d.flagged }))} />
        </section>
      )}

      {visibleCounted.length > 0 && (
        <section>
          <SectionTitle>Personal bests</SectionTitle>
          <PersonalBests days={visibleCounted} />
        </section>
      )}

      {trips.length > 0 && (
        <section>
          <SectionTitle right={`${trips.length} ${trips.length === 1 ? "trip" : "trips"}`}>
            <span className="inline-flex items-center gap-1.5">
              <Compass size={13} aria-hidden /> Trip chapters
            </span>
          </SectionTitle>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {trips.slice(0, 6).map((tr) => (
              <Link key={tr.id} href={`/trips/${tr.id}`} className="card p-4 transition-colors hover:border-line-strong hover:bg-raised">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="truncate font-medium">{tr.title}</div>
                    <div className="num mt-0.5 text-xs text-ink-soft">
                      {formatDateRange(tr.startDate, tr.endDate)} · {tr.dayCount} {tr.dayCount === 1 ? "day" : "days"}
                    </div>
                  </div>
                  {tr.mountain && <Box size={15} className="mt-0.5 shrink-0 text-accent" aria-hidden />}
                </div>
                <div className="num mt-3 flex items-baseline justify-between border-t border-line pt-2.5 text-xs">
                  <span className="font-semibold text-vert">+{feet(tr.verticalM)} ft</span>
                  <span className="text-ink-faint">{tr.runCount} runs</span>
                </div>
              </Link>
            ))}
          </div>
        </section>
      )}

      {completions.length > 0 && (
        <section>
          <SectionTitle right="all seasons">Runs skied</SectionTitle>
          <CompletionList items={completions} />
        </section>
      )}

      {activeQuiver.length > 0 && (
        <section>
          <SectionTitle
            right={
              isMe ? (
                <Link href="/settings?section=gear" className="text-accent hover:underline">
                  Manage gear →
                </Link>
              ) : (
                `${activeQuiver.length} active`
              )
            }
          >
            Skis &amp; gear
          </SectionTitle>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {activeQuiver.map((g) => (
              <div key={g.id} className="card flex flex-col justify-between gap-2 p-4">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="truncate font-semibold">{g.name}</span>
                    {g.isDefault && <span className="chip text-xs! text-accent">Daily driver</span>}
                  </div>
                  <div className="mt-0.5 text-xs text-ink-soft capitalize">
                    {g.kind}
                    {g.lengthCm ? ` · ${g.lengthCm} cm` : ""}
                    {g.waistMm ? ` · ${g.waistMm} mm` : ""}
                  </div>
                </div>
                <div className="num flex items-baseline justify-between border-t border-line pt-2 text-xs">
                  <span className="font-medium text-vert">{feet(g.totalVerticalM)} ft</span>
                  <div className="flex items-center gap-2.5">
                    <span className="text-ink-faint">{g.totalDays} {g.totalDays === 1 ? "day" : "days"}</span>
                    <a
                      href={primaryGearLink(g).href}
                      target="_blank"
                      rel="sponsored noopener noreferrer"
                      className="inline-flex items-center gap-1 font-sans text-ink-soft transition-colors hover:text-accent"
                    >
                      View gear <ExternalLink size={10} aria-hidden />
                    </a>
                  </div>
                </div>
              </div>
            ))}
          </div>
          <p className="mt-2 text-xs text-ink-faint">
            Gear links help keep Gapr free and ad-free. Some retailer links may earn Gapr a small commission at no extra cost to you.
          </p>
        </section>
      )}

      {passport.resortsVisited > 0 && (
        <section className="card p-5">
          <SectionTitle right={`${passport.resortsVisited} of ${passport.totalGlobalResorts.toLocaleString()} resorts · ${passport.countriesVisited} ${passport.countriesVisited === 1 ? "country" : "countries"}`}>
            <span className="inline-flex items-center gap-1.5">
              <Globe2 size={13} aria-hidden /> Global ski passport
            </span>
          </SectionTitle>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {passport.countries.map((c) => (
              <div key={c.country} className="space-y-1.5">
                <div className="text-xs font-semibold tracking-wide text-ink-soft uppercase">
                  {c.country} <span className="num text-ink-faint">({c.resorts.length})</span>
                </div>
                <ul className="space-y-1 text-sm">
                  {c.resorts.map((r) => (
                    <li key={r.name} className="flex items-center gap-2">
                      {r.mountainSlug ? (
                        <Link href={`/mountains/${r.mountainSlug}`} className="inline-flex min-w-0 flex-1 items-center gap-1.5 truncate text-ink hover:text-accent">
                          <Box size={12} className="shrink-0 text-accent" aria-hidden />
                          <span className="truncate">{r.name}</span>
                        </Link>
                      ) : (
                        <span className="min-w-0 flex-1 truncate text-ink-soft">{r.name}</span>
                      )}
                      <span className="num shrink-0 text-xs text-ink-faint">{r.days}d</span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </section>
      )}

      {trails.mappedDays > 0 && (
        <section className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          <div className="card p-5">
            <SectionTitle>Terrain mix</SectionTitle>
            <div className="flex h-2.5 gap-0.5 overflow-hidden rounded-full">
              {DIFFICULTY_ORDER.filter((d) => trails.byDifficulty[d]).map((d) => (
                <div key={d} style={{ flexGrow: trails.byDifficulty[d], background: DIFFICULTY_COLOR[d] }} />
              ))}
            </div>
            <ul className="mt-4 space-y-2 text-sm">
              {DIFFICULTY_ORDER.filter((d) => trails.byDifficulty[d]).map((d) => (
                <li key={d} className="flex items-center gap-2">
                  <Difficulty level={d} size={10} />
                  <span className="text-ink-soft">{DIFFICULTY_NAME[d]}</span>
                  <span className="num ml-auto">{feet(trails.byDifficulty[d])} ft</span>
                  <span className="num w-10 text-right text-xs text-ink-faint">{Math.round((trails.byDifficulty[d] / diffTotal) * 100)}%</span>
                </li>
              ))}
            </ul>
            <p className="mt-4 text-xs text-ink-faint">By vertical, from {trails.mappedDays} day{trails.mappedDays === 1 ? "" : "s"} at resorts with trail maps.</p>
          </div>
          <div className="card p-5">
            <SectionTitle>Most skied trails</SectionTitle>
            <ol className="space-y-2 text-sm">
              {trails.trails.slice(0, 8).map((r) => (
                <li key={r.mountain + r.name} className="flex items-center gap-2">
                  <Difficulty level={r.difficulty} size={10} />
                  <span className="min-w-0 truncate">{r.name}</span>
                  <span className="num ml-auto shrink-0 text-ink-soft">×{r.runs}</span>
                </li>
              ))}
            </ol>
          </div>
          <div className="card p-5">
            <SectionTitle right={<span className="num">{visibleLifts} rides · {duration(visibleLiftWait * 1000)} in line</span>}>Lifts</SectionTitle>
            <ol className="space-y-2 text-sm">
              {trails.lifts.slice(0, 8).map((l) => (
                <li key={l.mountain + l.name} className="flex items-center gap-2">
                  <Armchair size={12} className="shrink-0 text-lift" aria-hidden />
                  <span className="min-w-0 truncate">{l.name}</span>
                  <span className="num ml-auto shrink-0 text-ink-soft">×{l.rides}</span>
                </li>
              ))}
            </ol>
          </div>
        </section>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_300px]">
        <section>
          <SectionTitle right={`${days.length} days`}>{seasonLabel(season)} days</SectionTitle>
          <div className="card divide-y divide-line overflow-hidden">
            {days.length === 0 && <p className="p-6 text-center text-sm text-ink-soft">No days yet this season.</p>}
            {days.map((d) => (
              <DayCard key={d.id} day={d} />
            ))}
          </div>
        </section>
        <aside>
          <SectionTitle>Resorts</SectionTitle>
          <ul className="card divide-y divide-line overflow-hidden text-sm">
            {[...resorts.values()]
              .sort((a, b) => b.days - a.days)
              .map((r) => (
                <li key={r.name} className="flex items-center gap-3 px-4 py-3">
                  <MapPin size={14} className="shrink-0 text-ink-faint" aria-hidden />
                  <span className="min-w-0 flex-1 truncate">{r.name}</span>
                  <span className="num shrink-0 text-xs text-ink-soft">
                    {r.days}d · {Math.round((r.verticalM * 3.28084) / 1000)}k ft
                  </span>
                </li>
              ))}
            {resorts.size === 0 && <li className="px-4 py-3 text-ink-soft">None yet.</li>}
          </ul>
        </aside>
      </div>
    </div>
  );
}
