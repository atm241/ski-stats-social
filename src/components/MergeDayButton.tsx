"use client";

import { Merge } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";

export function MergeDayButton({
  primaryId,
  otherId,
  otherLabel,
}: {
  primaryId: string;
  otherId: string;
  otherLabel: string;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onMerge() {
    if (!window.confirm(`Merge this session with your other session from the same day (${otherLabel}) into one combined ski day?`)) return;
    setBusy(true);
    setError(null);
    const res = await fetch("/api/days/merge", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ primaryId, secondaryId: otherId }),
    });
    setBusy(false);
    if (!res.ok) {
      const d = (await res.json().catch(() => ({}))) as { error?: string };
      setError(d.error ?? "Merge failed.");
      return;
    }
    router.refresh();
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <button type="button" disabled={busy} onClick={onMerge} className="btn-ghost py-1 text-xs">
        <Merge size={12} aria-hidden /> {busy ? "Merging…" : `Merge with ${otherLabel}`}
      </button>
      {error && <span className="text-xs text-bad">{error}</span>}
    </div>
  );
}
