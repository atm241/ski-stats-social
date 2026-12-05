"use client";

import { Box, Check, Copy, ThumbsDown, ThumbsUp, Trophy } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { MountainViewer } from "@/components/MountainViewer";
import { SectionTitle } from "@/components/ui";
import type { TripPollView } from "@/lib/tripPolls";

export function TripPollVoter({ initialPoll, signedIn }: { initialPoll: TripPollView; signedIn: boolean }) {
  const [poll, setPoll] = useState(initialPoll);
  const [previewSlug, setPreviewSlug] = useState<string | null>(initialPoll.leaderSlug);
  const [busy, setBusy] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  async function vote(optionId: string, score: number) {
    setBusy(optionId);
    const res = await fetch(`/api/trip-polls/${encodeURIComponent(poll.code)}/vote`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ optionId, score }),
    });
    setBusy(null);
    if (res.ok) {
      const data = (await res.json()) as { poll: TripPollView };
      setPoll(data.poll);
    }
  }

  async function copyLink() {
    await navigator.clipboard.writeText(window.location.href);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 text-xs text-ink-soft">
          <span className="chip num">Poll code: {poll.code}</span>
          {poll.targetDates && <span className="chip">{poll.targetDates}</span>}
          {poll.passFilter !== "any" && <span className="chip uppercase">{poll.passFilter} pass</span>}
          <span>Hosted by {poll.host.displayName}</span>
        </div>
        <button type="button" onClick={copyLink} className="btn-primary text-xs">
          {copied ? <Check size={13} aria-hidden /> : <Copy size={13} aria-hidden />}
          {copied ? "Invite link copied!" : "Copy crew voting link"}
        </button>
      </div>

      {poll.notes && <p className="card p-4 text-sm text-ink-soft">{poll.notes}</p>}

      {previewSlug && (
        <section className="space-y-2">
          <SectionTitle
            right={
              <Link href={`/mountains/${previewSlug}`} className="text-accent hover:underline">
                Full 3D mountain &amp; lift waits →
              </Link>
            }
          >
            3D Diorama Preview · {poll.options.find((o) => o.mountainSlug === previewSlug)?.mountainName}
          </SectionTitle>
          <MountainViewer key={previewSlug} slug={previewSlug} />
        </section>
      )}

      <section className="space-y-3">
        <SectionTitle right={`${poll.options.length} candidates`}>Vote on destinations</SectionTitle>
        <div className="grid gap-3 md:grid-cols-2">
          {poll.options.map((opt, idx) => {
            const isLeader = idx === 0 && opt.score > 0;
            return (
              <div
                key={opt.id}
                className={`card space-y-3 p-4 transition-colors ${previewSlug === opt.mountainSlug ? "border-accent/60" : ""}`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      {isLeader && <Trophy size={14} className="text-warn" aria-hidden />}
                      <span className="font-semibold">{opt.mountainName}</span>
                    </div>
                    <div className="num mt-0.5 text-xs text-ink-soft">
                      Score: <strong className={opt.score >= 0 ? "text-good" : "text-bad"}>{opt.score > 0 ? `+${opt.score}` : opt.score}</strong> · {opt.upvotes} for · {opt.vetoes} pass
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setPreviewSlug(opt.mountainSlug)}
                    className="btn-ghost px-2.5 py-1 text-xs"
                  >
                    <Box size={12} aria-hidden /> Preview 3D
                  </button>
                </div>

                {opt.voters.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 text-[11px]">
                    {opt.voters.map((v) => (
                      <span
                        key={v.username}
                        className={`rounded-md border px-2 py-0.5 ${
                          v.score > 0 ? "border-good/30 bg-good/10 text-good" : "border-bad/30 bg-bad/10 text-bad"
                        }`}
                      >
                        {v.displayName} {v.score > 0 ? "👍" : "👎"}
                      </span>
                    ))}
                  </div>
                )}

                <div className="flex items-center justify-between gap-2 border-t border-line pt-3">
                  {signedIn ? (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={busy === opt.id}
                        onClick={() => vote(opt.id, opt.myVote === 1 ? 0 : 1)}
                        className={`inline-flex items-center gap-1 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                          opt.myVote === 1 ? "border-good/60 bg-good/15 text-good" : "border-line bg-raised text-ink-soft hover:text-ink"
                        }`}
                      >
                        <ThumbsUp size={12} aria-hidden /> In (+1)
                      </button>
                      <button
                        type="button"
                        disabled={busy === opt.id}
                        onClick={() => vote(opt.id, opt.myVote === -1 ? 0 : -1)}
                        className={`inline-flex items-center gap-1 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                          opt.myVote === -1 ? "border-bad/60 bg-bad/15 text-bad" : "border-line bg-raised text-ink-soft hover:text-ink"
                        }`}
                      >
                        <ThumbsDown size={12} aria-hidden /> Pass (-1)
                      </button>
                    </div>
                  ) : (
                    <Link href={`/login?next=/trips/plan/${poll.code}`} className="text-xs text-accent hover:underline">
                      Sign in to vote →
                    </Link>
                  )}
                  <Link href={`/mountains/${opt.mountainSlug}/planner`} className="text-xs text-ink-soft hover:text-ink">
                    Tour Planner →
                  </Link>
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
