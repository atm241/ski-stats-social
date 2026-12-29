/** The rules behind rope drop calls, and how they're scored. Pure, no network: src/lib/ropeCalls.ts feeds them. */

/** Raise when the rules in `rawChance` change, so old calls don't correct new rules. */
export const MODEL = 1;
/** A call is about this many runs of one area, closed all the day before, opening by this hour. */
export const ZONE_RUNS = 3;
export const BY_HOUR = 11;

export interface CallFacts {
  /** Days the third most recently closed run has been shut: how long since the area was properly open. */
  closedDays: number;
  /** Closed runs the resort's report says it expects to open. */
  expected: number;
  /** Snow on the closed runs by that morning, over a week at most, inches. */
  snowIn: number;
  /** The part that falls from 6pm the evening before, inches. */
  stormIn: number;
  /** Strongest gust from 6am to 11am, mph. */
  gustMph: number;
  /** 1 for tomorrow, 2 for the day after. */
  lead: number;
}

const logit = (p: number) => Math.log(p / (1 - p));
const odds = (x: number) => 1 / (1 + Math.exp(-x));
const clamp = (p: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, p));

/**
 * The first guess, before any results. The starting odds and steps are judgement, not fitted to data:
 * terrain shut for a storm comes back within days, terrain shut for weeks is waiting for snow, and
 * snow or wind overnight keeps patrol busy past 11. `correction` then learns from what happened.
 */
export function rawChance(f: CallFacts): number {
  let x = logit(f.closedDays < 4 ? 0.35 : f.closedDays < 14 ? 0.17 : 0.07);
  if (f.expected >= ZONE_RUNS) x += f.lead === 1 ? 2.5 : 0.8;
  if (f.snowIn >= 12) x += 0.7;
  else if (f.snowIn >= 6) x += 0.4;
  if (f.stormIn >= 10) x -= 1.5;
  else if (f.stormIn >= 4) x -= 0.8;
  if (f.gustMph >= 55) x -= 1.3;
  else if (f.gustMph >= 40) x -= 0.6;
  if (f.lead > 1) x -= 0.2;
  return clamp(odds(x), 0.02, 0.9);
}

/** How many calls' worth of trust the first guess gets. */
const PRIOR_CALLS = 40;

/** How far to move every guess, in log-odds, so that on average things open as often as we say. Zero without results. */
export function correction(settled: { rawChance: number; opened: boolean }[]): number {
  if (!settled.length) return 0;
  const said = settled.reduce((s, c) => s + c.rawChance, 0) / settled.length;
  const hits = settled.filter((c) => c.opened).length;
  return logit((hits + PRIOR_CALLS * said) / (settled.length + PRIOR_CALLS)) - logit(said);
}

export const corrected = (raw: number, by: number) => clamp(odds(logit(raw) + by), 0.01, 0.95);

/** To the nearest 5%: anything finer would pretend to know more than we do. */
export function percent(chance: number): string {
  const p = Math.round(chance * 20) * 5;
  return p < 5 ? "<5%" : `${p}%`;
}

// ── Scoring ──

export interface ScoreRow {
  from: number;
  to: number;
  calls: number;
  opened: number;
}
export interface Scorecard {
  calls: number;
  opened: number;
  rows: ScoreRow[];
  /** Against always guessing how often things opened overall. Null until there's enough to say. */
  verdict: "better" | "same" | "worse" | null;
}

const EDGES = [0, 0.1, 0.25, 0.5, 0.75, 1.01];
const ENOUGH_CALLS = 50;
const ENOUGH_OPENED = 10;
/** Smaller differences than this are luck. */
const MARGIN = 0.05;

export function scorecard(settled: { chance: number; opened: boolean }[]): Scorecard {
  const opened = settled.filter((c) => c.opened).length;
  const rows = EDGES.slice(1).map((to, i) => {
    const list = settled.filter((c) => c.chance >= EDGES[i] && c.chance < to);
    return { from: EDGES[i], to: Math.min(1, to), calls: list.length, opened: list.filter((c) => c.opened).length };
  });
  let verdict: Scorecard["verdict"] = null;
  if (settled.length >= ENOUGH_CALLS && opened >= ENOUGH_OPENED && opened < settled.length) {
    const rate = opened / settled.length;
    const miss = (say: (c: { chance: number }) => number) => settled.reduce((s, c) => s + (say(c) - Number(c.opened)) ** 2, 0);
    const skill = 1 - miss((c) => c.chance) / miss(() => rate);
    verdict = skill > MARGIN ? "better" : skill < -MARGIN ? "worse" : "same";
  }
  return { calls: settled.length, opened, rows: rows.filter((r) => r.calls), verdict };
}

// ── Skis ──

/** Ski width for that much fresh snow, mm underfoot. */
export const widthFor = (snowIn: number) => (snowIn >= 12 ? 112 : snowIn >= 6 ? 105 : snowIn >= 3 ? 98 : 88);

/** Which of someone's skis suits the snow best. Null when none has a width saved. */
export function skisFor<T extends { kind: string; retired: boolean; waistMm: number | null }>(quiver: T[], snowIn: number): T | null {
  const want = widthFor(snowIn);
  const off = (g: T) => Math.abs(g.waistMm! - want);
  return quiver.filter((g) => g.kind === "ski" && !g.retired && g.waistMm).reduce<T | null>((best, g) => (best && off(best) <= off(g) ? best : g), null);
}

// ── Watched runs ──

/**
 * Snow at Thaynes Canyon on days people skied the Daly Chutes: 56" (Feb 2020) and 66" (Feb 2024),
 * and 42" when they were rocky (Feb 2022). Anyone can set their own for the run they watch.
 */
export const WATCH_DEPTH_IN = 50;
const WATCH_FRESH_IN = 4;
const WATCH_MAX_STORM_IN = 3;
const WATCH_MAX_GUST_MPH = 40;

/** Why a watched run doesn't look ready for tomorrow, most important first. Empty when it does. */
export function notReady(w: { depthIn: number | null; needsIn: number; freshIn: number; stormIn: number; gustMph: number }): string[] {
  const why: string[] = [];
  if (w.depthIn == null) why.push("No reading from the nearest snow station");
  else if (w.depthIn < w.needsIn) why.push(`${w.depthIn}″ on the ground nearby, waiting for ${w.needsIn}″`);
  if (w.freshIn < WATCH_FRESH_IN) why.push("Little new snow in the past 3 days");
  if (w.stormIn >= WATCH_MAX_STORM_IN) why.push("Still snowing overnight");
  if (w.gustMph >= WATCH_MAX_GUST_MPH) why.push(`Gusts to ${Math.round(w.gustMph)} mph in the morning`);
  return why;
}
