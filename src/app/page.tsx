import { ArrowDownRight, ArrowRight, Box, CalendarDays, Compass, Gauge, Globe2, MapPin, Scale, Sparkles, Trophy } from "lucide-react";
import Link from "next/link";
import { DayCard } from "@/components/DayCard";
import { LeaderboardList } from "@/components/LeaderboardList";
import { MilestoneBar } from "@/components/MilestoneBar";
import { SectionTitle, Stat } from "@/components/ui";
import { currentUser } from "@/lib/auth";
import { APP_NAME, TAGLINE } from "@/lib/brand";
import { prisma } from "@/lib/db";
import { leaderboard, seasonsWithData, totals } from "@/lib/days";
import { feet, mph } from "@/lib/format";
import { listMountains } from "@/lib/mountain/registry";
import { currentSeasonKey, seasonLabel } from "@/lib/season";
import { feedDays } from "@/lib/views";

export default async function Home() {
  const [me, seasons, mountains] = await Promise.all([currentUser(), seasonsWithData(), listMountains()]);
  const season = seasons.includes(currentSeasonKey()) ? currentSeasonKey() : (seasons[0] ?? currentSeasonKey());
  const [board, { days: feed, everyone }, myDays] = await Promise.all([
    leaderboard(season, "vertical", "public", { limit: 5, me: me?.id }),
    feedDays(me, 12),
    me ? prisma.skiDay.findMany({ where: { userId: me.id, seasonKey: season, flagged: false } }) : Promise.resolve([]),
  ]);
  const t = totals(myDays);
  const myRank = board.mine?.rank;
  const top = Math.max(0, ...myDays.map((d) => d.maxSpeedMps));

  return (
    <div className="space-y-10">
      {me ? (
        <section className="card overflow-hidden">
          <div className="flex flex-wrap items-end justify-between gap-4 border-b border-line px-5 py-4">
            <div>
              <div className="label">{seasonLabel(season)} season</div>
              <h1 className="mt-1 text-2xl font-semibold tracking-tight">Welcome back, {me.displayName.split(" ")[0]}</h1>
            </div>
            <div className="flex gap-2">
              <Link href={`/u/${me.username}`} className="btn-ghost">
                Season stats
              </Link>
              <Link href="/upload" className="btn-primary">
                Upload a day
              </Link>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-6 p-5 sm:grid-cols-5">
            <div className="col-span-2">
              <Stat label="Vertical" value={feet(t.verticalM)} unit="ft" icon={ArrowDownRight} accent="var(--color-vert)" size="lg" />
            </div>
            <Stat label="Days" value={String(t.days)} icon={CalendarDays} />
            <Stat label="Top speed" value={mph(top)} unit="mph" icon={Gauge} accent="var(--color-speed)" />
            <Stat label="World rank" value={myRank ? `#${myRank}` : "–"} icon={Trophy} sub={myRank ? `of ${board.total}` : "Upload to rank"} />
          </div>
          <div className="border-t border-line px-5 py-4">
            <MilestoneBar verticalM={t.verticalM} />
          </div>
        </section>
      ) : (
        <section className="relative overflow-hidden rounded-2xl border border-line bg-surface px-6 py-14 sm:px-12">
          <div className="pointer-events-none absolute -top-24 -right-24 h-80 w-80 rounded-full bg-accent/10 blur-3xl" />
          <div className="relative max-w-xl">
            <div className="label text-accent">Every turn, counted</div>
            <h1 className="mt-3 text-4xl font-semibold tracking-tight sm:text-5xl">{APP_NAME}</h1>
            <p className="mt-4 text-lg text-ink-soft">{TAGLINE} Import from Slopes, Garmin, Strava or any GPX file and get run-by-run stats, named trails and a 3D replay of your day.</p>
            <div className="mt-8 flex flex-wrap gap-2">
              <Link href="/login" className="btn-primary">
                Get started <ArrowRight size={15} aria-hidden />
              </Link>
              <Link href="/leaderboard" className="btn-ghost">
                Leaderboard
              </Link>
            </div>
          </div>
        </section>
      )}

      {/* Quick-launch studio hub */}
      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <Link href="/explore" className="card group flex items-center gap-3 p-4 transition-colors hover:border-line-strong hover:bg-raised">
          <Globe2 size={18} className="shrink-0 text-accent" aria-hidden />
          <div className="min-w-0">
            <div className="text-sm font-semibold group-hover:text-accent">Global 3D Atlas</div>
            <div className="text-xs text-ink-soft">4,900+ resorts &amp; BC</div>
          </div>
        </Link>
        <Link href="/challenges" className="card group flex items-center gap-3 p-4 transition-colors hover:border-line-strong hover:bg-raised">
          <Trophy size={18} className="shrink-0 text-warn" aria-hidden />
          <div className="min-w-0">
            <div className="text-sm font-semibold group-hover:text-accent">Crew Challenges</div>
            <div className="text-xs text-ink-soft">Season goals &amp; clubs</div>
          </div>
        </Link>
        <Link href="/trips/plan" className="card group flex items-center gap-3 p-4 transition-colors hover:border-line-strong hover:bg-raised">
          <Compass size={18} className="shrink-0 text-accent" aria-hidden />
          <div className="min-w-0">
            <div className="text-sm font-semibold group-hover:text-accent">Crew Trip Planner</div>
            <div className="text-xs text-ink-soft">Vote on 3D resorts</div>
          </div>
        </Link>
        <Link href={me ? "/fit" : "/login?next=/fit"} className="card group flex items-center gap-3 p-4 transition-colors hover:border-line-strong hover:bg-raised">
          <Sparkles size={18} className="shrink-0 text-accent" aria-hidden />
          <div className="min-w-0">
            <div className="text-sm font-semibold group-hover:text-accent">3D Fit Studio</div>
            <div className="text-xs text-ink-soft">Exact hex ski fits</div>
          </div>
        </Link>
        <Link href="/mountains/compare" className="card group flex items-center gap-3 p-4 transition-colors hover:border-line-strong hover:bg-raised">
          <Scale size={18} className="shrink-0 text-accent" aria-hidden />
          <div className="min-w-0">
            <div className="text-sm font-semibold group-hover:text-accent">Compare 3D</div>
            <div className="text-xs text-ink-soft">Terrain DNA &amp; waits</div>
          </div>
        </Link>
      </section>

      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_340px]">
        <section>
          <SectionTitle right={everyone ? "Everyone" : "You and people you follow"}>Recent days</SectionTitle>
          <div className="card divide-y divide-line overflow-hidden">
            {feed.map((d) => (
              <DayCard key={d.id} day={d} user={d.user} />
            ))}
            {feed.length === 0 && <p className="p-6 text-center text-sm text-ink-soft">Nothing yet.</p>}
          </div>
          {me && everyone && <p className="mt-3 text-xs text-ink-faint">Follow skiers from their profile to make this your friends feed.</p>}
        </section>

        <aside className="space-y-8">
          <section>
            <SectionTitle
              right={
                <Link href="/leaderboard" className="hover:text-ink">
                  All →
                </Link>
              }
            >
              Top vertical · {seasonLabel(season)}
            </SectionTitle>
            <LeaderboardList rows={board.rows} mine={board.mine} metric="vertical" compact />
          </section>

          {mountains.length > 0 && (
            <section>
              <SectionTitle
                right={
                  <Link href="/mountains" className="hover:text-ink">
                    All {mountains.length} →
                  </Link>
                }
              >
                3D mountains
              </SectionTitle>
              <ul className="card divide-y divide-line overflow-hidden">
                {mountains.slice(0, 8).map((m) => (
                  <li key={m.slug}>
                    <Link href={`/mountains/${m.slug}`} className="flex items-center gap-3 px-4 py-3 text-sm transition-colors hover:bg-raised">
                      <Box size={15} className="shrink-0 text-accent" aria-hidden />
                      <span className="flex-1 truncate">{m.name}</span>
                      <MapPin size={13} className="text-ink-faint" aria-hidden />
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </aside>
      </div>
    </div>
  );
}
