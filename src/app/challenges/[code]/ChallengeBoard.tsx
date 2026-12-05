"use client";

import { Check, CheckCircle2, Copy, LogOut, Trophy, UserPlus } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Avatar } from "@/components/Avatar";
import { SectionTitle } from "@/components/ui";
import type { ChallengeDetail } from "@/lib/challenges";
import { CHALLENGE_METRICS, formatChallengeValue } from "@/lib/challengesShared";
import { seasonLabel } from "@/lib/season";

export function ChallengeBoard({ initialChallenge, signedIn }: { initialChallenge: ChallengeDetail; signedIn: boolean }) {
  const [ch, setCh] = useState(initialChallenge);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  async function toggleMembership() {
    setBusy(true);
    const res = await fetch(`/api/challenges/${encodeURIComponent(ch.code)}/join`, {
      method: ch.joined ? "DELETE" : "POST",
    });
    setBusy(false);
    if (res.ok) {
      const data = (await res.json()) as { challenge: ChallengeDetail };
      setCh(data.challenge);
    }
  }

  async function copyLink() {
    await navigator.clipboard.writeText(window.location.href);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  return (
    <div className="space-y-6">
      <div className="card space-y-4 p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2 text-xs text-ink-soft">
              <span className="chip num">Code: {ch.code}</span>
              <span className="chip">{seasonLabel(ch.seasonKey)}</span>
              <span className="chip">{CHALLENGE_METRICS[ch.metric].label}</span>
              {ch.mountainName && (
                <Link href={`/mountains/${ch.mountainSlug}`} className="chip text-accent hover:border-accent/60">
                  {ch.mountainName}
                </Link>
              )}
              <span>Hosted by {ch.creatorName}</span>
            </div>
            {ch.description && <p className="text-sm text-ink-soft">{ch.description}</p>}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={copyLink} className="btn-ghost text-xs">
              {copied ? <Check size={13} className="text-good" aria-hidden /> : <Copy size={13} aria-hidden />}
              {copied ? "Link copied!" : "Copy invite link"}
            </button>
            {signedIn ? (
              <button
                type="button"
                disabled={busy}
                onClick={toggleMembership}
                className={ch.joined ? "btn-ghost text-xs" : "btn-primary text-xs"}
              >
                {ch.joined ? <LogOut size={13} aria-hidden /> : <UserPlus size={13} aria-hidden />}
                {ch.joined ? "Leave challenge" : "Join challenge"}
              </button>
            ) : (
              <Link href={`/login?next=/challenges/${ch.code}`} className="btn-primary text-xs">
                Sign in to join
              </Link>
            )}
          </div>
        </div>

        <div className="grid grid-cols-3 gap-4 border-t border-line pt-4 text-sm">
          <div>
            <div className="label">Target goal</div>
            <div className="num text-xl font-semibold text-vert">{formatChallengeValue(ch.metric, ch.target)}</div>
          </div>
          <div>
            <div className="label">Crew members</div>
            <div className="num text-xl font-semibold">{ch.memberCount}</div>
          </div>
          <div>
            <div className="label">Completed</div>
            <div className="num flex items-center gap-1.5 text-xl font-semibold text-warn">
              <Trophy size={16} aria-hidden /> {ch.completedCount}
            </div>
          </div>
        </div>
      </div>

      <section className="space-y-3">
        <SectionTitle right={`${ch.standings.length} skiers`}>Live standings</SectionTitle>
        <ol className="card divide-y divide-line overflow-hidden">
          {ch.standings.map((s, idx) => (
            <li key={s.userId} className="px-4 py-3.5">
              <div className="flex flex-wrap items-center gap-3">
                <span className={`num w-6 text-right text-sm font-semibold ${idx < 3 ? "text-accent" : "text-ink-faint"}`}>
                  {idx + 1}
                </span>
                <Link href={`/u/${s.username}`} className="flex min-w-0 flex-1 items-center gap-2.5 hover:text-accent">
                  <Avatar user={{ displayName: s.displayName, color: s.color }} size={30} />
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 font-medium">
                      <span className="truncate">{s.displayName}</span>
                      <span className="h-2.5 w-2.5 shrink-0 rounded-full border border-white/20" style={{ background: s.kit.jacket }} title="3D Fit jacket color" />
                      {s.completed && (
                        <span className="inline-flex items-center gap-1 rounded-md border border-good/40 bg-good/15 px-1.5 py-0.5 text-[10px] font-semibold text-good">
                          <CheckCircle2 size={10} aria-hidden /> Complete
                        </span>
                      )}
                    </div>
                    <div className="num text-xs text-ink-faint">@{s.username} · {s.days} counted {s.days === 1 ? "day" : "days"}</div>
                  </div>
                </Link>
                <div className="num text-right">
                  <div className="text-sm font-semibold">{formatChallengeValue(ch.metric, s.progress)}</div>
                  <div className="text-xs text-ink-soft">{s.pct}% of goal</div>
                </div>
              </div>
              <div className="mt-2.5 ml-9 h-2 overflow-hidden rounded-full bg-hover">
                <div
                  className={`h-full rounded-full transition-all ${s.completed ? "bg-good" : "bg-accent"}`}
                  style={{ width: `${s.pct}%` }}
                />
              </div>
            </li>
          ))}
          {ch.standings.length === 0 && (
            <li className="p-6 text-center text-sm text-ink-soft">No members yet — click Join challenge to kick off the standings.</li>
          )}
        </ol>
      </section>
    </div>
  );
}
