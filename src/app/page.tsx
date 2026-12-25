import { ChevronRight, ExternalLink, Upload, UserPlus } from "lucide-react";
import Link from "next/link";
import { Avatar } from "@/components/Avatar";
import type { DifficultyKey, FeedDayItem, FeedElevationSegment } from "@/components/FeedHeroCard";
import { FeedView } from "@/components/FeedView";
import { PlansStrip } from "@/components/PlansStrip";
import { normDifficulty } from "@/components/ui";
import type { StoredTrack } from "@/lib/analysis/process";
import type { Segment } from "@/lib/analysis/types";
import { currentUser } from "@/lib/auth";
import { fetchAvalancheBulletin } from "@/lib/avalanche";
import { DANGER_META, type AvalancheBulletin, type DangerLevel } from "@/lib/avalancheShared";
import { prisma } from "@/lib/db";
import { leaderboard, seasonsWithData, totals } from "@/lib/days";
import { favoriteMountains } from "@/lib/favorites";
import { feet, milestoneProgress, toFeet } from "@/lib/format";
import { dayMap } from "@/lib/mountain/maps";
import { listMountains, loadMountain } from "@/lib/mountain/registry";
import { trackFor } from "@/lib/privacy";
import { buildRoutePreview } from "@/lib/routePreview";
import { currentSeasonKey, seasonLabel } from "@/lib/season";
import { skiPlansOnly } from "@/lib/skiPlans";
import { snowReport } from "@/lib/snowReport";
import { snowInches, sortBySnow } from "@/lib/snowReportShared";
import { daySocial, feedDays } from "@/lib/views";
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

/** Don't hold the page up for a snow report that isn't in memory yet. */
const SNOW_WAIT_MS = 1000;
const MAX_FAVORITES = 5;

