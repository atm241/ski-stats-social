import type { RouteLocation } from "./gpx/fromLocations";

/**
 * The phone's saved copy of a recording in progress, as lines of JSON that are only ever added to.
 * If iOS stops the app halfway through a save, only the unfinished last line is lost, and a save
 * late in the day costs no more than one in the morning. Dependency-free: shared with the phone app.
 */

type SavedFix = [t: number, lat: number, lon: number, ele: number, speed: number, course: number, hAcc: number, vAcc: number];

export interface SavedRecording {
  startedAt: number;
  paused: boolean;
  fixes: RouteLocation[];
}

const toSaved = (f: RouteLocation): SavedFix => [f.date.getTime(), f.latitude, f.longitude, f.altitude, f.speed, f.course, f.horizontalAccuracy, f.verticalAccuracy];

const fromSaved = ([t, latitude, longitude, altitude, speed, course, horizontalAccuracy, verticalAccuracy]: SavedFix): RouteLocation => ({
  latitude,
  longitude,
  altitude,
  speed,
  course,
  horizontalAccuracy,
  verticalAccuracy,
  date: new Date(t),
});

const isSavedFix = (v: unknown): v is SavedFix => Array.isArray(v) && v.length >= 8 && v.slice(0, 8).every((n) => typeof n === "number");

/** The first line of a new recording. */
export const recordingHeader = (startedAt: number) => JSON.stringify({ startedAt });

/** What to add to the file: fixes since the last save. Starts on a new line, in case the last save was cut short. */
export const recordingLines = (fixes: readonly RouteLocation[], paused: boolean) =>
  [...fixes.map(toSaved), { paused }].map((line) => `\n${JSON.stringify(line)}`).join("");

/** Reads a saved recording back, skipping damaged lines. Null if it isn't one. */
export function parseRecording(text: string): SavedRecording | null {
  let startedAt: number | null = null;
  let paused = false;
  const fixes: RouteLocation[] = [];
  for (const raw of text.split("\n")) {
    let line: unknown;
    try {
      line = JSON.parse(raw);
    } catch {
      continue;
    }
    if (isSavedFix(line)) fixes.push(fromSaved(line));
    else if (line && typeof line === "object") {
      const o = line as { startedAt?: unknown; paused?: unknown; pts?: unknown };
      if (typeof o.startedAt === "number") startedAt = o.startedAt;
      if (typeof o.paused === "boolean") paused = o.paused;
      // the whole recording in one object: how app versions before this one saved it
      if (Array.isArray(o.pts)) for (const p of o.pts) if (isSavedFix(p)) fixes.push(fromSaved(p));
    }
  }
  startedAt ??= fixes[0]?.date.getTime() ?? null;
  return startedAt === null ? null : { startedAt, paused, fixes };
}
