import { ArrowLeft, Compass } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { SafetyActions } from "@/components/SafetyActions";
import { currentUser } from "@/lib/auth";
import { getTripPoll } from "@/lib/tripPolls";
import { TripPollVoter } from "./TripPollVoter";

export async function generateMetadata({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const poll = await getTripPoll(code, await currentUser());
  return { title: poll ? `${poll.title} · Crew Trip Poll` : "Poll not found" };
}

export default async function TripPollPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const me = await currentUser();
  const poll = await getTripPoll(code, me);
  if (!poll) notFound();

  return (
    <div className="space-y-6">
      <header className="space-y-1">
        <Link href="/trips/plan" className="inline-flex items-center gap-1 text-xs text-ink-soft hover:text-ink">
          <ArrowLeft size={12} aria-hidden /> All trip polls
        </Link>
        <h1 className="flex items-center gap-2 text-3xl font-semibold tracking-tight">
          <Compass size={24} className="text-accent" aria-hidden /> {poll.title}
        </h1>
      </header>

      <TripPollVoter initialPoll={poll} signedIn={!!me} />
      {me && me.username !== poll.host.username && (
        <div className="flex justify-end">
          <SafetyActions username={poll.host.username} targetType="poll" targetId={poll.id} />
        </div>
      )}
    </div>
  );
}
