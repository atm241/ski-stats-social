import type { DayType } from "./runRows";

export interface RawLiftWait {
  lift: string;
  startedAt: Date;
  waitS: number;
  dayType: string | null;
  timezone: string;
}

export interface WaitBucket {
  hour: number;
  medianS: number;
  p80S: number;
  samples: number;
}

export interface LiftWaitSummary {
  lift: string;
  medianS: number;
  p80S: number;
  samples: number;
  /** Per-hour buckets (local resort hour 8..16) across all day types */
  byHour: WaitBucket[];
  /** Per-dayType + per-hour breakdown for filtering */
  byDayType: Partial<Record<DayType, WaitBucket[]>>;
}

function percentile(sorted: number[], p: number): number {
  if (!sorted.length) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.floor((sorted.length - 1) * p)));
  return Math.round(sorted[idx]);
}

function localHour(date: Date, timeZone: string): number {
  try {
    const parts = new Intl.DateTimeFormat("en-US", { hour: "numeric", hour12: false, timeZone }).formatToParts(date);
    const h = Number(parts.find((p) => p.type === "hour")?.value ?? 12);
    return h === 24 ? 0 : h;
  } catch {
    return date.getUTCHours();
  }
}

function toBuckets(map: Map<number, number[]>): WaitBucket[] {
  return [...map.entries()]
    .filter(([h]) => h >= 7 && h <= 17)
    .sort((a, b) => a[0] - b[0])
    .map(([hour, vals]) => {
      const sorted = [...vals].sort((a, b) => a - b);
      return { hour, medianS: percentile(sorted, 0.5), p80S: percentile(sorted, 0.8), samples: sorted.length };
    });
}

/** Pure aggregator computing median & p80 wait times per lift, hour-of-day, and dayType. */
export function summarizeLiftWaits(rides: RawLiftWait[]): LiftWaitSummary[] {
  const byLift = new Map<string, { all: number[]; hours: Map<number, number[]>; types: Map<DayType, Map<number, number[]>> }>();

  for (const r of rides) {
    if (r.waitS <= 0 || r.waitS > 1200) continue;
    let entry = byLift.get(r.lift);
    if (!entry) {
      entry = { all: [], hours: new Map(), types: new Map() };
      byLift.set(r.lift, entry);
    }
    const h = localHour(r.startedAt, r.timezone);
    entry.all.push(r.waitS);
    entry.hours.set(h, [...(entry.hours.get(h) ?? []), r.waitS]);
    if (r.dayType === "holiday" || r.dayType === "weekend" || r.dayType === "midweek") {
      let tm = entry.types.get(r.dayType);
      if (!tm) {
        tm = new Map();
        entry.types.set(r.dayType, tm);
      }
      tm.set(h, [...(tm.get(h) ?? []), r.waitS]);
    }
  }

  return [...byLift.entries()]
    .map(([lift, e]) => {
      const sorted = [...e.all].sort((a, b) => a - b);
      const byDayType: Partial<Record<DayType, WaitBucket[]>> = {};
      for (const [dt, m] of e.types) byDayType[dt] = toBuckets(m);
      return {
        lift,
        medianS: percentile(sorted, 0.5),
        p80S: percentile(sorted, 0.8),
        samples: sorted.length,
        byHour: toBuckets(e.hours),
        byDayType,
      };
    })
    .sort((a, b) => a.medianS - b.medianS || b.samples - a.samples);
}

/** Picks the best wait estimate (seconds) for a lift at a given hour + dayType filter, falling back cleanly. */
export function waitForHour(summary: LiftWaitSummary, hour: number | null, dayType: DayType | "all"): { medianS: number; p80S: number; samples: number } | null {
  const buckets = dayType === "all" ? summary.byHour : (summary.byDayType[dayType] ?? []);
  if (hour !== null) {
    const exact = buckets.find((b) => b.hour === hour);
    if (exact) return exact;
    // Check adjacent hour if exact bucket is empty
    const near = buckets.find((b) => Math.abs(b.hour - hour) === 1);
    if (near) return near;
  }
  if (dayType !== "all") {
    if (!buckets.length) return null;
    const avgMed = Math.round(buckets.reduce((s, b) => s + b.medianS * b.samples, 0) / buckets.reduce((s, b) => s + b.samples, 0));
    const maxP80 = Math.max(...buckets.map((b) => b.p80S));
    const samples = buckets.reduce((s, b) => s + b.samples, 0);
    return { medianS: avgMed, p80S: maxP80, samples };
  }
  return { medianS: summary.medianS, p80S: summary.p80S, samples: summary.samples };
}
