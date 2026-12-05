"use client";

import { Armchair, Clock } from "lucide-react";
import { useState } from "react";
import { type LiftWaitSummary, waitForHour } from "@/lib/liftWaits";
import type { DayType } from "@/lib/runRows";
import { SectionTitle } from "./ui";

const HOURS = [9, 10, 11, 12, 13, 14, 15];
const DAY_TYPES: { key: DayType | "all"; label: string }[] = [
  { key: "all", label: "All days" },
  { key: "midweek", label: "Midweek" },
  { key: "weekend", label: "Weekend" },
  { key: "holiday", label: "Holiday" },
];

const fmtHour = (h: number) => (h === 12 ? "12p" : h > 12 ? `${h - 12}p` : `${h}a`);
const fmtWait = (s: number) => (s < 60 ? "<1m" : `${Math.round(s / 60)}m`);
const badgeColor = (s: number) => (s < 240 ? "text-good" : s < 540 ? "text-warn" : "text-bad");

export function LiftWaitPanel({ lifts }: { lifts: LiftWaitSummary[] }) {
  const [hour, setHour] = useState<number | null>(null);
  const [dayType, setDayType] = useState<DayType | "all">("all");

  if (!lifts.length) return null;

  const rows = lifts
    .map((l) => {
      const w = waitForHour(l, hour, dayType);
      return w ? { lift: l.lift, ...w } : null;
    })
    .filter((x): x is NonNullable<typeof x> => x !== null)
    .sort((a, b) => a.medianS - b.medianS || b.samples - a.samples);

  return (
    <section className="card p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SectionTitle right="historical skier GPS queues (quietest first)">
          <span className="inline-flex items-center gap-1.5">
            <Clock size={13} aria-hidden /> Lift-line forecast
          </span>
        </SectionTitle>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <div className="inline-flex rounded-lg border border-line bg-raised p-0.5">
            {DAY_TYPES.map((dt) => (
              <button
                key={dt.key}
                type="button"
                onClick={() => setDayType(dt.key)}
                className={`rounded-md px-2 py-1 transition-colors ${dayType === dt.key ? "bg-hover text-ink" : "text-ink-soft hover:text-ink"}`}
              >
                {dt.label}
              </button>
            ))}
          </div>
          <div className="inline-flex rounded-lg border border-line bg-raised p-0.5">
            <button
              type="button"
              onClick={() => setHour(null)}
              className={`rounded-md px-2 py-1 transition-colors ${hour === null ? "bg-hover text-ink" : "text-ink-soft hover:text-ink"}`}
            >
              All day
            </button>
            {HOURS.map((h) => (
              <button
                key={h}
                type="button"
                onClick={() => setHour(h)}
                className={`num rounded-md px-2 py-1 transition-colors ${hour === h ? "bg-hover text-ink" : "text-ink-soft hover:text-ink"}`}
              >
                {fmtHour(h)}
              </button>
            ))}
          </div>
        </div>
      </div>

      {rows.length === 0 ? (
        <p className="text-sm text-ink-soft">No wait-time samples for this filter yet.</p>
      ) : (
        <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {rows.slice(0, 12).map((r) => (
            <li key={r.lift} className="card-raised flex items-center gap-3 px-3.5 py-2.5 text-sm">
              <Armchair size={14} className="shrink-0 text-lift" aria-hidden />
              <div className="min-w-0 flex-1">
                <div className="truncate font-medium">{r.lift}</div>
                <div className="num text-[11px] text-ink-faint">
                  peak {fmtWait(r.p80S)} · {r.samples} {r.samples === 1 ? "ride" : "rides"}
                </div>
              </div>
              <span className={`num text-base font-semibold ${badgeColor(r.medianS)}`}>{fmtWait(r.medianS)}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
