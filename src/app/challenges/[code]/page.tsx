import { ArrowLeft, Trophy } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { SafetyActions } from "@/components/SafetyActions";
import { currentUser } from "@/lib/auth";
import { getChallenge } from "@/lib/challenges";
import { ChallengeBoard } from "./ChallengeBoard";

export async function generateMetadata({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const ch = await getChallenge(code, await currentUser());
  return { title: ch ? `${ch.title} · Crew Challenge` : "Challenge not found" };
}

export default async function ChallengeDetailPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const me = await currentUser();
  const ch = await getChallenge(code, me);
  if (!ch) notFound();

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <header className="space-y-1">
        <Link href="/challenges" className="inline-flex items-center gap-1 text-xs text-ink-soft hover:text-ink">
          <ArrowLeft size={12} aria-hidden /> All crew challenges
        </Link>
        <h1 className="flex items-center gap-2 text-3xl font-semibold tracking-tight">
          <Trophy size={26} className="text-warn" aria-hidden /> {ch.title}
        </h1>
      </header>

      <ChallengeBoard initialChallenge={ch} signedIn={!!me} />
      {me && me.username !== ch.creatorUsername && (
        <div className="flex justify-end">
          <SafetyActions username={ch.creatorUsername} targetType="challenge" targetId={ch.id} />
        </div>
      )}
    </div>
  );
}
