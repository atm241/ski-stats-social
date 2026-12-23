"use client";

import { useEffect } from "react";

/** Marks what's on the page as read once it has really been opened (a prefetch doesn't run this). */
export function MarkSeen({ at }: { at: number }) {
  useEffect(() => {
    void fetch("/api/activity", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ seenAt: at }) }).catch(() => {});
  }, [at]);
  return null;
}
