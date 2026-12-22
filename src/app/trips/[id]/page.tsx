import { Armchair, ArrowDownRight, CalendarDays, Gauge, Hash, Route, Sparkles, Timer, Users } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Avatar } from "@/components/Avatar";
import { CompletionCard } from "@/components/Completion";
import { DayCard } from "@/components/DayCard";
import { MountainViewer } from "@/components/MountainViewer";
import { ShareTripButton } from "@/components/ShareTripButton";
import { SectionTitle, Stat } from "@/components/ui";
import { SafetyActions } from "@/components/SafetyActions";
import { currentUser } from "@/lib/auth";
import { duration, feet, miles, mph } from "@/lib/format";
import { formatDateRange } from "@/lib/tripCluster";
import { loadTrip } from "@/lib/trips";
import { TripEditor } from "./TripEditor";

type Params = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Params) {
  const { id } = await params;
  const view = await loadTrip(id, await currentUser());
  if (!view) return { title: "Trip not found" };
  return { title: `${view.trip.title} · ${view.user.displayName}` };
}

export default async function TripPage({ params }: Params) {
  const { id } = await params;
  const me = await currentUser();
  const view = await loadTrip(id, me);
  if (!view) notFound();
  const { trip, user, isMine, shareCode, days, totals: t, runs, lifts, maxSpeedMps, crew, conquest } = view;

  return (
    <div className="space-y-8">
      <header className="space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <Link href={`/u/${user.username}`} className="inline-flex items-center gap-2 text-sm text-ink-soft hover:text-ink">
              <Avatar user={user} size={22} />
              {user.displayName} · Trip chapter
            </Link>
            <h1 className="mt-2 text-3xl font-semibold tracking-tight sm:text-4xl">{trip.title}</h1>
            <p className="num mt-1 text-sm text-ink-soft">
              {formatDateRange(trip.startDate, trip.endDate)} · {t.days} ski {t.days === 1 ? "day" : "days"}
              {trip.primaryResort ? ` · ${trip.primaryResort}` : ""}
            </p>
            {trip.notes && <p className="mt-2 max-w-2xl text-sm whitespace-pre-wrap text-ink-soft">{trip.notes}</p>}
          </div>
          {isMine && (
            <div className="flex flex-wrap items-center gap-2">
              <TripEditor tripId={trip.id} initialTitle={trip.title} initialNotes={trip.notes} />
              <ShareTripButton tripId={trip.id} initialCode={shareCode} />
            </div>
          )}
        </div>
      </header>

      <section className="card grid grid-cols-2 gap-x-6 gap-y-6 p-5 sm:grid-cols-4 lg:grid-cols-7">
        <div className="col-span-2">
          <Stat label="Trip vertical" value={feet(t.verticalM)} unit="ft" icon={ArrowDownRight} accent="var(--color-vert)" size="lg" />
        </div>
        <Stat label="Days" value={String(t.days)} icon={CalendarDays} />
        <Stat label="Runs" value={String(runs)} icon={Hash} />
        <Stat label="Lifts" value={String(lifts)} icon={Armchair} accent="var(--color-lift)" />
        <Stat label="Top speed" value={mph(maxSpeedMps)} unit="mph" icon={Gauge} accent="var(--color-speed)" />
        <Stat label="Ski time" value={duration(t.skiTimeS * 1000)} icon={Timer} />
      </section>

      {conquest && (
        <section className="space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div>
              <SectionTitle right={`${conquest.completion.skied} of ${conquest.completion.total} runs skied on this trip`}>3D Trip Conquest · {conquest.name}</SectionTitle>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {conquest.newlyUnlocked.length > 0 && (
                <span className="chip border-accent/40! bg-accent-dim! text-accent!">
                  <Sparkles size={12} aria-hidden /> {conquest.newlyUnlocked.length} new {conquest.newlyUnlocked.length === 1 ? "trail" : "trails"} unlocked!
                </span>
              )}
              {conquest.totalLifts > 0 && (
                <span className="chip num">
                  <Armchair size={12} className="text-lift" aria-hidden /> {conquest.liftsRidden.length} / {conquest.totalLifts} lifts ridden
                </span>
              )}
            </div>
          </div>

          <MountainViewer slug={conquest.slug} skiedRuns={conquest.completion.skiedNames} initialMine />

          <div className="grid gap-6 lg:grid-cols-3">
            <CompletionCard c={conquest.completion} />
            {conquest.newlyUnlocked.length > 0 && (
              <div className="card p-5 lg:col-span-2">
                <SectionTitle right="first time ever">Newly unlocked runs</SectionTitle>
                <div className="flex flex-wrap gap-2">
                  {conquest.newlyUnlocked.map((name) => (
                    <Link
                      key={name}
                      href={`/mountains/${conquest.slug}/runs/${encodeURIComponent(name)}`}
                      className="chip hover:border-accent/60 hover:text-ink"
                    >
                      {name}
                    </Link>
                  ))}
                </div>
              </div>
            )}
          </div>
        </section>
      )}

      {crew.length > 0 && (
        <section className="card p-5">
          <SectionTitle>
            <span className="inline-flex items-center gap-1.5">
              <Users size={13} aria-hidden /> Trip crew
            </span>
          </SectionTitle>
          <ul className="flex flex-wrap gap-3">
            {crew.map((c) => (
              <li key={c.user.id}>
                <Link href={`/u/${c.user.username}`} className="card-raised flex items-center gap-3 px-3.5 py-2.5 hover:border-line-strong">
                  <Avatar user={c.user} size={32} />
                  <div className="text-sm">
                    <div className="font-medium">{c.user.displayName}</div>
                    <div className="num text-xs text-ink-soft">
                      {c.sharedDays} {c.sharedDays === 1 ? "day" : "days"} · {c.runs} runs · {c.lifts} lifts together
                    </div>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section>
        <SectionTitle right={`${days.length} ${days.length === 1 ? "day" : "days"} · ${miles(t.distanceM)} mi total`}>
          <span className="inline-flex items-center gap-1.5">
            <Route size={13} aria-hidden /> Daily log
          </span>
        </SectionTitle>
        <div className="card divide-y divide-line overflow-hidden">
          {days.map((d) => (
            <DayCard key={d.id} day={d} />
          ))}
        </div>
      </section>

      {me && !isMine && (
        <div className="flex justify-end">
          <SafetyActions username={user.username} targetType="trip" targetId={trip.id} />
        </div>
      )}
    </div>
  );
}
