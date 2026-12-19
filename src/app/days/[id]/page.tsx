import { ArrowLeft, Gauge, Mountain, Play, Route, Timer, TrendingUp, Armchair, Hash, Lock, Wrench } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { deleteCommentAction, deleteDay, setDayVisibilityAction } from "@/app/actions";
import { Avatar } from "@/components/Avatar";
import { DayBreakdown } from "@/components/DayBreakdown";
import { DayExplorer, type RunSocial } from "@/components/DayExplorer";
import { DayGearPicker } from "@/components/DayGearPicker";
import { DayMediaBar } from "@/components/DayMediaBar";
import { KeepsakeStudio } from "@/components/KeepsakeStudio";
import { KudosButton } from "@/components/KudosButton";
import { MergeDayButton } from "@/components/MergeDayButton";
import { SafetyActions } from "@/components/SafetyActions";
import { ShareCardStudio } from "@/components/ShareCardStudio";
import { ShareReplayButton } from "@/components/ShareReplayButton";
import { Difficulty, DIFFICULTY_COLOR, DIFFICULTY_NAME, DIFFICULTY_ORDER, normDifficulty, SectionTitle, Stat } from "@/components/ui";
import { primaryGearLink } from "@/lib/affiliates";
import { currentUser } from "@/lib/auth";
import { avatarUrlFor } from "@/lib/avatarUrl";
import { prisma } from "@/lib/db";
import { clockTime, duration, feet, miles, mph, prettyDate } from "@/lib/format";
import { effectiveTier, entitlementsFor } from "@/lib/plans";
import { canSeeDay } from "@/lib/privacy";
import { VISIBILITIES, VISIBILITY_LABEL } from "@/lib/visibility";
import { loadDay } from "@/lib/views";
import { CommentForm } from "./CommentForm";

const KIND_LABEL: Record<string, string> = { resort: "Resort", backcountry: "Backcountry", mixed: "Resort + uphill" };

/** "Dana · Alta Ski Area, Feb 15" */
export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const day = await prisma.skiDay.findUnique({
    where: { id },
    select: { userId: true, visibility: true, resortName: true, localDate: true, verticalM: true, runCount: true, caption: true, user: { select: { displayName: true } } },
  });
  if (!day || !(await canSeeDay(day, await currentUser()))) return { title: "Not found" };
  const title = `${day.user.displayName} · ${day.resortName ?? "Backcountry"}, ${prettyDate(day.localDate, { month: "short", day: "numeric" })}`;
  const description = day.caption
    ? `${day.caption} · +${feet(day.verticalM)} ft across ${day.runCount} runs on Gapr.`
    : `+${feet(day.verticalM)} ft across ${day.runCount} runs at ${day.resortName ?? "Backcountry"} on Gapr.`;
  return {
    title,
    description,
    openGraph: { title, description, type: "article" },
    twitter: { card: "summary_large_image", title, description },
  };
}

