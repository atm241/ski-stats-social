import { ArrowLeft, Swords } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ReplayViewer } from "@/components/ReplayViewer";
import { ShareReplayButton } from "@/components/ShareReplayButton";
import { currentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { dayDetail, WITH_TRACK } from "@/lib/days";
import { feet, prettyDate } from "@/lib/format";
import { loadGhostRace } from "@/lib/ghosts";
import { mountainSlugForResort } from "@/lib/mountain/registry";
import { canSeeDay, trackFor, visibleDays } from "@/lib/privacy";
import { activeShareCodeForDay } from "@/lib/shareLinks";
import { parseSkierKit } from "@/lib/skierKit";
import { skiedWith } from "@/lib/social";

/** "Dana · Alta Ski Area, Feb 15" */
export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const day = await prisma.skiDay.findUnique({ where: { id }, select: { userId: true, visibility: true, resortName: true, localDate: true, user: { select: { displayName: true } } } });
  if (!day || !(await canSeeDay(day, await currentUser()))) return { title: "Not found" };
  return { title: `Replay: ${day.user.displayName} · ${day.resortName ?? "Backcountry"}, ${prettyDate(day.localDate, { month: "short", day: "numeric" })}` };
}

export default async function ReplayPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ embed?: string; ghost?: string; seg?: string }>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const embed = sp.embed === "1";
  const me = await currentUser();

  // Friend-only Run-Start Ghost Race mode: ?ghost=<friendRunId>&seg=<mySegmentIndex>
  if (sp.ghost && sp.seg !== undefined) {
    const race = await loadGhostRace(id, Number(sp.seg), sp.ghost, me);
    if (!race) notFound();
    const title = `${race.myDay.user.displayName} vs ${race.opponent.rider.displayName} · ${race.trail}`;
    return (
      <div className="space-y-4" data-embed={embed || undefined}>
        <div className="flex flex-wrap items-end justify-between gap-2" data-embed-hide>
          <div>
            <Link href={`/mountains/${race.slug}/runs/${encodeURIComponent(race.trail)}`} className="inline-flex items-center gap-1.5 text-sm text-ink-soft hover:text-ink">
              <ArrowLeft size={14} aria-hidden /> Back to {race.trail}
            </Link>
            <h1 className="mt-2 flex items-center gap-2.5 text-3xl font-semibold tracking-tight">
              <Swords size={24} className="text-accent" aria-hidden /> Ghost Race
            </h1>
            <p className="num mt-1 text-sm text-ink-soft">
              {title} · run-start aligned ({Math.round(race.myDurationS)}s vs {Math.round(race.opponent.durationS)}s)
            </p>
          </div>
        </div>
        <ReplayViewer
          slug={race.slug}
          track={race.myTrack}
          segments={race.mySegments}
          timeZone={race.myDay.timezone}
          rider={{ avatar: race.myDay.user.avatar, displayName: race.myDay.user.displayName, kit: parseSkierKit(race.myDay.user.kit) }}
          ghost={race.opponent}
          title={title}
        />
        <p className="text-xs text-ink-faint" data-embed-hide>Both skiers drop in at the exact same elapsed second. Friend-only ghost racing.</p>
      </div>
    );
  }

  const day = await prisma.skiDay.findUnique({ where: { id }, include: { user: true }, omit: WITH_TRACK });
  if (!day || !(await canSeeDay(day, me))) notFound();
  const slug = await mountainSlugForResort(day.resortName);
  const { track: fullTrack, segments, tricks } = dayDetail(day);
  const track = trackFor(fullTrack, day.user, me);
  const isMine = me?.id === day.userId;
  // friends who skied with them ride along in the replay (each with their own track privacy)
  const [companions, shareCode] = await Promise.all([
    slug ? skiedWith(day, { track: fullTrack, segments }, await visibleDays(me)) : Promise.resolve([]),
    isMine ? activeShareCodeForDay(me!.id, day.id) : Promise.resolve(null),
  ]);
  const title = `${day.user.displayName} · ${day.resortName} · ${prettyDate(day.localDate, { month: "short", day: "numeric", year: "numeric" })}`;

  return (
    <div className="space-y-4" data-embed={embed || undefined}>
      <div className="flex flex-wrap items-end justify-between gap-2" data-embed-hide>
        <div>
          <Link href={`/days/${day.id}`} className="inline-flex items-center gap-1.5 text-sm text-ink-soft hover:text-ink">
            <ArrowLeft size={14} aria-hidden /> Back to the day
          </Link>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight">Replay</h1>
          <p className="num mt-1 text-sm text-ink-soft">
            {title} · {feet(day.verticalM)} ft over {day.runCount} runs
          </p>
          {companions.length > 0 && (
            <p className="mt-1 text-sm text-ink-soft">
              Skiing with {companions.map((c) => `${c.user.displayName} (${c.runs} ${c.runs === 1 ? "run" : "runs"} together)`).join(", ")}
            </p>
          )}
        </div>
        {isMine && slug && <ShareReplayButton dayId={day.id} initialCode={shareCode} />}
      </div>
      {slug ? (
        <ReplayViewer
          slug={slug}
          track={track}
          segments={segments}
          timeZone={day.timezone}
          rider={{ avatar: day.user.avatar, displayName: day.user.displayName, kit: parseSkierKit(day.user.kit) }}
          companions={companions.map((c) => ({ track: trackFor(c.track, c.user, me), segments: c.segments, rider: { avatar: c.user.avatar, displayName: c.user.displayName, kit: parseSkierKit(c.user.kit) } }))}
          measuredTricks={tricks}
          title={title}
        />
      ) : (
        <p className="card p-6 text-center text-sm text-ink-soft">There&apos;s no 3D model of {day.resortName ?? "this area"} yet.</p>
      )}
      <p className="text-xs text-ink-faint" data-embed-hide>Lunch and lift lines are sped through so the skiing gets the screen time. Tap Full day to switch to Director Cut, or 9:16 for a quick social reel.</p>
    </div>
  );
}
