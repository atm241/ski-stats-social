import { Trophy } from "lucide-react";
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
    `shrink-0 rounded-lg border px-3.5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
      active ? "border-accent bg-accent-dim text-accent" : "border-line bg-raised text-ink-soft hover:border-line-strong hover:bg-hover hover:text-ink"
    }`;
  const pillTab = (active: boolean) => `shrink-0 rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${active ? "bg-hover text-ink" : "text-ink-soft hover:text-ink"}`;

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <span className="label text-accent">{seasonLabel(season)} Season</span>
          <h1 className="mt-1 text-3xl font-bold tracking-tight text-ink">Leaderboard</h1>
          <p className="mt-1 text-sm text-ink-soft">{METRIC_BLURB[metric]}</p>
        </div>
        <Link href="/challenges" className="btn-ghost text-sm">
          <Trophy size={14} className="text-warn" aria-hidden /> Crew Challenges →
        </Link>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <div className="flex max-w-full flex-wrap items-center gap-1.5" role="tablist" aria-label="Ranking">
          {METRICS.map((m) => (
            <Link key={m} href={href({ m })} role="tab" aria-selected={m === metric} className={metricTab(m === metric)}>
              {METRIC_LABEL[m]}
            </Link>
          ))}
        </div>
        {me && (
          <div className="flex rounded-lg border border-line bg-surface p-0.5">
            <Link href={href({ scope: "all" })} className={pillTab(sp.scope !== "friends")}>
              Public
            </Link>
            <Link href={href({ scope: "friends" })} className={pillTab(sp.scope === "friends")}>
              Friends
            </Link>
          </div>
        )}
        <div className="ml-auto flex gap-1">
          {seasons.map((s) => (
            <Link key={s} href={href({ s })} className={pillTab(s === season)}>
              {seasonLabel(s)}
            </Link>
          ))}
        </div>
      </div>

      {me && !friends && !me.globalBoard && (
        <p className="card px-4 py-3 text-sm text-ink-soft">
          You&apos;re not on the public board. Your friends see your stats either way;{" "}
          <Link href="/settings#leaderboards" className="text-accent hover:text-accent-strong">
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
