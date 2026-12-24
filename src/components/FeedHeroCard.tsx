import { AlertTriangle, MessageSquare, Play } from "lucide-react";
import Link from "next/link";
import { Avatar } from "@/components/Avatar";
import { DayMapImage } from "@/components/DayMapImage";
import { KudosButton } from "@/components/KudosButton";
import { DIFFICULTY_ORDER, Difficulty } from "@/components/ui";
import { duration, feet, miles, prettyDate } from "@/lib/format";
import type { DayMap } from "@/lib/mountain/maps";
import type { FeedRoutePreview } from "@/lib/routePreview";

export interface FeedElevationSegment {
  kind: "run" | "lift" | "skin";
  startEle: number;
  endEle: number;
}

export type DifficultyKey = (typeof DIFFICULTY_ORDER)[number];

export interface FeedDayItem {
  id: string;
  localDate: string;
  resortName: string | null;
  kind: string;
  verticalM: number;
  uphillM: number;
  distanceM: number;
  maxSpeedMps: number;
  runCount: number;
  liftCount: number;
  skiTimeS: number;
  liftTimeS: number;
  skinTimeS: number;
  peakEleM: number;
  flagged: boolean;
  caption: string | null;
  firstPhotoId: string | null;
  commentCount: number;
  kudosCount: number;
  likedByMe: boolean;
  mountainSlug: string | null;
  profile: FeedElevationSegment[];
  /** the day drawn on its mountain's trail map, when we have one */
  map?: DayMap | null;
  routePreview?: FeedRoutePreview | null;
  difficulties: Partial<Record<DifficultyKey, number>>;
  user: {
    id: string;
    username: string;
    displayName: string;
    color: string;
    avatarUpdatedAt?: Date | string | null;
  };
}

const MPH_PER_MPS = 2.23694;

function speedOneDecimal(mps: number): string {
  return (mps * MPH_PER_MPS).toFixed(1);
}

interface ProfilePaths {
  areaPath: string;
  runPath: string;
  liftPath: string;
  skinPath: string;
}

function buildProfilePaths(profile: FeedElevationSegment[], width: number, height: number, padTop: number, padBottom: number): ProfilePaths | null {
  if (profile.length === 0) return null;
  let minEle = Infinity;
  let maxEle = -Infinity;
  for (const s of profile) {
    if (s.startEle < minEle) minEle = s.startEle;
    if (s.endEle < minEle) minEle = s.endEle;
    if (s.startEle > maxEle) maxEle = s.startEle;
    if (s.endEle > maxEle) maxEle = s.endEle;
  }
  if (!Number.isFinite(minEle) || !Number.isFinite(maxEle)) return null;
  const span = Math.max(25, maxEle - minEle);
  const usableH = height - padTop - padBottom;
  const xStep = width / profile.length;
  const yOf = (ele: number) => padTop + usableH * (1 - (ele - minEle) / span);

  const areaPts: string[] = [];
  const runCmds: string[] = [];
  const liftCmds: string[] = [];
  const skinCmds: string[] = [];

  for (let i = 0; i < profile.length; i++) {
    const s = profile[i];
    const x1 = +(i * xStep).toFixed(1);
    const x2 = +((i + 1) * xStep).toFixed(1);
    const y1 = +yOf(s.startEle).toFixed(1);
    const y2 = +yOf(s.endEle).toFixed(1);

    if (i === 0) areaPts.push(`M${x1} ${y1}`);
    else areaPts.push(`L${x1} ${y1}`);
    areaPts.push(`L${x2} ${y2}`);

    const cmd = `M${x1} ${y1}L${x2} ${y2}`;
    if (s.kind === "run") runCmds.push(cmd);
    else if (s.kind === "lift") liftCmds.push(cmd);
    else skinCmds.push(cmd);
  }

  areaPts.push(`L${width} ${height}L0 ${height}Z`);
  return {
    areaPath: areaPts.join(" "),
    runPath: runCmds.join(" "),
    liftPath: liftCmds.join(" "),
    skinPath: skinCmds.join(" "),
  };
}

