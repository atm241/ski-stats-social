"use client";

import { Check, Loader2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { PaidPassKind } from "@/lib/plans";

export function PassButton({
  kind,
  label,
  primary = false,
  stripeLive,
  signedIn,
  userEmail,
  soldOut = false,
  isCurrent = false,
}: {
  kind: PaidPassKind;
  label: string;
  primary?: boolean;
  stripeLive: boolean;
  signedIn: boolean;
  userEmail?: string | null;
  soldOut?: boolean;
  isCurrent?: boolean;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [showReserve, setShowReserve] = useState(false);
  const [email, setEmail] = useState(userEmail ?? "");
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (isCurrent) {
    return (
      <div className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-good/40 bg-good/10 px-4 py-2 text-sm font-medium text-good">
        <Check size={14} aria-hidden /> Active on your account
      </div>
    );
  }
  if (soldOut) {
    return (
      <button type="button" disabled className="btn-ghost w-full justify-center opacity-60">
        All Founder Passes claimed
      </button>
    );
  }

  async function onStartCheckout() {
    if (!signedIn) {
      router.push("/login?next=/pricing");
      return;
    }
    setBusy(true);
    setError(null);
    const res = await fetch("/api/billing/checkout", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind }),
    });
    const data = (await res.json().catch(() => ({}))) as { configured?: boolean; url?: string; message?: string; error?: string };
    setBusy(false);
    if (!res.ok) {
      setError(data.error ?? "Couldn't start checkout.");
      return;
    }
    if (data.configured && data.url) {
      window.location.href = data.url;
      return;
    }
    setShowReserve(true);
  }

  async function onReserve(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const res = await fetch("/api/billing/interest", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind, email: email.trim() }),
    });
    setBusy(false);
    if (!res.ok) {
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      setError(data.error ?? "Couldn't save your reservation.");
      return;
    }
    setDone(true);
    setShowReserve(false);
  }

  if (done) {
    return (
      <div className="rounded-lg border border-good/40 bg-good/10 px-3 py-2 text-center text-xs font-medium text-good">
        Reserved! We&apos;ll email you when {kind === "founder" ? "Founder Pass" : "Winter Pass"} checkout opens.
      </div>
    );
  }

  if (showReserve) {
    return (
      <form onSubmit={(e) => void onReserve(e)} className="space-y-2">
        <p className="text-xs text-ink-soft">Checkout opens shortly — drop your email to lock in early access.</p>
        <input
          type="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="you@example.com"
          className="input py-2! text-sm!"
        />
        <div className="flex gap-2">
          <button type="submit" disabled={busy} className="btn-primary flex-1 justify-center text-sm">
            {busy ? <Loader2 size={14} className="animate-spin" aria-hidden /> : "Save spot"}
          </button>
          <button type="button" onClick={() => setShowReserve(false)} className="btn-ghost text-xs">
            Cancel
          </button>
        </div>
        {error && <p className="text-xs text-bad">{error}</p>}
      </form>
    );
  }

  return (
    <div className="space-y-2">
      {stripeLive ? (
        <button type="button" onClick={() => void onStartCheckout()} disabled={busy} className={`${primary ? "btn-primary" : "btn-ghost"} w-full justify-center`}>
          {busy ? <Loader2 size={14} className="animate-spin" aria-hidden /> : label}
        </button>
      ) : (
        <button type="button" onClick={() => setShowReserve(true)} className={`${primary ? "btn-primary" : "btn-ghost"} w-full justify-center`}>
          Reserve spot · Early access
        </button>
      )}
      {!signedIn && stripeLive && (
        <p className="text-center text-[11px] text-ink-faint">
          <Link href="/login?next=/pricing" className="underline hover:text-ink-soft">
            Sign in
          </Link>{" "}
          to attach this pass to your account.
        </p>
      )}
      {error && <p className="text-xs text-bad">{error}</p>}
    </div>
  );
}
