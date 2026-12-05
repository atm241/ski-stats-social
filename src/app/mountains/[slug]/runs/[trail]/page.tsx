import { ArrowLeft, Heart, Repeat2, Swords, Users } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Avatar } from "@/components/Avatar";
import { Difficulty, DIFFICULTY_NAME, SectionTitle } from "@/components/ui";
import { currentUser } from "@/lib/auth";
import { mph, prettyDate } from "@/lib/format";
import { listMountains } from "@/lib/mountain/registry";
import { trailBoards } from "@/lib/runs";

type Params = { params: Promise<{ slug: string; trail: string }> };

export async function generateMetadata({ params }: Params) {
  const { trail } = await params;
  return { title: `${decodeURIComponent(trail)} leaderboard` };
}

/** One trail's boards: Local Legends (most laps), most-liked runs, and private crew runs (friends-only). */
export default async function TrailBoardPage({ params }: Params) {
  const { slug, trail: raw } = await params;
  const trail = decodeURIComponent(raw);
  const mountain = (await listMountains()).find((m) => m.slug === slug);
  if (!mountain) notFound();
  const me = await currentUser();
  const { legends, liked, friends, totalRuns, difficulty } = await trailBoards(slug, trail, me);
  if (!totalRuns && !friends.length) notFound();

  const rankClass = (i: number) => `num w-6 text-right ${i < 3 ? "text-accent" : "text-ink-faint"}`;
  return (
    <div className="mx-auto max-w-4xl space-y-8">
      <div>
        <Link href={`/mountains/${slug}`} className="inline-flex items-center gap-1.5 text-sm text-ink-soft hover:text-ink">
          <ArrowLeft size={14} aria-hidden /> {mountain.name}
        </Link>
        <h1 className="mt-2 flex items-center gap-3 text-3xl font-semibold tracking-tight">
          <Difficulty level={difficulty} size={14} />
          {trail}
        </h1>
        <p className="num mt-1 text-sm text-ink-soft">
          {difficulty ? `${DIFFICULTY_NAME[difficulty] ?? difficulty} · ` : ""}
          {totalRuns} public {totalRuns === 1 ? "run" : "runs"} logged
        </p>
      </div>

      <div className="grid gap-6 md:grid-cols-2">
        <section>
          <SectionTitle right="most laps down this trail">Local legends</SectionTitle>
          <ol className="card divide-y divide-line overflow-hidden">
            {legends.map((r, i) => (
              <li key={r.user.id}>
                <Link href={`/days/${r.dayId}`} className="flex items-center gap-3 px-4 py-2.5 text-sm transition-colors hover:bg-raised">
                  <span className={rankClass(i)}>{i + 1}</span>
                  <Avatar user={r.user} size={26} />
                  <span className="min-w-0 flex-1 truncate">{r.user.displayName}</span>
                  <span className="text-xs text-ink-faint">{prettyDate(r.localDate, { month: "short", day: "numeric" })}</span>
                  <span className="num flex w-16 items-center justify-end gap-1 font-medium text-accent">
                    <Repeat2 size={12} aria-hidden /> {r.laps}
                  </span>
                </Link>
              </li>
            ))}
            {!legends.length && <li className="px-4 py-3 text-sm text-ink-soft">No public laps down this trail yet.</li>}
          </ol>
        </section>

        <section>
          <SectionTitle right="individual runs">Most liked</SectionTitle>
          <ol className="card divide-y divide-line overflow-hidden">
            {liked.map((r, i) => (
              <li key={r.id}>
                <Link href={`/days/${r.dayId}`} className="flex items-center gap-3 px-4 py-2.5 text-sm transition-colors hover:bg-raised">
                  <span className={rankClass(i)}>{i + 1}</span>
                  <Avatar user={r.user} size={26} />
                  <span className="min-w-0 flex-1 truncate">{r.user.displayName}</span>
                  <span className="text-xs text-ink-faint">{prettyDate(r.day.localDate, { month: "short", day: "numeric" })}</span>
                  <span className="num flex w-14 items-center justify-end gap-1 font-medium text-[#f472b6]">
                    <Heart size={12} fill="currentColor" aria-hidden /> {r.likeCount}
                  </span>
                </Link>
              </li>
            ))}
            {!liked.length && <li className="px-4 py-3 text-sm text-ink-soft">No likes yet. Like a run from its day page.</li>}
          </ol>
        </section>
      </div>

      {me && (() => {
        const myBest = friends.find((r) => r.user.id === me.id);
        return (
          <section>
            <SectionTitle right="private to you & mutual friends">
              <span className="inline-flex items-center gap-1.5">
                <Users size={13} aria-hidden /> Your crew on {trail}
              </span>
            </SectionTitle>
            <ol className="card divide-y divide-line overflow-hidden">
              {friends.map((r, i) => (
                <li key={r.runId} className="flex items-center gap-2 pr-3">
                  <Link href={`/days/${r.dayId}`} className="flex min-w-0 flex-1 items-center gap-3 px-4 py-2.5 text-sm transition-colors hover:bg-raised">
                    <span className={rankClass(i)}>{i + 1}</span>
                    <Avatar user={r.user} size={26} />
                    <span className="min-w-0 flex-1 truncate">{r.user.id === me.id ? "You" : r.user.displayName}</span>
                    <span className="text-xs text-ink-faint">{prettyDate(r.localDate, { month: "short", day: "numeric" })}</span>
                    <span className="num w-20 text-right font-medium">{mph(r.maxSpeedMps)} mph</span>
                  </Link>
                  {myBest && r.user.id !== me.id && (
                    <Link
                      href={`/days/${myBest.dayId}/replay?ghost=${r.runId}&seg=${myBest.segmentIndex}`}
                      className="btn-ghost shrink-0 px-2.5! py-1! text-xs!"
                      title={`Race ${r.user.displayName}'s ghost down ${trail} in 3D`}
                    >
                      <Swords size={12} aria-hidden /> Race 3D
                    </Link>
                  )}
                </li>
              ))}
              {!friends.length && <li className="px-4 py-3 text-sm text-ink-soft">Neither you nor your friends have logged a run down {trail} yet.</li>}
            </ol>
          </section>
        );
      })()}

      <p className="text-xs text-ink-faint">Public boards rank laps and likes on clean public days only—top speed stays private to you and your friends.</p>
    </div>
  );
}
