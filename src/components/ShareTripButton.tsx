"use client";

import { Check, Link2, Share2, Trash2 } from "lucide-react";
import { useState } from "react";

/** 1-tap revocable Share Link (/s/<code>) button for Trip Chapters. */
export function ShareTripButton({ tripId, initialCode }: { tripId: string; initialCode: string | null }) {
  const [code, setCode] = useState<string | null>(initialCode);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  const shareUrl = (c: string) => (typeof window !== "undefined" ? `${window.location.origin}/s/${c}` : `/s/${c}`);

  async function share() {
    setBusy(true);
    try {
      let active = code;
      if (!active) {
        const res = await fetch(`/api/trips/${tripId}/share`, { method: "POST" });
        if (!res.ok) return;
        const json = (await res.json()) as { code: string };
        active = json.code;
        setCode(active);
      }
      const url = shareUrl(active);
      if (typeof navigator !== "undefined" && navigator.share) {
        await navigator.share({ title: "Ski Trip on Gapr", url }).catch(() => {});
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
      const res = await fetch(`/api/trips/${tripId}/share`, { method: "DELETE" });
      if (res.ok) {
        setCode(null);
        setCopied(false);
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="inline-flex items-center gap-1.5">
      <button type="button" onClick={share} disabled={busy} className="btn-ghost" title="Copy or share a zero-install link to this trip chapter">
        {copied ? <Check size={14} className="text-good" aria-hidden /> : code ? <Link2 size={14} aria-hidden /> : <Share2 size={14} aria-hidden />}
        {copied ? "Link copied" : code ? "Copy trip link" : "Share trip"}
      </button>
      {code && (
        <button type="button" onClick={revoke} disabled={busy} className="btn-ghost px-2.5! text-ink-faint hover:text-bad!" title="Revoke trip share link" aria-label="Revoke trip share link">
          <Trash2 size={14} aria-hidden />
        </button>
      )}
    </div>
  );
}