function RouteTopoStage({ day, heroIsUphillOnly, heroVertM }: { day: FeedDayItem; heroIsUphillOnly: boolean; heroVertM: number }) {
  const route = day.routePreview ?? null;
  const miniProfile = buildProfilePaths(day.profile, 220, 32, 4, 2);
  const fullProfile = !route ? buildProfilePaths(day.profile, 600, 140, 24, 34) : null;

  return (
    <div className="relative h-56 w-full overflow-hidden bg-raised sm:h-64">
      {/* Subtle coordinate hairline grid */}
      <svg className="pointer-events-none absolute inset-0 h-full w-full" viewBox="0 0 600 220" preserveAspectRatio="none" aria-hidden="true">
        {[120, 240, 360, 480].map((x) => (
          <line key={`v${x}`} x1={x} y1={0} x2={x} y2={220} stroke="var(--color-line)" strokeOpacity={0.6} strokeWidth={1} />
        ))}
        {[55, 110, 165].map((y) => (
          <line key={`h${y}`} x1={0} y1={y} x2={600} y2={y} stroke="var(--color-line)" strokeOpacity={0.6} strokeWidth={1} />
        ))}
      </svg>

      {route ? (
        <svg className="absolute inset-0 h-full w-full" viewBox="0 0 600 220" fill="none" aria-label="GPS route map">
          {route.paths.map((seg, idx) => (
            <path
              key={idx}
              d={seg.d}
              stroke={seg.kind === "lift" ? "var(--color-lift)" : seg.kind === "skin" ? "var(--color-uphill)" : "var(--color-vert)"}
              strokeWidth={seg.kind === "lift" ? 1.5 : 2.2}
              strokeOpacity={seg.kind === "lift" ? 0.65 : 0.95}
              strokeDasharray={seg.kind === "lift" ? "4 4" : undefined}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          ))}
          {route.start && (
            <circle cx={route.start[0]} cy={route.start[1]} r={3.5} fill="var(--color-surface)" stroke="var(--color-ink)" strokeWidth={1.6} />
          )}
          {route.summit && (
            <polygon
              points={`${route.summit[0]},${route.summit[1] - 5} ${route.summit[0] - 4.5},${route.summit[1] + 3.5} ${route.summit[0] + 4.5},${route.summit[1] + 3.5}`}
              fill="var(--color-accent)"
            />
          )}
        </svg>
      ) : fullProfile ? (
        <svg className="absolute inset-x-0 bottom-8 h-36 w-full px-4" viewBox="0 0 600 140" fill="none" preserveAspectRatio="none" aria-label="Elevation profile">
          <path d={fullProfile.areaPath} fill="var(--color-vert)" fillOpacity={0.08} />
          {fullProfile.liftPath && (
            <path d={fullProfile.liftPath} stroke="var(--color-lift)" strokeWidth={1.5} strokeOpacity={0.65} strokeDasharray="4 4" strokeLinecap="round" />
          )}
          {fullProfile.skinPath && (
            <path d={fullProfile.skinPath} stroke="var(--color-uphill)" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
          )}
          {fullProfile.runPath && (
            <path d={fullProfile.runPath} stroke="var(--color-vert)" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" />
          )}
        </svg>
      ) : null}

      {/* Top coordinate & elevation readout + crisp north tick */}
      <div className="pointer-events-none absolute inset-x-0 top-0 flex items-center justify-between px-4 py-3">
        <span className="num text-xs text-ink-soft">
          {route
            ? `${route.coordLabel} · ${route.minEleFt.toLocaleString("en-US")}–${route.maxEleFt.toLocaleString("en-US")} ft`
            : day.peakEleM > 0
              ? `Peak ${feet(day.peakEleM)} ft`
              : "Elevation profile"}
        </span>
        {route && (
          <div className="flex flex-col items-center text-xs leading-none font-semibold text-ink-soft" aria-hidden="true">
            <span>N</span>
            <span className="mt-0.5 block h-2.5 w-px bg-ink-soft" />
          </div>
        )}
      </div>

      {/* Bottom vertical readout & compact elevation trace */}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-end justify-between gap-4 border-t border-line/70 bg-raised/90 px-4 py-2.5">
        <div className="flex items-baseline gap-1.5">
          <span className={`num text-2xl leading-none font-bold tracking-tight sm:text-3xl ${heroIsUphillOnly ? "text-uphill" : "text-vert"}`}>
            +{feet(heroVertM)}
          </span>
          <span className="text-xs font-medium text-ink-soft">ft {heroIsUphillOnly ? "uphill" : "vert"}</span>
        </div>

        <div className="flex items-end gap-3">
          {route && miniProfile && (
            <svg className="hidden h-7 w-36 shrink-0 sm:block" viewBox="0 0 220 32" fill="none" aria-hidden="true">
              {miniProfile.liftPath && (
                <path d={miniProfile.liftPath} stroke="var(--color-lift)" strokeWidth={1.2} strokeOpacity={0.6} strokeDasharray="2.5 2.5" strokeLinecap="round" />
              )}
              {miniProfile.skinPath && <path d={miniProfile.skinPath} stroke="var(--color-uphill)" strokeWidth={1.6} strokeLinecap="round" />}
              {miniProfile.runPath && <path d={miniProfile.runPath} stroke="var(--color-vert)" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" />}
            </svg>
          )}
          <div className="num flex items-center gap-2.5 text-xs text-ink-soft">
            {day.skiTimeS > 0 && <span>Ski {duration(day.skiTimeS * 1000)}</span>}
            {day.skinTimeS > 0 && <span>Skin {duration(day.skinTimeS * 1000)}</span>}
            {day.liftTimeS > 0 && day.skinTimeS === 0 && <span>Lift {duration(day.liftTimeS * 1000)}</span>}
          </div>
        </div>
      </div>
    </div>
  );
}

export function FeedHeroCard({ day, viewerId }: { day: FeedDayItem; viewerId: string | null }) {
  const resortTitle = day.resortName ?? (day.uphillM > 0 ? "Backcountry tour" : "Backcountry laps");
  const isBackcountry = day.kind === "backcountry";
  const isMixed = day.kind === "mixed";
  const kindLabel = isBackcountry ? "Backcountry" : isMixed ? "Resort + uphill" : "Resort";
  const heroIsUphillOnly = isBackcountry && day.verticalM === 0 && day.uphillM > 0;
  const heroVertM = heroIsUphillOnly ? day.uphillM : day.verticalM;
  const ratedEntries = DIFFICULTY_ORDER.filter((d) => (day.difficulties[d] ?? 0) > 0);

  return (
    <article className="card flex flex-col overflow-hidden">
      {/* Header */}
      <header className="flex items-center justify-between gap-3 px-5 pt-4 pb-3">
        <div className="flex min-w-0 items-center gap-3">
          <Link href={`/u/${day.user.username}`} className="shrink-0 rounded-full transition-opacity hover:opacity-90">
            <Avatar user={day.user} size={36} />
          </Link>
          <div className="min-w-0">
            <div className="flex flex-wrap items-baseline gap-x-1.5 text-[15px]">
              <Link href={`/u/${day.user.username}`} className="font-semibold tracking-tight text-ink hover:text-accent">
                {day.user.displayName}
              </Link>
              <span className="text-xs text-ink-soft">at</span>
              {day.mountainSlug ? (
                <Link href={`/mountains/${day.mountainSlug}`} className="truncate font-semibold tracking-tight text-ink hover:text-accent">
                  {resortTitle}
                </Link>
              ) : (
                <Link href={`/days/${day.id}`} className="truncate font-semibold tracking-tight text-ink hover:text-accent">
                  {resortTitle}
                </Link>
              )}
            </div>
            <p className="mt-0.5 text-xs text-ink-soft">
              {prettyDate(day.localDate)} · {kindLabel}
              {day.peakEleM > 0 && <span className="num"> · {feet(day.peakEleM)} ft peak</span>}
            </p>
          </div>
        </div>

        {day.flagged && (
          <span className="inline-flex shrink-0 items-center gap-1 rounded-md border border-warn/40 bg-warn/10 px-2 py-0.5 text-xs font-medium text-warn">
            <AlertTriangle size={11} aria-hidden />
            Review
          </span>
        )}
      </header>

      {/* Photo or Real GPS Route Sheet */}
      <Link
        href={`/days/${day.id}`}
        className="group/stage relative mx-5 block overflow-hidden rounded-lg border border-line focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none"
      >
        {day.firstPhotoId ? (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={`/api/photos/${day.firstPhotoId}`}
              alt={`${resortTitle} ski day by ${day.user.displayName}`}
              loading="lazy"
              className="h-64 w-full object-cover transition-transform duration-300 group-hover/stage:scale-[1.01] sm:h-76"
            />
            <div className="scrim-bottom pointer-events-none absolute inset-0" />
            <div className="pointer-events-none absolute inset-x-0 bottom-0 flex flex-wrap items-end justify-between gap-2 p-4 text-white sm:p-5">
              <div className="flex items-baseline gap-1.5">
                <span className="num text-3xl leading-none font-bold tracking-tight sm:text-4xl">+{feet(heroVertM)}</span>
                <span className="text-sm font-medium text-white/85">ft {heroIsUphillOnly ? "uphill" : "vert"}</span>
              </div>
              <div className="num flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-white/85">
                {day.skiTimeS > 0 && <span>Ski {duration(day.skiTimeS * 1000)}</span>}
                {day.liftTimeS > 0 && <span>Lift {duration(day.liftTimeS * 1000)}</span>}
                {day.skinTimeS > 0 && <span>Skin {duration(day.skinTimeS * 1000)}</span>}
              </div>
            </div>
          </>
        ) : day.map ? (
          <>
            <div className="h-56 sm:h-72">
              <DayMapImage map={day.map} label={`${day.user.displayName}'s runs at ${resortTitle}`} />
            </div>
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-t border-line bg-surface px-4 py-2.5">
              <div className="flex items-baseline gap-1.5">
                <span className={`num text-2xl leading-none font-bold tracking-tight sm:text-3xl ${heroIsUphillOnly ? "text-uphill" : "text-ink"}`}>
                  {feet(heroVertM)}
                </span>
                <span className="text-xs font-medium text-ink-soft">ft {heroIsUphillOnly ? "uphill" : "vert"}</span>
              </div>
              <div className="num flex items-center gap-3 text-xs text-ink-soft">
                {day.skiTimeS > 0 && <span>Ski {duration(day.skiTimeS * 1000)}</span>}
                {day.skinTimeS > 0 && <span>Skin {duration(day.skinTimeS * 1000)}</span>}
                {day.liftTimeS > 0 && <span>Lift {duration(day.liftTimeS * 1000)}</span>}
              </div>
            </div>
          </>
        ) : (
          <RouteTopoStage day={day} heroIsUphillOnly={heroIsUphillOnly} heroVertM={heroVertM} />
        )}
      </Link>

      {/* Stats, Caption & Footer */}
      <div className="flex flex-col gap-3 px-5 pt-3.5 pb-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="num flex flex-wrap items-center gap-x-4 gap-y-1 text-sm font-semibold">
            <span className="whitespace-nowrap text-ink">
              {day.runCount} <span className="font-sans text-xs font-normal text-ink-soft">{day.runCount === 1 ? "run" : "runs"}</span>
            </span>
            {day.maxSpeedMps > 0 && (
              <span className="whitespace-nowrap text-ink">
                {speedOneDecimal(day.maxSpeedMps)} <span className="font-sans text-xs font-normal text-ink-soft">mph max</span>
              </span>
            )}
            <span className="whitespace-nowrap text-ink">
              {miles(day.distanceM)} <span className="font-sans text-xs font-normal text-ink-soft">mi</span>
            </span>
            {day.uphillM > 0 && !heroIsUphillOnly && (
              <span className="whitespace-nowrap text-uphill">
                +{feet(day.uphillM)} <span className="font-sans text-xs font-normal text-ink-soft">ft uphill</span>
              </span>
            )}
          </div>

          {ratedEntries.length > 0 && (
            <div className="flex flex-wrap items-center gap-2" aria-label="Trail difficulty breakdown">
              {ratedEntries.map((diff) => (
                <span key={diff} className="num inline-flex items-center gap-1 text-xs text-ink-soft">
                  <Difficulty level={diff} size={9} />
                  {day.difficulties[diff]}
                </span>
              ))}
            </div>
          )}
        </div>

        {day.caption && <p className="text-[15px] leading-snug text-ink">{day.caption}</p>}

        <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
          <div className="flex items-center gap-2">
            <KudosButton
              dayId={day.id}
              initialCount={day.kudosCount}
              initialLiked={day.likedByMe}
              canLike={!!viewerId && viewerId !== day.user.id}
              signedIn={!!viewerId}
            />
            <Link
              href={`/days/${day.id}#comments`}
              aria-label={`${day.commentCount} ${day.commentCount === 1 ? "comment" : "comments"}`}
              className="num tap inline-flex items-center gap-1.5 rounded-lg border border-line bg-raised px-3 py-1.5 text-xs text-ink-soft transition-colors hover:border-line-strong hover:bg-hover hover:text-ink"
            >
              <MessageSquare size={14} aria-hidden />
              <span>{day.commentCount}</span>
              <span className="hidden font-sans sm:inline">{day.commentCount === 1 ? "comment" : "comments"}</span>
            </Link>
          </div>

          <div className="flex items-center gap-2">
            <Link href={`/days/${day.id}`} className="btn-ghost hidden! px-3! py-1.5! text-xs! sm:inline-flex!">
              Details
            </Link>
            <Link href={`/days/${day.id}/replay`} className="btn-ghost px-3! py-1.5! text-xs! font-semibold!">
              <Play size={12} className="text-accent" aria-hidden />
              3D Replay
            </Link>
          </div>
        </footer>
      </div>
    </article>
  );
}
