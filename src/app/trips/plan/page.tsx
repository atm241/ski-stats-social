import { ArrowLeft, ArrowRight, CalendarDays } from "lucide-react";
import Link from "next/link";
import { SectionTitle } from "@/components/ui";
import { currentUser } from "@/lib/auth";
import { listMountains } from "@/lib/mountain/registry";
import { userTripPolls } from "@/lib/tripPolls";
import { CreateTripPollForm } from "./CreateTripPollForm";

export const metadata = { title: "Plan a trip" };

export default async function TripPlannerHubPage() {
  const [me, mountains] = await Promise.all([currentUser(), listMountains()]);
  const polls = me ? await userTripPolls(me.id) : [];

  return (
    <div className="max-w-4xl space-y-8">
      <header className="space-y-1">
        <Link href="/plans" className="inline-flex items-center gap-1 text-xs text-ink-soft hover:text-ink">
          <ArrowLeft size={12} aria-hidden /> Who&apos;s skiing
        </Link>
        <h1 className="text-3xl font-bold tracking-tight">Plan a trip</h1>
      </header>
      <p className="text-sm text-ink-soft">Pick two to six mountains, send the poll to your crew, and let everyone vote.</p>

      {me ? (
        <section className="space-y-3">
          <SectionTitle>Start a poll</SectionTitle>
          <CreateTripPollForm mountains={mountains.map((m) => ({ slug: m.slug, name: m.name }))} />
        </section>
      ) : (
        <div className="card space-y-3 p-6 text-center text-sm text-ink-soft">
          <p>
            <Link href="/login?next=/trips/plan" className="font-medium text-accent hover:underline">
              Sign in
            </Link>{" "}
            to start a crew resort poll or cast votes with your crew.
          </p>
          <p className="text-xs text-ink-faint">
            Want to see how it works first?{" "}
            <Link href="/trips/plan/WASAT7" className="text-accent hover:underline">
              Preview the sample 2027 Wasatch Pow Trip poll →
            </Link>
          </p>
        </div>
      )}

      {polls.length > 0 && (
        <section className="space-y-3">
          <SectionTitle right={`${polls.length} active`}>Your polls</SectionTitle>
          <ul className="card divide-y divide-line overflow-hidden">
            {polls.map((p) => (
              <li key={p.id}>
                <Link href={`/trips/plan/${p.code}`} className="flex items-center justify-between gap-4 px-5 py-3.5 transition-colors hover:bg-raised">
                  <div className="min-w-0">
                    <div className="truncate font-semibold">{p.title}</div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-ink-soft">
                      {p.targetDates && (
                        <span className="inline-flex items-center gap-1">
                          <CalendarDays size={11} aria-hidden /> {p.targetDates}
                        </span>
                      )}
                      <span>· {p.optionCount} mountains</span>
                      <span>· {p.voteCount} votes</span>
                      <span>· hosted by {p.hostName}</span>
                    </div>
                  </div>
                  <ArrowRight size={15} className="shrink-0 text-ink-faint" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
