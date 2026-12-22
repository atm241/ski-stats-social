import { analyzeDay } from "./analyze";
import type { Segment, TrackPoint } from "./types";

/**
 * Running totals for a day that's still being recorded, measured by the same `analyzeDay` that saves it,
 * so the phone never shows a number the finished day won't back up.
 * Dependency-free: the phone app imports it as `@shared/analysis/live`.
 *
 * Analysing a whole day again every few seconds would drain the battery, so finished laps are added up
 * once and dropped. Only points since a recent climb began are analysed again.
 */

/** Track time between analyses. */
const REFRESH_MS = 5000;
/** A climb this many segments back is old enough that new points can't change what came before it. */
const SETTLED_BEHIND = 2;
/** The last segment only describes what you're doing now if it reaches this close to the newest point. */
const CURRENT_MS = 60_000;

export type LiveState = "idle" | "lift" | "climb" | "run";

export interface LiveTotals {
  verticalM: number;
  distanceM: number;
  maxSpeedMps: number;
  runs: number;
  state: LiveState;
}

const STATE: Record<Segment["kind"], LiveState> = { run: "run", lift: "lift", skin: "climb", drive: "idle" };

function addRuns(to: LiveTotals, segments: Segment[]): LiveTotals {
  const out = { ...to };
  for (const s of segments) {
    if (s.kind !== "run") continue;
    out.verticalM += s.verticalM;
    out.distanceM += s.distanceM;
    out.maxSpeedMps = Math.max(out.maxSpeedMps, s.maxSpeedMps);
    out.runs++;
  }
  return out;
}

export function createLiveDay() {
  let settled: LiveTotals = { verticalM: 0, distanceM: 0, maxSpeedMps: 0, runs: 0, state: "idle" };
  let totals = settled;
  let open: TrackPoint[] = [];
  let analyzedT = -Infinity;

  return {
    push(p: TrackPoint) {
      // Like the GPX parser, keep one point per timestamp in order
      if (open.length === 0 || p.t > open[open.length - 1].t) open.push(p);
    },
    totals(): LiveTotals {
      const newest = open.at(-1)?.t;
      if (newest === undefined || open.length < 2 || newest - analyzedT < REFRESH_MS) return totals;
      analyzedT = newest;

      const { segments } = analyzeDay(open);
      const last = segments.at(-1);
      totals = { ...addRuns(settled, segments), state: last && newest - last.endT <= CURRENT_MS ? STATE[last.kind] : "idle" };

      const cut = segments.findLastIndex((s, i) => i > 0 && i < segments.length - SETTLED_BEHIND && s.kind !== "run" && s.endEle > s.startEle && segments[i - 1].kind === "run");
      if (cut > 0) {
        settled = addRuns(settled, segments.slice(0, cut));
        const from = segments[cut].startT;
        open = open.filter((p) => p.t >= from);
      }
      return totals;
    },
    /** Points still being re-analysed. */
    openPoints: () => open.length,
  };
}
