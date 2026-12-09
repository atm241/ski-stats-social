"use client";

import { Flame } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

const BASE = "num inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors";
const IDLE = "border-line bg-raised text-ink-soft";

/**
 * 1-tap 🔥 kudos on a ski day. Optimistic: flips immediately, reconciles with the server's count,
 * and rolls back if the request fails. Signed-out viewers get a link to sign in; your own day shows
 * a read-only count.
 */
export function KudosButton({
  dayId,
  initialCount,
  initialLiked,
  canLike,
  signedIn,
}: {
  dayId: string;
  initialCount: number;
  initialLiked: boolean;
  canLike: boolean;
  signedIn: boolean;
}) {
  const [state, setState] = useState({ liked: initialLiked, count: initialCount });
  const [pending, setPending] = useState(false);
  const label = `${state.count} ${state.count === 1 ? "kudo" : "kudos"}`;

  if (!canLike) {
    const body = (
      <>
        <Flame size={14} aria-hidden />
        <span>{state.count}</span>
      </>
    );
    return signedIn ? (
      <span className={`${BASE} ${IDLE}`} aria-label={label}>
        {body}
      </span>
    ) : (
      <Link href="/login" className={`${BASE} ${IDLE} hover:border-line-strong hover:text-ink`} aria-label={`${label} · sign in to give kudos`}>
        {body}
      </Link>
    );
  }

  async function toggle() {
    if (pending) return;
    const prev = state;
    const next = { liked: !prev.liked, count: Math.max(0, prev.count + (prev.liked ? -1 : 1)) };
    setState(next);
    setPending(true);
    try {
      const res = await fetch(`/api/days/${dayId}/kudos`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ like: next.liked }),
      });
      if (!res.ok) throw new Error(String(res.status));
      const data = (await res.json()) as { liked: boolean; count: number };
      setState({ liked: data.liked, count: data.count });
    } catch {
      setState(prev);
    } finally {
      setPending(false);
    }
  }

  return (
    <button
      type="button"
      onClick={toggle}
      aria-pressed={state.liked}
      aria-label={state.liked ? `Remove kudos (${label})` : `Give kudos (${label})`}
      className={`${BASE} focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none ${
        state.liked ? "border-speed/60 bg-speed/15 text-speed" : "border-line bg-raised text-ink-soft hover:border-line-strong hover:text-ink"
      }`}
    >
      <Flame size={14} fill={state.liked ? "currentColor" : "none"} aria-hidden />
      <span>{state.count}</span>
    </button>
  );
}
