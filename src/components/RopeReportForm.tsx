"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Difficulty } from "./ui";

const MAX_MATCHES = 6;
/** "alfs" finds "Alf's High Rustler". */
const plain = (s: string) => s.toLowerCase().normalize("NFD").replace(/[^a-z0-9 ]/g, "");

async function send(slug: string, method: "POST" | "DELETE", body: object) {
  const res = await fetch(`/api/mountains/${slug}/rope-drops`, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
  if (res?.ok) return null;
  return ((await res?.json().catch(() => null)) as { error?: string } | null)?.error ?? "That didn't go through. Check your signal and try again.";
}

/** Find the run by name, tap it, done: made for a phone in a glove. */
export function RopeReportForm({ slug, runs }: { slug: string; runs: { name: string; difficulty: string | null }[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  if (!open)
    return (
      <button type="button" className="btn-ghost" onClick={() => setOpen(true)}>
        Report a rope drop
      </button>
    );

  const q = plain(query).trim();
  const matches = q
    ? runs
        .filter((r) => plain(r.name).includes(q))
        .sort((a, b) => Number(plain(b.name).startsWith(q)) - Number(plain(a.name).startsWith(q)) || a.name.localeCompare(b.name))
        .slice(0, MAX_MATCHES)
    : [];
  const report = (run: string) =>
    start(async () => {
      const failed = await send(slug, "POST", { run });
      setError(failed);
      if (failed) return;
      setOpen(false);
      setQuery("");
      router.refresh();
    });
  return (
    <div className="w-full space-y-2">
      <div className="flex items-center gap-2">
        <input value={query} onChange={(e) => setQuery(e.target.value)} autoFocus placeholder="Which run opened?" aria-label="Which run opened?" className="input min-w-0 flex-1" />
        <button type="button" className="btn-ghost" onClick={() => setOpen(false)}>
          Cancel
        </button>
      </div>
      {matches.length > 0 && (
        <ul className="divide-y divide-line overflow-hidden rounded-lg border border-line">
          {matches.map((r) => (
            <li key={r.name}>
              <button type="button" disabled={busy} onClick={() => report(r.name)} className="flex min-h-11 w-full items-center gap-2.5 px-3 py-2 text-left text-sm hover:bg-raised disabled:opacity-60">
                <Difficulty level={r.difficulty} size={10} />
                <span className="min-w-0 flex-1 truncate">{r.name}</span>
                <span className="font-medium text-accent">Report</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {q && !matches.length && <p className="text-sm text-ink-soft">No run by that name on our map.</p>}
      <p role={error ? "alert" : undefined} className={`text-xs ${error ? "text-bad" : "text-ink-soft"}`}>
        {error ?? "Your friends and people who starred this mountain will see your name with it."}
      </p>
    </div>
  );
}

export function UndoRopeReport({ slug, id }: { slug: string; id: string }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  return (
    <button
      type="button"
      disabled={busy}
      className="tap text-sm text-ink-soft underline hover:text-ink disabled:opacity-60"
      onClick={() =>
        start(async () => {
          setError(await send(slug, "DELETE", { id }));
          router.refresh();
        })
      }
    >
      {error ? "Try again" : "Undo"}
    </button>
  );
}