export default async function Home() {
  const [me, seasons, mountains] = await Promise.all([currentUser(), seasonsWithData(), listMountains()]);
  const season = seasons.includes(currentSeasonKey()) ? currentSeasonKey() : (seasons[0] ?? currentSeasonKey());
  const [board, { days: feed, everyone }, myDays, plans, anyDay] = await Promise.all([
    leaderboard(season, "vertical", "public", { limit: 5, me: me?.id }),
    feedDays(me, 12),
    me ? prisma.skiDay.findMany({ where: { userId: me.id, seasonKey: season, flagged: false } }) : Promise.resolve([]),
    me ? skiPlansOnly(me) : null,
    me ? prisma.skiDay.findFirst({ where: { userId: me.id }, select: { id: true } }) : null,
  ]);

  const feedIds = feed.map((d) => d.id);
  const feedMetaRows = feedIds.length
    ? await prisma.skiDay.findMany({
        where: { id: { in: feedIds } },
        select: {
          id: true,
          track: true,
          segments: true,
          runs: { select: { difficulty: true } },
        },
      })
    : [];

  const socialByDay = await daySocial(feed, me);
  const metaByDay = new Map(feedMetaRows.map((r) => [r.id, r]));

  const resortToSlug = new Map<string, string>();
  for (const m of mountains) {
    resortToSlug.set(m.name, m.slug);
    for (const r of m.resorts) resortToSlug.set(r, m.slug);
  }

  const feedItems: FeedDayItem[] = feed.map((d) => {
    const meta = metaByDay.get(d.id);
    const social = socialByDay.get(d.id);
    const difficulties: Partial<Record<DifficultyKey, number>> = {};
    if (meta?.runs) {
      for (const r of meta.runs) {
        const key = normDifficulty(r.difficulty) as DifficultyKey | null;
        if (key) difficulties[key] = (difficulties[key] ?? 0) + 1;
      }
    }
    const slug = d.resortName ? (resortToSlug.get(d.resortName) ?? null) : null;
    // other people's tracks lose their ends here, as everywhere else (Settings → Privacy)
    const track = meta ? trackFor(JSON.parse(meta.track) as StoredTrack, d.user, me) : null;
    const map = slug && track && meta ? dayMap(track, JSON.parse(meta.segments) as Segment[], slug) : null;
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
      firstPhotoId: social?.photos[0]?.id ?? null,
      commentCount: social?.commentCount ?? 0,
      kudosCount: social?.kudos.count ?? 0,
      likedByMe: social?.kudos.liked ?? false,
      mountainSlug: slug,
      profile: meta?.segments ? parseProfile(meta.segments) : [],
      map,
      routePreview: map ? null : buildRoutePreview(track, meta?.segments),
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

  // Favorites, snowiest first.
  const starred = new Set(me ? await favoriteMountains(me.id) : []);
  const report = starred.size ? await snowReport(SNOW_WAIT_MS) : null;
  const snow = new Map(report?.mountains.map((m) => [m.slug, m]));
  const favorites = sortBySnow(mountains.filter((m) => starred.has(m.slug)), snow, "next");

  const focusMountainSlug =
    homeMountain?.slug ??
    favorites[0]?.slug ??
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
            <h1 className="text-3xl font-bold tracking-tight text-ink sm:text-4xl">Your crew&apos;s ski days in one place</h1>
            <p className="text-base leading-relaxed text-ink-soft">
              Bring in days from Slopes, Garmin, Strava or your watch. Replay them in 3D, compare with friends, and see where it&apos;s snowing next.
            </p>
            <div className="flex flex-wrap gap-2.5 pt-2">
              <Link href="/login" className="btn-primary font-semibold">
                Sign in or create an account
              </Link>
              <Link href="/mountains" className="btn-ghost">
                See the mountains
              </Link>
            </div>
          </div>
        </section>
      )}

      {me && (!anyDay || everyone) && <FirstSteps hasDays={!!anyDay} hasFriends={!everyone} />}

      {/* Main Feed + Conditions & Standings Rail */}
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
        <div className="lg:col-span-8">
          {plans && <PlansStrip data={plans} />}
          <FeedView days={feedItems} everyone={everyone} signedIn={!!me} viewerId={me?.id ?? null} />
        </div>

        <aside className="flex flex-col gap-5 lg:col-span-4">
          {favorites.length > 0 && (
            <section className="card p-5">
              <header className="flex items-center justify-between gap-2">
                <h2 className="text-base font-semibold tracking-tight text-ink">Your mountains</h2>
                <Link href="/mountains" className="text-xs font-medium text-accent hover:text-accent-strong">
                  Forecasts →
                </Link>
              </header>
              <ul className="mt-2 divide-y divide-line">
                {favorites.slice(0, MAX_FAVORITES).map((m) => {
                  const s = snow.get(m.slug);
                  return (
                    <li key={m.slug}>
                      <Link href={`/mountains/${m.slug}#forecast`} className="flex items-baseline justify-between gap-3 py-2.5 text-sm hover:text-accent">
                        <span className="min-w-0 truncate font-medium">{m.name}</span>
                        {s && (
                          <span className="num shrink-0 text-xs text-ink-soft">
                            <strong className={`text-sm font-semibold ${(s.next72In ?? 0) > 0.05 ? "text-vert" : ""}`}>{snowInches(s.next72In)}″</strong> next 3 days
                          </span>
                        )}
                      </Link>
                    </li>
                  );
                })}
              </ul>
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
                    className="inline-flex items-center rounded px-2 py-0.5 text-xs font-bold"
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
                    className="inline-flex items-center gap-1 text-xs font-medium text-accent hover:underline"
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
                    <div className="text-xs font-medium text-ink-soft">Temp</div>
                    <div className="num mt-0.5 text-sm font-semibold text-ink">{weather.tempF}°</div>
                  </div>
                  <div className="px-1">
                    <div className="text-xs font-medium text-ink-soft">Wind</div>
                    <div className="num mt-0.5 text-sm font-semibold text-ink">{weather.windMph}</div>
                  </div>
                  <div className="px-1">
                    <div className="text-xs font-medium text-ink-soft">Past 24h</div>
                    <div className={`num mt-0.5 text-sm font-semibold ${weather.snowfall24hIn > 0 ? "text-good" : "text-ink"}`}>
                      {weather.snowfall24hIn > 0 ? `+${weather.snowfall24hIn}` : weather.snowfall24hIn}&Prime;
                    </div>
                  </div>
                  <div className="px-1">
                    <div className="text-xs font-medium text-ink-soft">Next 72h</div>
                    <div className={`num mt-0.5 text-sm font-semibold ${weather.snowfall72hIn > 0 ? "text-vert" : "text-ink"}`}>
                      {weather.snowfall72hIn > 0 ? `+${weather.snowfall72hIn}` : weather.snowfall72hIn}&Prime;
                    </div>
                  </div>
                </div>
                {weather.snow24FromSnotel && (
                  <p className="text-xs text-ink-faint">24h total verified by nearby SNOTEL station.</p>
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

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3 text-xs">
              <Link href="/mountains" className="font-medium text-ink-soft hover:text-ink">
                All {mountains.length} mountains →
              </Link>
              <Link href="/explore" className="font-medium text-accent hover:text-accent-strong">
                Anywhere else →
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
                  aria-label="Progress to your next vertical milestone"
                  aria-valuenow={milestonePct}
                  aria-valuemin={0}
                  aria-valuemax={100}
                >
                  <div className="h-full rounded-full bg-vert" style={{ width: `${Math.max(milestonePct, t.verticalM > 0 ? 3 : 0)}%` }} />
                </div>
                <span className="num block text-xs text-ink-faint">
                  {milestone.ft >= milestone.next
                    ? "Milestone cleared"
                    : `${Math.round(milestone.next - milestone.ft).toLocaleString("en-US")} ft to ${compactFmt.format(milestone.next)}`}
                </span>
              </div>

              <div className="grid grid-cols-2 border-t border-line">
                <div className="border-r border-b border-line py-2.5 pr-3">
                  <div className="text-xs text-ink-soft">Days</div>
                  <div className="num mt-0.5 text-lg font-semibold text-ink">{t.days}</div>
                </div>
                <div className="border-b border-line py-2.5 pl-3">
                  <div className="text-xs text-ink-soft">Top speed</div>
                  <div className="num mt-0.5 text-lg font-semibold text-ink">
                    {topSpeedMps > 0 ? (topSpeedMps * 2.23694).toFixed(1) : "0"}
                    <span className="ml-1 font-sans text-xs font-normal text-ink-soft">mph</span>
                  </div>
                </div>
                <div className="border-r border-line pt-2.5 pr-3">
                  <div className="text-xs text-ink-soft">Runs</div>
                  <div className="num mt-0.5 text-lg font-semibold text-ink">{totalRuns}</div>
                </div>
                <div className="pt-2.5 pl-3">
                  <div className="text-xs text-ink-soft">Mountains</div>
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
                            <div className="num truncate text-xs text-ink-faint">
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
                          <div className="text-xs text-ink-soft">Your rank · {seasonLabel(season)}</div>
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

/** Top of the feed for someone new: what's left to do. Goes away once they have a day and follow someone. */
function FirstSteps({ hasDays, hasFriends }: { hasDays: boolean; hasFriends: boolean }) {
  const steps = [
    { done: hasDays, href: "/upload", icon: Upload, title: "Bring in your ski days", hint: "From Slopes, Garmin, Strava, Apple Health or a GPX file" },
    { done: hasFriends, href: "/people", icon: UserPlus, title: "Add friends", hint: "See their days here, and send your invite link" },
  ].filter((s) => !s.done);
  return (
    <section className="card overflow-hidden">
      <h2 className="px-5 pt-4 pb-2 text-base font-semibold tracking-tight text-ink">{hasDays ? "Ski with friends" : "Get started"}</h2>
      <ul className="divide-y divide-line">
        {steps.map(({ href, icon: Icon, title, hint }) => (
          <li key={href}>
            <Link href={href} className="flex items-center gap-3.5 px-5 py-3 transition-colors hover:bg-raised">
              <Icon size={18} className="shrink-0 text-accent" aria-hidden />
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium text-ink">{title}</span>
                <span className="block text-xs text-ink-soft">{hint}</span>
              </span>
              <ChevronRight size={16} className="shrink-0 text-ink-faint" aria-hidden />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
