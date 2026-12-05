import type { Segment } from "../analysis/types";

/**
 * Zero-cost client-side Action-Cam / Phone Video & Photo auto-sync for 3D Replays.
 * Matches dropped GoPro/Insta360/iPhone clips to the exact timestamp on a ski day (or snaps
 * to the biggest downhill runs when file timestamps were stripped by messaging/AirDrop).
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
}

const PAD_MS = 10 * 60_000;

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

export function activeClipAtClock(clips: readonly SyncedClip[], clockMs: number): { clip: SyncedClip; offsetS: number } | null {
  for (const clip of clips) {
    const endMs = clip.startMs + clip.durationS * 1000;
    if (clockMs >= clip.startMs && clockMs <= endMs) {
      return { clip, offsetS: Math.max(0, (clockMs - clip.startMs) / 1000) };
    }
  }
  return null;
}
