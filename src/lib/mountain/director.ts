import type { Segment } from "../analysis/types";
import type { ReplayPoint, Timeline } from "./replay";

/**
 * Auto-directed highlight cut ("Director Mode") for 9:16 social reels.
 * Picks the 3–4 standout runs of the day (biggest drop, fastest burst, longest cruise, closing lap)
 * and pairs each with a dynamic camera angle so a whole day compresses into a punchy ~40s reel.
 */

export type ShotKind = "hero" | "chase" | "orbit" | "side";

export interface DirectorClip {
  /** Start and end playback positions in Timeline `p` units */
  fromP: number;
  toP: number;
  /** Target real-time duration in seconds for this clip */
  durationS: number;
  /** Camera choreography style */
  shot: ShotKind;
  /** Short highlight caption rendered on HUD & exported reel */
  caption: string;
  /** Segment index in the day */
  segment: number;
}

export interface DirectorCut {
  clips: DirectorClip[];
  totalDurationS: number;
}

const MAX_CLIPS = 4;
const CLIP_DURATION_S = 10;

/** Finds the timeline `p` span and primary trail name for a given segment index. */
function segmentSpan(points: ReplayPoint[], segIdx: number): { fromP: number; toP: number; place: string | null } | null {
  let first = -1;
  let last = -1;
  const counts = new Map<string, number>();
  for (let i = 0; i < points.length; i++) {
    if (points[i].segment !== segIdx) continue;
    if (first === -1) first = i;
    last = i;
    if (points[i].place) counts.set(points[i].place!, (counts.get(points[i].place!) ?? 0) + 1);
  }
  if (first === -1 || last <= first) return null;
  let place: string | null = null;
  let best = 0;
  for (const [name, c] of counts) {
    if (c > best) {
      best = c;
      place = name;
    }
  }
  return { fromP: points[first].p, toP: points[last].p, place };
}

/** Builds a chronological highlight reel of the day's top runs, or falls back to the full timeline if no runs exist. */
export function buildDirectorCut(tl: Timeline, segments: Segment[]): DirectorCut {
  const runIndices = segments.flatMap((s, i) => (s.kind === "run" ? [i] : []));
  if (!runIndices.length || tl.points.length < 2) {
    return {
      clips: [{ fromP: 0, toP: tl.rawLength, durationS: 30, shot: "chase", caption: "Full day replay", segment: -1 }],
      totalDurationS: 30,
    };
  }

  const picked = new Map<number, { label: string; shot: ShotKind }>();
  const pickBest = (label: string, shot: ShotKind, score: (s: Segment, idx: number) => number) => {
    let bestIdx = -1;
    let bestVal = -Infinity;
    for (const idx of runIndices) {
      if (picked.has(idx)) continue;
      if (!segmentSpan(tl.points, idx)) continue;
      const v = score(segments[idx], idx);
      if (v > bestVal) {
        bestVal = v;
        bestIdx = idx;
      }
    }
    if (bestIdx >= 0) picked.set(bestIdx, { label, shot });
  };

  pickBest("Biggest drop", "hero", (s) => s.verticalM);
  pickBest("Fastest run", "chase", (s) => s.maxSpeedMps);
  pickBest("Longest line", "orbit", (s) => s.distanceM);
  pickBest("Closing lap", "side", (_s, idx) => idx);

  const clips: DirectorClip[] = [];
  for (const idx of [...picked.keys()].sort((a, b) => a - b).slice(0, MAX_CLIPS)) {
    const span = segmentSpan(tl.points, idx);
    if (!span) continue;
    const meta = picked.get(idx)!;
    const caption = span.place ? `${meta.label} · ${span.place}` : meta.label;
    clips.push({ fromP: span.fromP, toP: span.toP, durationS: CLIP_DURATION_S, shot: meta.shot, caption, segment: idx });
  }

  if (!clips.length) {
    return {
      clips: [{ fromP: 0, toP: tl.rawLength, durationS: 30, shot: "chase", caption: "Full day replay", segment: -1 }],
      totalDurationS: 30,
    };
  }
  const totalDurationS = clips.reduce((s, c) => s + c.durationS, 0);
  return { clips, totalDurationS };
}

/** Maps a real-time reel cursor (0..totalDurationS) onto the active highlight clip and timeline `p`. */
export function sampleDirectorCut(cut: DirectorCut, reelTimeS: number): { clip: DirectorClip; clipIndex: number; p: number; clipFraction: number } {
  let acc = 0;
  const clamped = Math.max(0, Math.min(cut.totalDurationS, reelTimeS));
  for (let i = 0; i < cut.clips.length; i++) {
    const clip = cut.clips[i];
    if (clamped <= acc + clip.durationS || i === cut.clips.length - 1) {
      const f = clip.durationS > 0 ? Math.max(0, Math.min(1, (clamped - acc) / clip.durationS)) : 0;
      return { clip, clipIndex: i, p: clip.fromP + (clip.toP - clip.fromP) * f, clipFraction: f };
    }
    acc += clip.durationS;
  }
  const last = cut.clips[cut.clips.length - 1];
  return { clip: last, clipIndex: cut.clips.length - 1, p: last.toP, clipFraction: 1 };
}
