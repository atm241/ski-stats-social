"use client";

import { Ban, Flag } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";

export function SafetyActions({
  username,
  targetType = "user",
  targetId,
}: {
  username: string;
  targetType?: "user" | "day";
  targetId?: string;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  async function onReport() {
    const reason = window.prompt(`Report ${targetType === "day" ? "this ski day" : `@${username}`}?\nEnter a reason (spam, abuse, fake_stats, inappropriate):`, "inappropriate");
    if (!reason) return;
    setBusy(true);
    setNote(null);
    const res = await fetch("/api/safety/report", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ targetType, targetId: targetId ?? username, reason: reason.trim().toLowerCase(), details: reason.trim() }),
    });
    setBusy(false);
    setNote(res.ok ? "Report received — thanks." : "Couldn't submit report.");
  }

  async function onBlock() {
    if (!window.confirm(`Block @${username}? Their days, comments, and pins will immediately be hidden from you.`)) return;
    setBusy(true);
    setNote(null);
    const res = await fetch("/api/safety/block", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username }),
    });
    setBusy(false);
    if (res.ok) {
      router.push("/");
      router.refresh();
    } else {
      setNote("Couldn't block user.");
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-3 text-xs text-ink-faint">
      <button type="button" disabled={busy} onClick={onReport} className="inline-flex items-center gap-1 hover:text-ink">
        <Flag size={11} aria-hidden /> Report
      </button>
      <button type="button" disabled={busy} onClick={onBlock} className="inline-flex items-center gap-1 hover:text-bad">
        <Ban size={11} aria-hidden /> Block @{username}
      </button>
      {note && <span className="text-ink-soft">{note}</span>}
    </div>
  );
}
