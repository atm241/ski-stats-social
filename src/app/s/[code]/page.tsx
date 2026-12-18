import { Armchair, ArrowDownRight, ArrowUpRight, CalendarDays, Hash, Mountain, Sparkles } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Avatar } from "@/components/Avatar";
import { CompletionCard } from "@/components/Completion";
import { MountainViewer } from "@/components/MountainViewer";
import { ReplayViewer } from "@/components/ReplayViewer";
import { SectionTitle, Stat } from "@/components/ui";
import { APP_NAME } from "@/lib/brand";
import { feet, prettyDate } from "@/lib/format";
import { resolveShareLink } from "@/lib/shareLinks";
import { parseSkierKit } from "@/lib/skierKit";
import { formatDateRange } from "@/lib/tripCluster";

type Params = { params: Promise<{ code: string }> };

export async function generateMetadata({ params }: Params) {
  const { code } = await params;
  const shared = await resolveShareLink(code);
  if (!shared) return { title: "Shared link not found" };
  if (shared.kind === "day") {
    const { day } = shared;
    const title = `${day.user.displayName} · ${day.resortName ?? "Backcountry"} · +${feet(day.verticalM)} ft 3D Replay`;
    const description = day.caption
      ? `${day.caption} · ${day.runCount} runs on ${prettyDate(day.localDate, { month: "short", day: "numeric", year: "numeric" })} — interactive 3D replay on ${APP_NAME}.`
      : `${day.runCount} runs on ${prettyDate(day.localDate, { month: "short", day: "numeric", year: "numeric" })} — interactive 3D ski replay on ${APP_NAME}.`;
    return {
      title,
      description,
      openGraph: { title, description, type: "article" },
      twitter: { card: "summary_large_image", title, description },
    };
  }
  const { trip, user, totals } = shared.tripView;
  const title = `${user.displayName} · ${trip.title} · +${feet(totals.verticalM)} ft`;
  const description = `${totals.days} ski days on ${APP_NAME} — interactive 3D Trip Conquest.`;
  return {
    title,
    description,
    openGraph: { title, description, type: "article" },
    twitter: { card: "summary_large_image", title, description },
  };
}

/** Zero-install interactive 3D Day Replay or Trip Chapter shared via a revocable /s/<code> link. */
export default async function SharedPage({ params }: Params) {
  const { code } = await params;
  const shared = await resolveShareLink(code);
  if (!shared) notFound();

  if (shared.kind === "trip") {
    const { trip, user, days, totals: t, runs, lifts, crew, conquest } = shared.tripView;
    return (
      <div className="space-y-6">
        <header className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <Avatar user={user} size={42} />
            <div>
              <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{trip.title}</h1>
              <p className="num mt-0.5 text-sm text-ink-soft">
                {user.displayName} · {formatDateRange(trip.startDate, trip.endDate)} · <span className="font-medium text-vert">+{feet(t.verticalM)} ft</span> over {t.days}{" "}
                {t.days === 1 ? "day" : "days"}
              </p>
              {crew.length > 0 && <p className="mt-0.5 text-xs text-ink-soft">Crew: {crew.map((c) => c.user.displayName).join(", ")}</p>}
            </div>
          </div>
          <Link href="/login" className="btn-ghost text-sm">
            <Mountain size={15} aria-hidden /> Track your trips in 3D <ArrowUpRight size={14} aria-hidden />
          </Link>
        </header>

        <section className="card grid grid-cols-2 gap-6 p-5 sm:grid-cols-4">
          <Stat label="Trip vertical" value={feet(t.verticalM)} unit="ft" icon={ArrowDownRight} accent="var(--color-vert)" />
          <Stat label="Days" value={String(t.days)} icon={CalendarDays} />
          <Stat label="Runs" value={String(runs)} icon={Hash} />
          <Stat label="Lifts" value={String(lifts)} icon={Armchair} accent="var(--color-lift)" />
        </section>

        {conquest && (
          <section className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <SectionTitle>3D Trip Conquest · {conquest.name}</SectionTitle>
              {conquest.newlyUnlocked.length > 0 && (
                <span className="chip border-accent/40! bg-accent-dim! text-accent!">
                  <Sparkles size={12} aria-hidden /> {conquest.newlyUnlocked.length} new trails unlocked
                </span>
              )}
            </div>
            <MountainViewer slug={conquest.slug} skiedRuns={conquest.completion.skiedNames} initialMine />
            <CompletionCard c={conquest.completion} />
          </section>
        )}

        <section className="card divide-y divide-line overflow-hidden">
          {days.map((d) => (
            <div key={d.id} className="flex items-center justify-between gap-4 px-4 py-3 text-sm">
              <div>
                <div className="font-medium">{d.resortName ?? "Backcountry"}</div>
                <div className="text-xs text-ink-soft">{prettyDate(d.localDate)}</div>
              </div>
              <div className="num text-right">
                <div className="font-semibold text-vert">+{feet(d.verticalM)} ft</div>
                <div className="text-xs text-ink-faint">{d.runCount} runs</div>
              </div>
            </div>
          ))}
        </section>

        <p className="text-xs text-ink-faint">Shared via {APP_NAME}.</p>
      </div>
    );
  }

  const { day, slug, track, segments, companions } = shared;
  const title = `${day.user.displayName} · ${day.resortName ?? "Backcountry"} · ${prettyDate(day.localDate, { month: "short", day: "numeric", year: "numeric" })}`;

  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <Avatar user={day.user} size={40} />
          <div>
            <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{day.resortName ?? "Backcountry"}</h1>
            <p className="num mt-0.5 text-sm text-ink-soft">
              {day.user.displayName} · {prettyDate(day.localDate, { month: "short", day: "numeric", year: "numeric" })} ·{" "}
              <span className="font-medium text-vert">+{feet(day.verticalM)} ft</span> over {day.runCount} runs
            </p>
            {companions.length > 0 && (
              <p className="mt-0.5 text-xs text-ink-soft">
                Skiing with {companions.map((c) => `${c.rider.displayName} (${c.runs} ${c.runs === 1 ? "run" : "runs"} together)`).join(", ")}
              </p>
            )}
          </div>
        </div>
        <Link href="/login" className="btn-ghost text-sm">
          <Mountain size={15} aria-hidden /> Track your days in 3D <ArrowUpRight size={14} aria-hidden />
        </Link>
      </header>

      {slug ? (
        <ReplayViewer
          slug={slug}
          track={track}
          segments={segments}
          timeZone={day.timezone}
          rider={{ avatar: day.user.avatar, displayName: day.user.displayName, kit: parseSkierKit(day.user.kit) }}
          companions={companions.map((c) => ({ track: c.track, segments: c.segments, rider: c.rider }))}
          title={title}
        />
      ) : (
        <p className="card p-6 text-center text-sm text-ink-soft">There&apos;s no 3D model of {day.resortName ?? "this area"} yet.</p>
      )}

      <p className="text-xs text-ink-faint">Drag to orbit the mountain, or tap Full day → Director Cut &amp; 9:16 for a quick highlight reel. Shared via {APP_NAME}.</p>
    </div>
  );
}
