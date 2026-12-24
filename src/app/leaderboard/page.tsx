import Link from "next/link";
import { LeaderboardList, METRIC_BLURB, METRIC_LABEL } from "@/components/LeaderboardList";
import { currentUser } from "@/lib/auth";
import { leaderboard, METRICS, seasonsWithData, type Metric } from "@/lib/days";
import { currentSeasonKey, seasonLabel } from "@/lib/season";
import { friendIds } from "@/lib/social";

export const metadata = { title: "Leaderboard" };

export default async function LeaderboardPage({ searchParams }: { searchParams: Promise<{ season?: string; metric?: string; scope?: string }> }) {
  const sp = await searchParams;
  const [seasons, me] = await Promise.all([seasonsWithData(), currentUser()]);
  const season = sp.season && seasons.includes(sp.season) ? sp.season : seasons.includes(currentSeasonKey()) ? currentSeasonKey() : (seasons[0] ?? currentSeasonKey());
  const metric: Metric = METRICS.includes(sp.metric as Metric) ? (sp.metric as Metric) : "vertical";
  const friends = me && sp.scope === "friends" ? [me.id, ...(await friendIds(me.id))] : undefined; // mutual follows
  const { rows, mine, total } = await leaderboard(season, metric, friends ?? "public", { me: me?.id });

  const href = (o: { s?: string; m?: Metric; scope?: string }) => `/leaderboard?season=${o.s ?? season}&metric=${o.m ?? metric}${(o.scope ?? sp.scope) === "friends" ? "&scope=friends" : ""}`;
  const metricTab = (active: boolean) =>
    `-mb-px flex items-end border-b-2 pb-2.5 text-sm font-medium whitespace-nowrap transition-colors sm:text-[15px] pointer-coarse:min-h-11 ${
      active ? "border-accent text-ink" : "border-transparent text-ink-soft hover:text-ink"
    }`;
  const pillTab = (active: boolean) => `tap shrink-0 rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${active ? "bg-hover text-ink" : "text-ink-soft hover:text-ink"}`;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <span className="label text-accent">{seasonLabel(season)} Season</span>
          <h1 className="mt-1 text-3xl font-bold tracking-tight text-ink">Leaderboard</h1>
          <p className="mt-1 text-sm text-ink-soft">{METRIC_BLURB[metric]}</p>
        </div>
      </div>

      <nav aria-label="Ranking" className="flex justify-between border-b border-line sm:justify-start sm:gap-6">
        {METRICS.map((m) => (
          <Link key={m} href={href({ m })} aria-current={m === metric ? "page" : undefined} className={metricTab(m === metric)}>
            {METRIC_LABEL[m]}
          </Link>
        ))}
      </nav>

      <div className="flex flex-wrap items-center gap-3">
        {me && (
          <div className="flex rounded-lg border border-line bg-surface p-0.5">
            <Link href={href({ scope: "all" })} aria-current={sp.scope !== "friends" ? "true" : undefined} className={pillTab(sp.scope !== "friends")}>
              Public
            </Link>
            <Link href={href({ scope: "friends" })} aria-current={sp.scope === "friends" ? "true" : undefined} className={pillTab(sp.scope === "friends")}>
              Friends
            </Link>
          </div>
        )}
        <div className="ml-auto flex gap-1">
          {seasons.map((s) => (
            <Link key={s} href={href({ s })} aria-current={s === season ? "true" : undefined} className={pillTab(s === season)}>
              {seasonLabel(s)}
            </Link>
          ))}
        </div>
      </div>

      {me && !friends && !me.globalBoard && (
        <p className="card px-4 py-3 text-sm text-ink-soft">
          You&apos;re not on the public board. Your friends see your stats either way;{" "}
          <Link href="/settings?section=privacy" className="text-accent hover:text-accent-strong">
            join it in Settings
          </Link>{" "}
          if you want to rank against everyone.
        </p>
      )}
      <LeaderboardList rows={rows} mine={mine} metric={metric} />
      {total > rows.length && <p className="text-xs text-ink-faint">Top {rows.length} of {total.toLocaleString()}.</p>}
      {friends && friends.length === 1 && <p className="text-sm text-ink-soft">Your friends board shows people you follow who follow you back.</p>}
      <p className="text-xs text-ink-faint">Seasons run July–June (southern-hemisphere winters count toward the upcoming season). Flagged days are excluded.</p>
    </div>
  );
}
