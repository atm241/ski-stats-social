import { ArrowRight, CheckCircle2, Lock, Mountain, Trophy, Users } from "lucide-react";
import Link from "next/link";
import { SectionTitle } from "@/components/ui";
import { currentUser } from "@/lib/auth";
import { listChallenges } from "@/lib/challenges";
import { CHALLENGE_METRICS, formatChallengeValue } from "@/lib/challengesShared";
import { seasonsWithData } from "@/lib/days";
import { listMountains } from "@/lib/mountain/registry";
import { currentSeasonKey, seasonLabel } from "@/lib/season";
import { CreateChallengeForm } from "./CreateChallengeForm";

export const metadata = { title: "Crew Challenges" };

export default async function ChallengesHubPage() {
  const [me, challenges, mountains, seasons] = await Promise.all([
    currentUser(),
    currentUser().then((u) => listChallenges(u)),
    listMountains(),
    seasonsWithData(),
  ]);
  const defaultSeason = seasons[0] ?? currentSeasonKey();

  return (
    <div className="mx-auto max-w-4xl space-y-8">
      <header className="space-y-1">
        <h1 className="flex items-center gap-2 text-3xl font-semibold tracking-tight">
          <Trophy size={26} className="text-warn" aria-hidden /> Crew Season Challenges
        </h1>
        <p className="text-sm text-ink-soft">
          Set a season vertical goal, uphill dawn-patrol target, or resort-passport sprint with your ski crew — progress updates automatically from uploaded days.
        </p>
      </header>

      {challenges.length > 0 && (
        <section className="space-y-3">
          <SectionTitle right={`${challenges.length} active`}>Active challenges</SectionTitle>
          <div className="grid gap-3 sm:grid-cols-2">
            {challenges.map((c) => (
              <Link key={c.id} href={`/challenges/${c.code}`} className="card group flex flex-col justify-between gap-3 p-4 transition-colors hover:border-line-strong hover:bg-raised">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="truncate font-semibold group-hover:text-accent">{c.title}</span>
                    {c.joined && (
                      <span className="chip border-good/40! bg-good/10! text-[10px]! text-good">
                        <CheckCircle2 size={10} aria-hidden /> Joined
                      </span>
                    )}
                    {c.visibility === "friends" && (
                      <span className="chip text-[10px]!">
                        <Lock size={9} aria-hidden /> Crew
                      </span>
                    )}
                  </div>
                  {c.description && <p className="line-clamp-2 text-xs text-ink-soft">{c.description}</p>}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3 text-xs">
                  <div className="flex flex-wrap items-center gap-2 text-ink-soft">
                    <span className="num font-semibold text-vert">Goal: {formatChallengeValue(c.metric, c.target)}</span>
                    <span>· {seasonLabel(c.seasonKey)}</span>
                    {c.mountainName && (
                      <span className="inline-flex items-center gap-1">
                        <Mountain size={11} aria-hidden /> {c.mountainName}
                      </span>
                    )}
                  </div>
                  <span className="num inline-flex items-center gap-1 text-ink-faint">
                    <Users size={11} aria-hidden /> {c.memberCount} <ArrowRight size={12} aria-hidden />
                  </span>
                </div>
                <div className="text-[11px] text-ink-faint">
                  {CHALLENGE_METRICS[c.metric].label} · hosted by {c.creatorName}
                </div>
              </Link>
            ))}
          </div>
        </section>
      )}

      {me ? (
        <section className="space-y-3">
          <SectionTitle>Create a custom challenge</SectionTitle>
          <CreateChallengeForm mountains={mountains.map((m) => ({ slug: m.slug, name: m.name }))} defaultSeason={defaultSeason} />
        </section>
      ) : (
        <div className="card p-6 text-center text-sm text-ink-soft">
          <Link href="/login?next=/challenges" className="font-medium text-accent hover:underline">
            Sign in
          </Link>{" "}
          to join a challenge or launch one for your crew.
        </div>
      )}
    </div>
  );
}
