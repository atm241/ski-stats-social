import { AlertTriangle, Footprints, MessageSquare, Mountain, Play, Zap } from "lucide-react";
import Link from "next/link";
import { Avatar } from "@/components/Avatar";
import { KudosButton } from "@/components/KudosButton";
import { DIFFICULTY_ORDER, Difficulty } from "@/components/ui";
import { duration, feet, miles, prettyDate, toFeet } from "@/lib/format";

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
  difficulties: Partial<Record<DifficultyKey, number>>;
  user: {
    id: string;
    username: string;
    displayName: string;
    color: string;
  };
}

const MPH_PER_MPS = 2.23694;
const BIG_VERT_FT = 15_000;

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

function AlpineTelemetryBackdrop({ day }: { day: FeedDayItem }) {
  const paths = buildProfilePaths(day.profile, 600, 180, 26, 46);
  const gradId = `alpine-fill-${day.id}`;
  const accentColor = day.kind === "backcountry" && day.verticalM === 0 ? "var(--color-uphill)" : "var(--color-vert)";

  return (
    <div
      className="relative h-60 w-full overflow-hidden sm:h-68"
      style={{
        backgroundColor: "var(--color-bg)",
        backgroundImage:
          "radial-gradient(ellipse 80% 65% at 70% 10%, color-mix(in oklab, var(--color-accent) 18%, transparent), transparent 72%), radial-gradient(ellipse 55% 45% at 18% 85%, color-mix(in oklab, var(--color-speed) 10%, transparent), transparent 70%)",
      }}
    >
      {/* Procedural alpine topographic contour lines */}
      <svg className="pointer-events-none absolute inset-0 h-full w-full opacity-[0.09]" viewBox="0 0 600 260" fill="none" preserveAspectRatio="none" aria-hidden="true">
        <path d="M-20 195C90 140 175 170 280 115C385 60 470 95 620 35" stroke="var(--color-ink)" strokeWidth="1.2" />
        <path d="M-20 225C105 165 190 195 295 140C400 85 485 120 620 65" stroke="var(--color-ink)" strokeWidth="1" />
        <path d="M-20 165C80 115 160 140 265 88C370 35 455 68 620 12" stroke="var(--color-accent)" strokeWidth="1" />
        <path d="M-20 130C70 85 150 110 250 60C350 10 440 42 620 -10" stroke="var(--color-ink)" strokeWidth="0.8" />
        <line x1="0" y1="65" x2="600" y2="65" stroke="var(--color-ink)" strokeWidth="0.5" strokeDasharray="3 6" />
        <line x1="0" y1="130" x2="600" y2="130" stroke="var(--color-ink)" strokeWidth="0.5" strokeDasharray="3 6" />
        <line x1="0" y1="195" x2="600" y2="195" stroke="var(--color-ink)" strokeWidth="0.5" strokeDasharray="3 6" />
      </svg>

      {/* Real elevation profile from day segments (or clean stylized mountain silhouette when unavailable) */}
      <svg className="absolute inset-0 h-full w-full" viewBox="0 0 600 180" fill="none" preserveAspectRatio="none" aria-label="Elevation profile">
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={accentColor} stopOpacity="0.28" />
            <stop offset="100%" stopColor={accentColor} stopOpacity="0" />
          </linearGradient>
        </defs>
        {paths ? (
          <>
            <path d={paths.areaPath} fill={`url(#${gradId})`} />
            {paths.liftPath && (
              <path d={paths.liftPath} stroke="var(--color-lift)" strokeWidth="1.75" strokeDasharray="4 4" strokeLinecap="round" opacity="0.85" />
            )}
            {paths.skinPath && (
              <path d={paths.skinPath} stroke="var(--color-uphill)" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
            )}
            {paths.runPath && (
              <path d={paths.runPath} stroke="var(--color-vert)" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
            )}
          </>
        ) : (
          <>
            <path d="M0 150 L95 102 L165 126 L265 62 L355 112 L440 74 L525 118 L600 84 L600 180 L0 180 Z" fill={`url(#${gradId})`} />
            <path
              d="M0 150 L95 102 L165 126 L265 62 L355 112 L440 74 L525 118 L600 84"
              stroke={accentColor}
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
              opacity="0.85"
            />
          </>
        )}
      </svg>
    </div>
  );
}

