import type { Segment } from "../analysis/types";

/**
 * Zero-cost client-side Action-Cam / Phone Video & Photo auto-sync for 3D Replays.
 * Matches dropped GoPro/Insta360/iPhone clips to the exact timestamp on a ski day (or snaps
 * to the biggest downhill runs when file timestamps were stripped by messaging/AirDrop), then
 * drives the Auto-Cut Spotlight: the 3D flyover pauses on that spot while the clip plays full-frame.
 */

export interface SyncedClip {
  id: string;
  name: string;
  url: string;
  kind: "video" | "image";
  /** Epoch ms on the ski day timeline where this clip begins */
  startMs: number;
  /** Playback window in seconds on the replay timeline */
  durationS: number;
  matchedBy: "timestamp" | "run-snap";
  /** Manual sync offset in seconds (action-cam clocks drift from GPS); positive = later */
  nudgeS: number;
  /** Real-time Spotlight playback length in seconds */
  maxPlayS: number;
}

const PAD_MS = 10 * 60_000;
/** Each nudge button press shifts the sync by this much. */
export const NUDGE_STEP_S = 5;
/** Nudges stay within a sane drift window. */
export const MAX_NUDGE_S = 300;
/** Spotlight defaults: real-time seconds a clip holds the screen. */
export const SPOTLIGHT_VIDEO_DEFAULT_S = 10;
export const SPOTLIGHT_VIDEO_MAX_S = 12;
export const SPOTLIGHT_PHOTO_S = 4;

export function matchClipToDay(
  fileLastModifiedMs: number,
  trackStartMs: number,
  trackEndMs: number,
  segments: readonly Segment[],
  fallbackIndex: number,
): { startMs: number; matchedBy: "timestamp" | "run-snap" } {
  if (fileLastModifiedMs >= trackStartMs - PAD_MS && fileLastModifiedMs <= trackEndMs + PAD_MS) {
    return {
      startMs: Math.max(trackStartMs, Math.min(trackEndMs, fileLastModifiedMs)),
      matchedBy: "timestamp",
    };
  }
  // Fallback: snap to top downhill runs by vertical so any dropped clip lands on an exciting moment
  const runs = segments.filter((s) => s.kind === "run").sort((a, b) => b.verticalM - a.verticalM);
  const pick = runs[fallbackIndex % Math.max(1, runs.length)];
  if (pick) {
    const mid = pick.startT + (pick.endT - pick.startT) * 0.35;
    return { startMs: Math.round(mid), matchedBy: "run-snap" };
  }
  return { startMs: Math.round(trackStartMs + (trackEndMs - trackStartMs) * 0.25), matchedBy: "run-snap" };
}

/** Where the clip actually starts on the day clock, after the user's sync nudge. */
export function effectiveClipStartMs(clip: Pick<SyncedClip, "startMs" | "nudgeS">): number {
  return clip.startMs + (clip.nudgeS ?? 0) * 1000;
}

/** Spotlight play length: photos hold briefly; videos play their own length, capped. */
export function spotlightPlayS(kind: SyncedClip["kind"], mediaDurationS?: number): number {
  if (kind === "image") return SPOTLIGHT_PHOTO_S;
  if (mediaDurationS === undefined || !Number.isFinite(mediaDurationS) || mediaDurationS <= 0) return SPOTLIGHT_VIDEO_DEFAULT_S;
  return Math.min(SPOTLIGHT_VIDEO_MAX_S, mediaDurationS);
}

/** Returns the clip with its sync shifted by `deltaS`, clamped to ±MAX_NUDGE_S. */
export function nudgeClip<T extends SyncedClip>(clip: T, deltaS: number): T {
  return { ...clip, nudgeS: Math.max(-MAX_NUDGE_S, Math.min(MAX_NUDGE_S, clip.nudgeS + deltaS)) };
}

export function activeClipAtClock(clips: readonly SyncedClip[], clockMs: number): { clip: SyncedClip; offsetS: number } | null {
  for (const clip of clips) {
    const startMs = effectiveClipStartMs(clip);
    const endMs = startMs + clip.durationS * 1000;
    if (clockMs >= startMs && clockMs <= endMs) {
      return { clip, offsetS: Math.max(0, (clockMs - startMs) / 1000) };
    }
  }
  return null;
}

/**
 * The earliest not-yet-played clip whose (nudged) start was crossed while the replay clock moved
 * from `prevClockMs` to `currClockMs`, i.e. start in (prev, curr]. A small tolerance also catches a
 * start sitting right on the playhead (e.g. just after a seek). Backwards motion never triggers.
 */
export function findTriggeredClip(
  clips: readonly SyncedClip[],
  prevClockMs: number,
  currClockMs: number,
  playedIds: ReadonlySet<string>,
  toleranceMs = 50,
): SyncedClip | null {
  if (currClockMs < prevClockMs) return null;
  let best: SyncedClip | null = null;
  let bestStart = Infinity;
  for (const clip of clips) {
    if (playedIds.has(clip.id)) continue;
    const start = effectiveClipStartMs(clip);
    const crossed = start > prevClockMs && start <= currClockMs;
    const onPlayhead = Math.abs(start - currClockMs) <= toleranceMs;
    if ((crossed || onPlayhead) && start < bestStart) {
      best = clip;
      bestStart = start;
    }
  }
  return best;
}

/** Played clips that start after `clockMs` are forgotten so they replay after a rewind/loop. */
export function forgetClipsAfter(clips: readonly SyncedClip[], playedIds: ReadonlySet<string>, clockMs: number): Set<string> {
  const keep = new Set<string>();
  for (const clip of clips) {
    if (playedIds.has(clip.id) && effectiveClipStartMs(clip) <= clockMs) keep.add(clip.id);
  }
  return keep;
}

/** Clamped [0..1] position of a clip's (nudged) start along the day, for scrubber pins. */
export function clipTimelineFraction(clip: Pick<SyncedClip, "startMs" | "nudgeS">, trackStartMs: number, trackEndMs: number): number {
  const span = trackEndMs - trackStartMs;
  if (!(span > 0)) return 0;
  return Math.max(0, Math.min(1, (effectiveClipStartMs(clip) - trackStartMs) / span));
}