export default async function DayPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const me = await currentUser();
  const view = await loadDay(id, me);
  if (!view) notFound();
  const { day, track, segments, flagReasons, slug, labels, companions, comments, isMine, shareCode, canComment } = view;
  const [gearOptions, sameDayOthers, dayPhotos, kudosCount, myKudos] = await Promise.all([
    isMine
      ? prisma.gearItem.findMany({
          where: { userId: day.userId, OR: [{ retired: false }, ...(day.gear ? [{ id: day.gear.id }] : [])] },
          orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }],
          select: { id: true, name: true },
        })
      : Promise.resolve([]),
    isMine
      ? prisma.skiDay.findMany({
          where: { userId: day.userId, localDate: day.localDate, id: { not: day.id } },
          orderBy: { startedAt: "asc" },
          select: { id: true, startedAt: true, endedAt: true, runCount: true },
        })
      : Promise.resolve([]),
    prisma.dayPhoto.findMany({
      where: { dayId: day.id },
      orderBy: { createdAt: "asc" },
      select: { id: true, width: true, height: true },
    }),
    prisma.dayLike.count({ where: { dayId: day.id } }),
    me ? prisma.dayLike.findUnique({ where: { userId_dayId: { userId: me.id, dayId: day.id } }, select: { userId: true } }) : Promise.resolve(null),
  ]);
  const runSocial: RunSocial = Object.fromEntries(
    [...view.runs].map(([i, r]) => [i, { id: r.id, likes: r.likes, liked: r.liked, canLike: r.canLike, signedIn: !!me, board: `/mountains/${r.mountain}/runs/${encodeURIComponent(r.trail)}` }]),
  );

  const runs = segments.flatMap((s, i) => (s.kind === "run" ? [{ s, l: labels[i] }] : []));
  const avgRunSpeed = day.skiTimeS > 0 ? day.distanceM / day.skiTimeS : 0;
  // difficulty mix by vertical, and most-skied trails / lifts
  const byDiff = new Map<string, number>();
  const trailCount = new Map<string, { n: number; difficulty: string | null }>();
  for (const { s, l } of runs) {
    const d = normDifficulty(l?.difficulty);
    if (d) byDiff.set(d, (byDiff.get(d) ?? 0) + s.verticalM);
    if (l) for (const n of l.names) trailCount.set(n, { n: (trailCount.get(n)?.n ?? 0) + 1, difficulty: n === l.name ? l.difficulty : (trailCount.get(n)?.difficulty ?? null) });
  }
  const liftCount = new Map<string, number>();
  segments.forEach((s, i) => s.kind === "lift" && labels[i] && liftCount.set(labels[i]!.name, (liftCount.get(labels[i]!.name) ?? 0) + 1));
  const diffTotal = [...byDiff.values()].reduce((a, b) => a + b, 0);
  const topTrails = [...trailCount.entries()].sort((a, b) => b[1].n - a[1].n).slice(0, 6);
  const topLifts = [...liftCount.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6);

  const bigVert = day.verticalM >= 6096; // >= 20,000 ft
  const ownerEnt = entitlementsFor(effectiveTier(day.user));

  // ~100 [lon, lat] pairs for the share card silhouette, plus the summit point for its marker
  const cardTrack = (() => {
    const step = Math.max(1, Math.ceil(track.pts.length / 100));
    const sampled = track.pts.filter((_, i) => i % step === 0);
    let peakIndex = 0;
    sampled.forEach((p, i) => p[3] > sampled[peakIndex][3] && (peakIndex = i));
    return { points: sampled.map(([, lat, lon]): [number, number] => [lon, lat]), peakIndex: sampled.length ? peakIndex : undefined };
  })();

  // Run/lift/skin coordinate segments for crisp Topo Poster line rendering
  const posterSegments = segments.map((s) => {
    const startSec = (s.startT - track.t0) / 1000;
    const endSec = (s.endT - track.t0) / 1000;
    const slice = track.pts.filter((p) => p[0] >= startSec && p[0] <= endSec);
    const step = Math.max(1, Math.ceil(slice.length / 80));
    return {
      kind: s.kind,
      coords: slice.filter((_, idx) => idx % step === 0 || idx === slice.length - 1).map(([, lat, lon]): [number, number] => [lon, lat]),
    };
  });

  return (
    <div className="space-y-6">
      <header className="space-y-4">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div className="min-w-0 space-y-2">
            <Link href="/" className="inline-flex w-fit items-center gap-1.5 text-xs font-medium text-accent transition-colors hover:text-accent-strong">
              <ArrowLeft size={14} aria-hidden />
              <span>Back to feed</span>
            </Link>
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-3xl font-bold tracking-tight text-ink sm:text-4xl">{day.resortName ?? (day.uphillM > 0 ? "Backcountry tour" : "Backcountry laps")}</h1>
              <span
                className={`rounded-md border px-2.5 py-0.5 text-xs font-semibold ${
                  day.kind === "backcountry"
                    ? "border-uphill/40 bg-uphill/15 text-uphill"
                    : "border-line-strong bg-raised text-ink-soft"
                }`}
              >
                {KIND_LABEL[day.kind] ?? "Resort"}
              </span>
              {bigVert && (
                <span className="rounded-md border border-good/40 bg-good/15 px-2.5 py-0.5 text-xs font-semibold tracking-wide text-good uppercase">
                  Big Vert
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5 text-sm text-ink-soft">
              <Link href={`/u/${day.user.username}`} className="inline-flex items-center gap-2 font-medium text-ink transition-colors hover:text-accent">
                <Avatar user={day.user} size={22} />
                {day.user.displayName}
              </Link>
              <span aria-hidden>·</span>
              <span>{prettyDate(day.localDate)}</span>
              <span aria-hidden>·</span>
              <span className="num">
                {clockTime(day.startedAt, day.timezone)} – {clockTime(day.endedAt, day.timezone)}
              </span>
              {day.resortCountry && <span className="chip">{day.resortCountry}</span>}
              {!isMine && day.visibility !== "public" && (
                <span className="chip">
                  <Lock size={11} aria-hidden /> {day.visibility === "friends" ? "Friends only" : "Only you"}
                </span>
              )}
              {day.gear && (
                <a
                  href={primaryGearLink(day.gear).href}
                  target="_blank"
                  rel="sponsored noopener noreferrer"
                  title={`View ${day.gear.name} (${primaryGearLink(day.gear).label}) — some gear links may earn Gapr a small commission`}
                  className="chip transition-colors hover:border-line-strong hover:text-accent"
                >
                  <Wrench size={11} aria-hidden /> {day.gear.name}
                </a>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-end justify-between gap-4 sm:flex-col sm:items-end">
            <div className="flex flex-col sm:items-end">
              <span className="label">Day Vertical</span>
              <span className="num text-4xl font-extrabold tracking-tight text-vert sm:text-5xl">
                +{feet(day.verticalM)}
                <span className="ml-1.5 font-sans text-base font-medium text-ink-soft">ft</span>
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <KudosButton dayId={day.id} initialCount={kudosCount} initialLiked={!!myKudos} canLike={!!me && !isMine} signedIn={!!me} />
              <ShareCardStudio
                skierName={day.user.displayName}
                avatarUrl={avatarUrlFor(day.user)}
                resortName={day.resortName}
                localDate={day.localDate}
                kind={day.kind}
                verticalM={day.verticalM}
                uphillM={day.uphillM}
                maxSpeedMps={day.maxSpeedMps}
                runCount={day.runCount}
                distanceM={day.distanceM}
                caption={day.caption ?? null}
                photoIds={dayPhotos.map((p) => p.id)}
                trackPoints={cardTrack.points}
                peakIndex={cardTrack.peakIndex}
              />
              <KeepsakeStudio
                dayId={day.id}
                slug={slug}
                skierName={day.user.displayName}
                skierEmail={me?.email ?? null}
                resortName={day.resortName}
                localDate={day.localDate}
                verticalM={day.verticalM}
                uphillM={day.uphillM}
                distanceM={day.distanceM}
                maxSpeedMps={day.maxSpeedMps}
                runCount={day.runCount}
                peakEleM={day.peakEleM}
                trackPoints={cardTrack.points}
                segments={posterSegments}
                watermarkFree={ownerEnt.watermarkFreeExports}
              />
              {slug && isMine && <ShareReplayButton dayId={day.id} initialCode={shareCode} />}
              {slug && (
                <Link href={`/days/${day.id}/replay`} className="btn-primary">
                  <Play size={15} fill="currentColor" aria-hidden /> 3D replay
                </Link>
              )}
            </div>
          </div>
        </div>

        {isMine && (
          <div className="flex flex-wrap items-center gap-4 border-t border-line pt-3 text-xs text-ink-soft">
            <div className="flex items-center gap-2">
              <Lock size={12} aria-hidden />
              <span>Who sees this day</span>
              <div className="flex rounded-lg border border-line bg-surface p-0.5" role="group" aria-label="Who sees this day">
                {VISIBILITIES.map((v) => (
                  <form key={v} action={setDayVisibilityAction.bind(null, day.id, v)}>
                    <button aria-pressed={day.visibility === v} className={`rounded-md px-2.5 py-1 ${day.visibility === v ? "bg-hover text-ink" : "hover:text-ink"}`}>
                      {VISIBILITY_LABEL[v]}
                    </button>
                  </form>
                ))}
              </div>
            </div>
            {gearOptions.length > 0 && <DayGearPicker dayId={day.id} currentGearId={day.gear?.id ?? null} options={gearOptions} />}
            {sameDayOthers.map((other) => (
              <MergeDayButton
                key={other.id}
                primaryId={day.id}
                otherId={other.id}
                otherLabel={`${clockTime(other.startedAt, day.timezone)} (${other.runCount} runs)`}
              />
            ))}
          </div>
        )}
      </header>

      {day.flagged && (
        <div className="rounded-xl border border-warn/30 bg-warn/10 p-4 text-sm text-warn">
          <strong className="font-semibold">Not on the leaderboard yet.</strong> <span className="text-ink-soft">{flagReasons.join(" ")}</span>
        </div>
      )}

      <DayMediaBar
        dayId={day.id}
        isMine={isMine}
        initialCaption={day.caption ?? null}
        initialPhotos={dayPhotos.map((p) => ({ id: p.id, url: `/api/photos/${p.id}`, width: p.width, height: p.height }))}
        maxPhotos={ownerEnt.maxPhotosPerDay}
      />

      {/* Session Telemetry Bento */}
      <section className="card space-y-3 p-5">
        <div className="flex items-center justify-between gap-2">
          <span className="label">Session Telemetry</span>
          <span className="num text-xs text-ink-soft">
            {day.runCount} {day.runCount === 1 ? "descent" : "descents"}
            {day.liftCount > 0 ? ` · ${day.liftCount} ${day.liftCount === 1 ? "lift" : "lifts"}` : ""}
          </span>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="card-raised flex flex-col gap-1 p-3.5">
            <span className="label flex items-center gap-1.5">
              <Gauge size={13} className="text-speed" aria-hidden /> Max Speed
            </span>
            <span className="num text-2xl font-bold text-speed">
              {mph(day.maxSpeedMps)}
              <span className="ml-1 font-sans text-xs font-medium text-ink-soft">mph</span>
            </span>
          </div>
          <div className="card-raised flex flex-col gap-1 p-3.5">
            <span className="label flex items-center gap-1.5">
              <Route size={13} className="text-ink-soft" aria-hidden /> Distance
            </span>
            <span className="num text-2xl font-bold text-ink">
              {miles(day.distanceM)}
              <span className="ml-1 font-sans text-xs font-medium text-ink-soft">mi</span>
            </span>
          </div>
          <div className="card-raised flex flex-col gap-1 p-3.5">
            <span className="label flex items-center gap-1.5">
              <Timer size={13} className="text-vert" aria-hidden /> Ski Time
            </span>
            <span className="num text-2xl font-bold text-vert">{duration(day.skiTimeS * 1000)}</span>
          </div>
          <div className="card-raised flex flex-col gap-1 p-3.5">
            <span className="label flex items-center gap-1.5">
              <Armchair size={13} className="text-lift" aria-hidden /> Lift Time
            </span>
            <span className="num text-2xl font-bold text-lift">{duration(day.liftTimeS * 1000)}</span>
          </div>
        </div>

        <div className={`grid gap-3 ${day.uphillM > 0 ? "grid-cols-3" : "grid-cols-2 sm:grid-cols-3"}`}>
          <div className="card-raised flex items-center justify-between gap-2 px-3.5 py-2.5">
            <span className="label flex items-center gap-1.5">
              <Hash size={12} className="text-ink-soft" aria-hidden /> Runs
            </span>
            <span className="num text-base font-semibold text-ink">{day.runCount}</span>
          </div>
          {day.uphillM > 0 ? (
            <div className="card-raised flex items-center justify-between gap-2 border-uphill/30 px-3.5 py-2.5">
              <span className="label flex items-center gap-1.5 text-uphill">
                <TrendingUp size={12} className="text-uphill" aria-hidden /> Uphill
              </span>
              <span className="num text-base font-semibold text-uphill">
                +{feet(day.uphillM)} <span className="font-sans text-[11px] font-normal text-ink-soft">ft</span>
              </span>
            </div>
          ) : (
            <div className="card-raised flex items-center justify-between gap-2 px-3.5 py-2.5">
              <span className="label flex items-center gap-1.5">
                <Armchair size={12} className="text-lift" aria-hidden /> Lifts
              </span>
              <span className="num text-base font-semibold text-lift">{day.liftCount}</span>
            </div>
          )}
          <div className="card-raised col-span-2 flex items-center justify-between gap-2 px-3.5 py-2.5 sm:col-span-1">
            <span className="label flex items-center gap-1.5">
              <Mountain size={12} className="text-accent" aria-hidden /> Peak
            </span>
            <span className="num text-base font-semibold text-ink">
              {feet(day.peakEleM)} <span className="font-sans text-[11px] font-normal text-ink-soft">ft</span>
            </span>
          </div>
        </div>
      </section>

      <DayExplorer track={track} segments={segments} labels={labels} timeZone={day.timezone} runs={runSocial} />

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="card p-5">
          <SectionTitle>Where the day went</SectionTitle>
          <DayBreakdown day={day} />
          <dl className="mt-5 grid grid-cols-3 gap-4 border-t border-line pt-4">
            <Stat size="sm" label="Avg run speed" value={mph(avgRunSpeed)} unit="mph" />
            <Stat size="sm" label="Longest run" value={miles(day.longestRunM)} unit="mi" />
            <Stat size="sm" label="Tallest run" value={feet(day.tallestRunM)} unit="ft" />
          </dl>
        </section>

        <section className="card p-5">
          <SectionTitle right={slug ? undefined : "Trail names need a mapped resort"}>Trails</SectionTitle>
          {diffTotal > 0 ? (
            <>
              <div className="flex h-2.5 gap-0.5 overflow-hidden rounded-full">
                {DIFFICULTY_ORDER.filter((d) => byDiff.get(d)).map((d) => (
                  <div key={d} style={{ flexGrow: byDiff.get(d), background: DIFFICULTY_COLOR[d] }} title={DIFFICULTY_NAME[d]} />
                ))}
              </div>
              <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-sm">
                {DIFFICULTY_ORDER.filter((d) => byDiff.get(d)).map((d) => (
                  <li key={d} className="flex items-center gap-2">
                    <Difficulty level={d} size={10} />
                    <span className="text-ink-soft">{DIFFICULTY_NAME[d]}</span>
                    <span className="num">{Math.round((byDiff.get(d)! / diffTotal) * 100)}%</span>
                  </li>
                ))}
              </ul>
              <div className="mt-5 grid grid-cols-1 gap-4 border-t border-line pt-4 text-sm sm:grid-cols-2">
                <div>
                  <div className="label mb-2">Most skied</div>
                  <ul className="space-y-1.5">
                    {topTrails.map(([name, v]) => (
                      <li key={name} className="flex items-center gap-2.5 rounded-lg border border-line bg-raised px-3 py-2">
                        <Difficulty level={v.difficulty} size={11} />
                        <span className="truncate font-medium text-ink">{name}</span>
                        <span className="num ml-auto text-xs font-semibold text-vert">×{v.n}</span>
                      </li>
                    ))}
                  </ul>
                </div>
                <div>
                  <div className="label mb-2">Lifts</div>
                  <ul className="space-y-1.5">
                    {topLifts.map(([name, n]) => (
                      <li key={name} className="flex items-center gap-2.5 rounded-lg border border-lift/25 bg-bg px-3 py-2">
                        <Armchair size={13} className="shrink-0 text-lift" aria-hidden />
                        <span className="truncate font-medium text-lift">{name}</span>
                        <span className="num ml-auto text-xs font-semibold text-lift">×{n}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            </>
          ) : (
            <p className="text-sm text-ink-soft">
              {slug ? "No named trails matched this track." : `We don't have a trail map for ${day.resortName ?? "this area"} yet, so runs are numbered instead of named.`}
            </p>
          )}
        </section>
      </div>

      {companions.length > 0 && (
        <section className="card p-5">
          <SectionTitle
            right={
              slug ? (
                <Link href={`/days/${day.id}/replay`} className="text-accent hover:text-accent-strong">
                  Watch together in 3D
                </Link>
              ) : undefined
            }
          >
            Skied with
          </SectionTitle>
          <ul className="flex flex-wrap gap-3">
            {companions.map((c) => (
              <li key={c.day.id}>
                <Link href={`/days/${c.day.id}`} className="card-raised flex items-center gap-3 px-3 py-2 hover:border-line-strong">
                  <Avatar user={c.user} size={30} />
                  <div className="text-sm">
                    <div className="font-medium">{c.user.displayName}</div>
                    <div className="num text-xs text-ink-soft">
                      {[c.runs && `${c.runs} ${c.runs === 1 ? "run" : "runs"}`, c.lifts && `${c.lifts} ${c.lifts === 1 ? "lift" : "lifts"}`].filter(Boolean).join(" · ")} together
                    </div>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="card p-5">
        <SectionTitle right={comments.length ? <span className="num">{comments.length}</span> : undefined}>Comments</SectionTitle>
        {comments.length > 0 && (
          <ul className="mb-4 space-y-4">
            {comments.map((c) => (
              <li key={c.id} className="flex gap-3">
                <Link href={`/u/${c.user.username}`} className="shrink-0">
                  <Avatar user={c.user} size={30} />
                </Link>
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline gap-2 text-sm">
                    <Link href={`/u/${c.user.username}`} className="font-medium hover:text-accent">
                      {c.user.displayName}
                    </Link>
                    <span className="text-xs text-ink-faint">{c.createdAt.toLocaleDateString("en-US", { month: "short", day: "numeric" })}</span>
                    {c.canDelete && (
                      <form action={deleteCommentAction.bind(null, c.id, day.id)} className="ml-auto">
                        <button className="text-xs text-ink-faint hover:text-bad">Delete</button>
                      </form>
                    )}
                  </div>
                  <p className="mt-0.5 text-sm whitespace-pre-wrap text-ink-soft">{c.body}</p>
                </div>
              </li>
            ))}
          </ul>
        )}
        {canComment ? (
          <CommentForm dayId={day.id} />
        ) : (
          <p className="text-sm text-ink-soft">
            <Link href="/login" className="text-accent hover:text-accent-strong">
              Sign in
            </Link>{" "}
            to comment.
          </p>
        )}
      </section>

      {isMine ? (
        <form action={deleteDay.bind(null, day.id)} className="text-right">
          <button className="text-sm text-ink-faint hover:text-bad">Delete this day</button>
        </form>
      ) : me ? (
        <div className="flex justify-end">
          <SafetyActions username={day.user.username} targetType="day" targetId={day.id} />
        </div>
      ) : null}
    </div>
  );
}
