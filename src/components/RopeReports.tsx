"use client";

import Link from "next/link";
import { type ReactNode, useState, useTransition } from "react";
import type { RopeReportView } from "@/lib/ropeReports";
import { Difficulty } from "./ui";

const MAX_MATCHES = 6;
/** "alfs" finds "Alf's High Rustler". */
const plain = (s: string) => s.toLowerCase().normalize("NFD").replace(/[^a-z0-9 ]/g, "");

type Runs = { name: string; difficulty: string | null }[];

/** The server answers with the new list, so a change shows without loading the whole page again on a chairlift's signal. */
async function send(slug: string, method: "POST" | "DELETE", body: object): Promise<{ reports?: RopeReportView[]; error?: string }> {
  const failed = { error: "That didn't go through. Check your signal and try again." };
  try {
    const res = await fetch(`/api/mountains/${slug}/rope-drops`, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    return (await res.json()) as { reports?: RopeReportView[]; error?: string };
  } catch {
    return failed;
  }
}

/** Rope drops people reported, then `children` (what the resort says opened), then a way to report one when `runs` is given. */
export function RopeReports({ slug, initial, runs, empty, children }: { slug: string; initial: RopeReportView[]; runs: Runs | null; empty: string | null; children: ReactNode }) {
  const [reports, setReports] = useState(initial);
  return (
    <div className="card divide-y divide-line overflow-hidden">
      {reports.map((r) => (
        <Report key={`${r.run}-${r.when}`} slug={slug} report={r} onChange={setReports} />
      ))}
      {children}
      {empty && !reports.length && <p className="px-4 py-3.5 text-sm text-ink-soft">{empty}</p>}
      {runs && (
        <div className="px-4 py-3">
          <ReportForm slug={slug} runs={runs} onChange={setReports} />
        </div>
      )}
    </div>
  );
}

function Report({ slug, report: r, onChange }: { slug: string; report: RopeReportView; onChange: (reports: RopeReportView[]) => void }) {
  const [failed, setFailed] = useState(false);
  const [busy, start] = useTransition();
  const undo = () =>
    start(async () => {
      const { reports } = await send(slug, "DELETE", { id: r.mineId });
      if (reports) onChange(reports);
      else setFailed(true);
    });
  return (
    <div className="flex items-start gap-4 px-4 py-3.5">
      <div className="min-w-0 flex-1 space-y-1">
        <p className="flex flex-wrap items-center gap-x-2 text-[15px]">
          <Difficulty level={r.difficulty} size={10} />
          <span className="font-semibold">{r.run}</span>
          <span className="num text-sm whitespace-nowrap text-ink-soft">{r.when}</span>
        </p>
        <p className="text-sm text-ink-soft">
          Reported by{" "}
          <Link href={`/u/${r.by[0].username}`} className="hover:text-ink hover:underline">
            {r.by[0].displayName}
          </Link>
          {r.by.length > 1 && ` and ${r.by.length - 1} ${r.by.length === 2 ? "other" : "others"}`}
        </p>
      </div>
      {r.mineId && (
        <button type="button" disabled={busy} onClick={undo} className="tap text-sm text-ink-soft underline hover:text-ink disabled:opacity-60">
          {failed ? "Try again" : "Undo"}
        </button>
      )}
    </div>
  );
}

/** Find the run by name, tap it, done: made for a phone in a glove. */
function ReportForm({ slug, runs, onChange }: { slug: string; runs: Runs; onChange: (reports: RopeReportView[]) => void }) {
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
      const { reports, error: problem } = await send(slug, "POST", { run });
      setError(problem ?? null);
      if (!reports) return;
      onChange(reports);
      setOpen(false);
      setQuery("");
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
