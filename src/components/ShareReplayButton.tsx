"use client";

import { Check, Link2, Share2, Trash2 } from "lucide-react";
import { useState } from "react";

/**
 * 1-tap revocable Share Link (/s/<code>) button for day owners.
 * Works even for friends-only days without exposing them on feeds or leaderboards.
 */
export function ShareReplayButton({ dayId, initialCode }: { dayId: string; initialCode: string | null }) {
  const [code, setCode] = useState<string | null>(initialCode);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  const shareUrl = (c: string) => (typeof window !== "undefined" ? `${window.location.origin}/s/${c}` : `/s/${c}`);

  async function share() {
    setBusy(true);
    try {
      let active = code;
      if (!active) {
        const res = await fetch(`/api/days/${dayId}/share`, { method: "POST" });
        if (!res.ok) return;
        const json = (await res.json()) as { code: string };
        active = json.code;
        setCode(active);
      }
      const url = shareUrl(active);
      if (typeof navigator !== "undefined" && navigator.share) {
        await navigator.share({ title: "3D Ski Replay on Gapr", url }).catch(() => {});
      } else if (typeof navigator !== "undefined" && navigator.clipboard) {
        await navigator.clipboard.writeText(url);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      }
    } finally {
      setBusy(false);
    }
  }

  async function revoke() {
    setBusy(true);
    try {
      const res = await fetch(`/api/days/${dayId}/share`, { method: "DELETE" });
      if (res.ok) {
        setCode(null);
        setCopied(false);
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex items-center gap-1.5">
      <button type="button" onClick={share} disabled={busy} className="btn-ghost flex-1 whitespace-nowrap" title="Copy or share a zero-install interactive 3D replay link">
        {copied ? <Check size={14} className="text-good" aria-hidden /> : code ? <Link2 size={14} aria-hidden /> : <Share2 size={14} aria-hidden />}
        {copied ? "Link copied" : code ? "Copy share link" : "Share 3D link"}
      </button>
      {code && (
        <button
          type="button"
          onClick={revoke}
          disabled={busy}
          className="btn-ghost px-2.5! text-ink-faint hover:text-bad!"
          title="Revoke share link (anyone with the old link will get a 404)"
          aria-label="Revoke share link"
        >
          <Trash2 size={14} aria-hidden />
        </button>
      )}
    </div>
  );
}