function MiniElevationSparkline({ profile }: { profile: FeedElevationSegment[] }) {
  const paths = buildProfilePaths(profile, 180, 36, 4, 4);
  if (!paths) return null;
  return (
    <svg className="h-9 w-40 shrink-0" viewBox="0 0 180 36" fill="none" aria-label="Elevation sparkline">
      {paths.liftPath && <path d={paths.liftPath} stroke="var(--color-lift)" strokeWidth="1.4" strokeDasharray="2.5 2.5" strokeLinecap="round" />}
      {paths.skinPath && <path d={paths.skinPath} stroke="var(--color-uphill)" strokeWidth="1.8" strokeLinecap="round" />}
      {paths.runPath && <path d={paths.runPath} stroke="var(--color-vert)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />}
    </svg>
  );
}

export function FeedHeroCard({ day, viewerId }: { day: FeedDayItem; viewerId: string | null }) {
  const resortTitle = day.resortName ?? (day.uphillM > 0 ? "Backcountry Tour" : "Backcountry Laps");
  const isBigVert = toFeet(day.verticalM) >= BIG_VERT_FT;
  const isBackcountry = day.kind === "backcountry";
  const isMixed = day.kind === "mixed";
  const heroIsUphillOnly = isBackcountry && day.verticalM === 0 && day.uphillM > 0;
  const heroVertM = heroIsUphillOnly ? day.uphillM : day.verticalM;
  const ratedEntries = DIFFICULTY_ORDER.filter((d) => (day.difficulties[d] ?? 0) > 0);

  return (
    <article className="card flex flex-col overflow-hidden">
      {/* Author & Resort Header */}
      <header className="flex flex-col justify-between gap-2.5 px-5 pt-5 pb-4 sm:flex-row sm:items-center">
        <div className="flex min-w-0 items-center gap-3">
          <Link href={`/u/${day.user.username}`} className="shrink-0 rounded-full transition-opacity hover:opacity-90">
            <Avatar user={day.user} size={40} />
          </Link>
          <div className="min-w-0">
            <div className="flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5 text-[15px]">
              <Link href={`/u/${day.user.username}`} className="font-semibold tracking-tight text-ink hover:text-accent">
                {day.user.displayName}
              </Link>
              <span className="text-xs font-medium text-ink-soft">at</span>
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
              {prettyDate(day.localDate)}
              {day.peakEleM > 0 && <span className="num text-ink-faint"> · {feet(day.peakEleM)} ft peak</span>}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 self-start sm:self-auto">
          {isBigVert && (
            <span className="inline-flex items-center rounded-md border border-good/40 bg-good/15 px-2.5 py-0.5 text-xs font-semibold text-good">
              Big Vert
            </span>
          )}
          {isBackcountry ? (
            <span className="inline-flex items-center gap-1 rounded-md border border-uphill/40 bg-uphill/15 px-2.5 py-0.5 text-xs font-medium text-uphill">
              <Footprints size={12} aria-hidden />
              Backcountry
            </span>
          ) : isMixed ? (
            <span className="inline-flex items-center gap-1 rounded-md border border-uphill/35 bg-uphill/10 px-2.5 py-0.5 text-xs font-medium text-uphill">
              Resort + Uphill
            </span>
          ) : (
            <span className="chip px-2.5 py-0.5">Resort</span>
          )}
          {day.flagged && (
            <span className="inline-flex items-center gap-1 rounded-md border border-warn/40 bg-warn/15 px-2 py-0.5 text-xs font-medium text-warn">
              <AlertTriangle size={11} aria-hidden />
              Review
            </span>
          )}
        </div>
      </header>

      {/* Visual Telemetry Stage */}
      <Link
        href={`/days/${day.id}`}
        className="group/stage relative mx-5 block overflow-hidden rounded-xl border border-line bg-raised focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none"
      >
        {day.firstPhotoId ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={`/api/photos/${day.firstPhotoId}`}
            alt={`${resortTitle} ski day by ${day.user.displayName}`}
            loading="lazy"
            className="h-64 w-full object-cover transition-transform duration-300 group-hover/stage:scale-[1.015] sm:h-76"
          />
        ) : (
          <AlpineTelemetryBackdrop day={day} />
        )}

        <div className="scrim-bottom pointer-events-none absolute inset-0" />

        {/* Top-Left Glassmorphic 3D Replay & Runs Pill */}
        <div className="glass-hud absolute top-3 left-3 flex items-center gap-2 px-3 py-1.5 text-xs">
          <Mountain size={14} className="shrink-0 text-accent" aria-hidden />
          <span className="font-medium text-ink">3D Replay</span>
          <span className="num text-ink/80">
            · {day.runCount} {day.runCount === 1 ? "Run" : "Runs"}
          </span>
        </div>

        {/* Top-Right Top Speed Pill */}
        {day.maxSpeedMps > 0 && (
          <div className="glass-hud absolute top-3 right-3 flex items-center gap-1.5 px-3 py-1.5 text-xs">
            <Zap size={13} className="shrink-0 text-speed" aria-hidden />
            <span className="num font-semibold text-speed">{speedOneDecimal(day.maxSpeedMps)} mph</span>
          </div>
        )}

        {/* Bottom Overlaid Hero Vert Readout & Ski/Lift Time */}
        <div className="absolute inset-x-0 bottom-0 flex flex-col justify-between gap-3 p-4 sm:flex-row sm:items-end sm:p-5">
          <div className="flex flex-col gap-1">
            <span className="text-[11px] font-semibold tracking-[0.08em] text-ink/85 uppercase">
              {heroIsUphillOnly ? "Uphill Skin Vert" : "Total Vertical"}
            </span>
            <div className="flex items-baseline gap-2">
              <span
                className={`font-mono text-4xl leading-none font-extrabold tracking-tight tabular-nums sm:text-5xl ${
                  heroIsUphillOnly ? "text-uphill" : "text-vert"
                }`}
              >
                +{feet(heroVertM)}
              </span>
              <span className="num text-sm font-semibold text-ink/85">ft</span>
            </div>
          </div>

          <div className="flex flex-col items-start gap-1.5 sm:items-end">
            {day.firstPhotoId && day.profile.length > 0 && <MiniElevationSparkline profile={day.profile} />}
            <div className="flex flex-wrap items-center gap-2 text-xs">
              {day.skiTimeS > 0 && (
                <span className="glass-hud num inline-flex items-center gap-1.5 px-2.5 py-1 text-ink">
                  <span className="h-2 w-2 rounded-full bg-vert" aria-hidden />
                  Ski {duration(day.skiTimeS * 1000)}
                </span>
              )}
              {day.liftTimeS > 0 && (
                <span className="glass-hud num inline-flex items-center gap-1.5 px-2.5 py-1 text-ink">
                  <span className="h-2 w-2 rounded-full bg-lift" aria-hidden />
                  Lift {duration(day.liftTimeS * 1000)}
                </span>
              )}
              {day.skinTimeS > 0 && (
                <span className="glass-hud num inline-flex items-center gap-1.5 px-2.5 py-1 text-ink">
                  <span className="h-2 w-2 rounded-full bg-uphill" aria-hidden />
                  Skin {duration(day.skinTimeS * 1000)}
                </span>
              )}
            </div>
          </div>
        </div>
      </Link>

      {/* Telemetry Strip, Caption & Footer */}
      <div className="flex flex-col gap-3.5 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="num flex flex-wrap items-center gap-x-3 gap-y-1 text-sm font-semibold">
            <span className="text-ink">
              {day.runCount} <span className="text-xs font-medium text-ink-soft">{day.runCount === 1 ? "run" : "runs"}</span>
            </span>
            {day.maxSpeedMps > 0 && (
              <>
                <span className="text-line-strong" aria-hidden>
                  ·
                </span>
                <span className="text-speed">
                  {speedOneDecimal(day.maxSpeedMps)} <span className="text-xs font-medium text-ink-soft">mph max</span>
                </span>
              </>
            )}
            <span className="text-line-strong" aria-hidden>
              ·
            </span>
            <span className="text-ink">
              {miles(day.distanceM)} <span className="text-xs font-medium text-ink-soft">mi</span>
            </span>
            {day.peakEleM > 0 && (
              <>
                <span className="text-line-strong" aria-hidden>
                  ·
                </span>
                <span className="text-ink">
                  {feet(day.peakEleM)} <span className="text-xs font-medium text-ink-soft">ft peak</span>
                </span>
              </>
            )}
            {day.uphillM > 0 && !heroIsUphillOnly && (
              <>
                <span className="text-line-strong" aria-hidden>
                  ·
                </span>
                <span className="text-uphill">
                  +{feet(day.uphillM)} <span className="text-xs font-medium text-ink-soft">ft uphill</span>
                </span>
              </>
            )}
          </div>

          {ratedEntries.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5" aria-label="Trail difficulty breakdown">
              {ratedEntries.map((diff) => (
                <span key={diff} className="num inline-flex items-center gap-1.5 rounded-md border border-line bg-raised px-2 py-0.5 text-xs text-ink">
                  <Difficulty level={diff} size={10} />
                  {day.difficulties[diff]}
                </span>
              ))}
            </div>
          )}
        </div>

        {day.caption && <p className="text-[15px] leading-snug text-ink italic">&ldquo;{day.caption}&rdquo;</p>}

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
              className="num inline-flex items-center gap-1.5 rounded-lg border border-line bg-raised px-3 py-1.5 text-xs text-ink-soft transition-colors hover:border-line-strong hover:bg-hover hover:text-ink"
            >
              <MessageSquare size={14} aria-hidden />
              <span>{day.commentCount}</span>
              <span className="font-sans">{day.commentCount === 1 ? "comment" : "comments"}</span>
            </Link>
          </div>

          <div className="flex items-center gap-2">
            <Link href={`/days/${day.id}`} className="btn-ghost px-3! py-1.5! text-xs!">
              View Day
            </Link>
            <Link href={`/days/${day.id}/replay`} className="btn-ghost border-line-strong! px-3! py-1.5! text-xs! font-semibold!">
              <Play size={13} className="text-accent" aria-hidden />
              3D Replay
            </Link>
          </div>
        </footer>
      </div>
    </article>
  );
}
