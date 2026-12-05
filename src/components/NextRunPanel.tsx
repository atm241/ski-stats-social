"use client";

import { Compass, Flame, Snowflake, Sun, Zap } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { Difficulty, SectionTitle } from "./ui";
import { feet } from "@/lib/format";
import { rankNextRuns, type NextRunCandidate } from "@/lib/nextRun";

export function NextRunPanel({ slug, candidates, hasSkied }: { slug: string; candidates: NextRunCandidate[]; hasSkied: boolean }) {
  const [hour, setHour] = useState(11);
  const [snowStyle, setSnowStyle] = useState<"cold" | "sunny">("cold");
  const [noFlats, setNoFlats] = useState(false);
  const [unskiedOnly, setUnskiedOnly] = useState(false);

  const picks = useMemo(
    () => rankNextRuns(candidates, { hour, snowStyle, noFlats, unskiedOnly }, 6),
    [candidates, hour, snowStyle, noFlats, unskiedOnly],
  );

  if (candidates.length === 0) return null;

  return (
    <section className="card space-y-4 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SectionTitle>
          <span className="inline-flex items-center gap-1.5">
            <Zap size={13} className="text-accent" aria-hidden /> Beat-the-Crowd Next Run
          </span>
        </SectionTitle>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <select
            value={hour}
            onChange={(e) => setHour(Number(e.target.value))}
            aria-label="Target ski hour"
            className="rounded-lg border border-line bg-raised px-2.5 py-1 text-xs text-ink"
          >
            {[9, 10, 11, 12, 13, 14, 15].map((h) => (
              <option key={h} value={h}>
                {h === 12 ? "12 PM" : h > 12 ? `${h - 12} PM` : `${h} AM`}
              </option>
            ))}
          </select>
          <div className="inline-flex rounded-lg border border-line bg-raised p-0.5">
            <button
              type="button"
              onClick={() => setSnowStyle("cold")}
              className={`inline-flex items-center gap-1 rounded-md px-2 py-1 ${snowStyle === "cold" ? "bg-hover text-ink" : "text-ink-soft hover:text-ink"}`}
            >
              <Snowflake size={11} aria-hidden /> Cold snow
            </button>
            <button
              type="button"
              onClick={() => setSnowStyle("sunny")}
              className={`inline-flex items-center gap-1 rounded-md px-2 py-1 ${snowStyle === "sunny" ? "bg-hover text-ink" : "text-ink-soft hover:text-ink"}`}
            >
              <Sun size={11} aria-hidden /> Chase sun
            </button>
          </div>
          <button
            type="button"
            onClick={() => setNoFlats((v) => !v)}
            aria-pressed={noFlats}
            className={`rounded-lg border px-2.5 py-1 transition-colors ${noFlats ? "border-accent/60 bg-accent/15 text-accent" : "border-line bg-raised text-ink-soft hover:text-ink"}`}
          >
            No-Flats (Boarder)
          </button>
          {hasSkied && (
            <button
              type="button"
              onClick={() => setUnskiedOnly((v) => !v)}
              aria-pressed={unskiedOnly}
              className={`rounded-lg border px-2.5 py-1 transition-colors ${unskiedOnly ? "border-good/60 bg-good/15 text-good" : "border-line bg-raised text-ink-soft hover:text-ink"}`}
            >
              Unskied only
            </button>
          )}
        </div>
      </div>

      {picks.length === 0 ? (
        <p className="text-sm text-ink-soft">No runs match those exact filters right now — try turning off a filter.</p>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {picks.map((r) => (
            <Link
              key={r.name}
              href={`/mountains/${slug}/runs/${encodeURIComponent(r.name)}`}
              className="card-raised flex flex-col justify-between gap-2.5 p-3.5 transition-colors hover:border-line-strong"
            >
              <div>
                <div className="flex items-center gap-2">
                  <Difficulty level={r.difficulty} size={10} />
                  <span className="min-w-0 flex-1 truncate font-medium">{r.name}</span>
                  <span className="num inline-flex items-center gap-0.5 text-xs font-semibold text-accent">
                    <Flame size={11} aria-hidden /> {r.score}
                  </span>
                </div>
                <div className="num mt-1 flex flex-wrap items-center gap-x-2.5 text-xs text-ink-soft">
                  <span>{feet(r.verticalDropM)} ft</span>
                  <span>{r.maxPitchDeg}° max</span>
                  <span className="inline-flex items-center gap-0.5">
                    <Compass size={11} aria-hidden /> {r.aspect}
                  </span>
                </div>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {r.reasons.map((reason) => (
                  <span key={reason} className="rounded-md border border-line bg-bg/60 px-2 py-0.5 text-[11px] text-ink-soft">
                    {reason}
                  </span>
                ))}
              </div>
            </Link>
          ))}
        </div>
      )}
    </section>
  );
}
