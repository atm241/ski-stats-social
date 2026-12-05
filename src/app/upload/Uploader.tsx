"use client";

import { Loader2, UploadCloud } from "lucide-react";
import Link from "next/link";
import { useRef, useState } from "react";
import type { UploadFileResult } from "../api/uploads/route";
import { feet, prettyDate } from "@/lib/format";
import { extractGpxFromBuffer, type ExtractedGpx } from "@/lib/import/migrator";

const BATCH = 10;

export function Uploader() {
  const input = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [statusText, setStatusText] = useState<string | null>(null);
  const [results, setResults] = useState<UploadFileResult[]>([]);
  const [error, setError] = useState<string | null>(null);

  async function upload(files: FileList | File[]) {
    const list = Array.from(files);
    if (!list.length) return;
    setError(null);
    setStatusText("Reading files…");
    try {
      const extracted: ExtractedGpx[] = [];
      const failedNotes: UploadFileResult[] = [];
      for (const f of list) {
        try {
          const buf = new Uint8Array(await f.arrayBuffer());
          const gpxs = extractGpxFromBuffer(f.name, buf);
          if (!gpxs.length) failedNotes.push({ fileName: f.name, saved: [], notes: [], error: "No ski GPS tracks found in this file." });
          else extracted.push(...gpxs);
        } catch {
          failedNotes.push({ fileName: f.name, saved: [], notes: [], error: "Couldn't unpack this file." });
        }
      }
      if (failedNotes.length) setResults((prev) => [...failedNotes, ...prev]);
      if (!extracted.length) return;

      for (let i = 0; i < extracted.length; i += BATCH) {
        const chunk = extracted.slice(i, i + BATCH);
        setStatusText(extracted.length > BATCH ? `Analysing ${i + 1}–${Math.min(i + BATCH, extracted.length)} of ${extracted.length} tracks…` : "Analysing your tracks…");
        const body = new FormData();
        for (const item of chunk) body.append("files", new File([item.gpx], item.name, { type: "application/gpx+xml" }));
        const res = await fetch("/api/uploads", { method: "POST", body });
        const json = await res.json();
        if (!res.ok) {
          setError(json.error ?? "Upload failed.");
          break;
        }
        setResults((prev) => [...json.results, ...prev]);
      }
    } catch {
      setError("Upload failed. Check your connection and try again.");
    } finally {
      setStatusText(null);
      if (input.current) input.current.value = "";
    }
  }

  const busy = statusText !== null;

  return (
    <div className="space-y-4">
      <button
        type="button"
        onClick={() => input.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          upload(e.dataTransfer.files);
        }}
        className={`flex w-full flex-col items-center justify-center gap-3 rounded-2xl border border-dashed px-6 py-16 text-center transition-colors ${
          dragging ? "border-accent bg-accent-dim" : "border-line-strong bg-surface hover:border-accent/60 hover:bg-raised"
        }`}
      >
        {busy ? <Loader2 size={28} className="animate-spin text-accent" aria-hidden /> : <UploadCloud size={28} className="text-accent" aria-hidden />}
        <span className="text-lg font-medium">{statusText ?? "Drop ski tracks or exports here"}</span>
        <span className="max-w-md text-sm text-ink-soft">
          Supports <span className="text-ink">.gpx</span>, <span className="text-ink">.fit</span> (Garmin / Coros), <span className="text-ink">.slopes</span> (Slopes),{" "}
          <span className="text-ink">.skiz / .kmz</span> (Ski Tracks), and <span className="text-ink">Strava bulk .zip</span> archives — unpacked in your browser.
        </span>
      </button>
      {/* Omit `accept` so iOS Safari doesn't grey out custom UTIs like .slopes, .fit, .skiz, and .gpx in Files / iCloud Drive. */}
      <input ref={input} type="file" multiple hidden onChange={(e) => e.target.files && upload(e.target.files)} />

      {error && <p className="rounded-lg border border-bad/30 bg-bad/10 px-4 py-3 text-sm text-bad">{error}</p>}

      {results.length > 0 && (
        <ul className="card divide-y divide-line overflow-hidden">
          {results.map((r, i) => (
            <li key={`${r.fileName}-${i}`} className="p-4">
              <div className="mb-1 truncate text-xs text-ink-faint">{r.fileName}</div>
              {r.error && <p className="text-sm text-bad">{r.error}</p>}
              {r.saved.map((d) => (
                <Link key={d.id} href={`/days/${d.id}`} className="-mx-2 flex items-center justify-between gap-3 rounded-lg px-2 py-1.5 hover:bg-raised">
                  <span>
                    <span className="font-medium">{prettyDate(d.localDate)}</span>
                    <span className="text-ink-soft"> · {d.resortName ?? "Backcountry"}</span>
                    {d.flagged && <span className="ml-2 text-xs text-warn">needs review</span>}
                  </span>
                  <span className="num font-semibold text-vert">+{feet(d.verticalM)} ft</span>
                </Link>
              ))}
              {r.notes.map((n) => (
                <p key={n} className="text-sm text-ink-soft">
                  {n}
                </p>
              ))}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
