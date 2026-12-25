import type { RouteLocation } from "@shared/gpx/fromLocations";
import { parseRecording, recordingHeader, recordingLines } from "@shared/recordingLog";
import { requireOptionalNativeModule } from "expo";
import { File, Paths } from "expo-file-system";
import * as Location from "expo-location";
import * as TaskManager from "expo-task-manager";
import { AppState, Platform } from "react-native";
import { createSkiRecorder, type LiveMetrics } from "./recorder";

export const GAPR_BG_LOCATION_TASK = "GAPR_BACKGROUND_SKI_GPS";

type SkiRecorder = ReturnType<typeof createSkiRecorder>;
export type TrackingMode = "background" | "foreground" | "web";

interface ActiveSession {
  recorder: SkiRecorder;
  mode: TrackingMode;
  paused: boolean;
  hasAlwaysPermission: boolean;
  fgSub: Location.LocationSubscription | null;
  webWatchId: number | null;
  listeners: Set<(m: LiveMetrics) => void>;
  /** How many fixes the saved copy already has. */
  savedFixes: number;
}

export interface SessionSnapshot {
  recorder: SkiRecorder;
  mode: TrackingMode;
  paused: boolean;
  hasAlwaysPermission: boolean;
}

const BG_LOCATION_OPTIONS: Location.LocationTaskOptions = {
  accuracy: Location.Accuracy.BestForNavigation,
  timeInterval: 1000,
  distanceInterval: 5,
  deferredUpdatesInterval: 0,
  deferredUpdatesDistance: 0,
  showsBackgroundLocationIndicator: true,
  pausesUpdatesAutomatically: false,
  activityType: Location.ActivityType.Fitness,
};

/** iPhone only (modules/background-recording): keeps iOS delivering GPS while the phone is locked. */
const backgroundRecording = requireOptionalNativeModule<{ start(): Promise<void>; stop(): Promise<void> }>("BackgroundRecording");

let active: ActiveSession | null = null;
/** Set while a day is being finished, so a late GPS wake-up can't bring it back from the saved copy. */
let finishing = false;
const SAVED_COPY = () => new File(Paths.document, "active-ski-session.jsonl");
/** Where versions before the line-by-line copy kept it. */
const OLD_SAVED_COPY = () => new File(Paths.document, "active-ski-session.json");
let lastCheckpointAt = 0;

/** Adds the fixes since the last save to the copy on disk. */
function saveCheckpoint(session: ActiveSession) {
  if (Platform.OS === "web") return;
  try {
    const file = SAVED_COPY();
    if (!file.exists) {
      file.writeSync(recordingHeader(session.recorder.startedAt));
      session.savedFixes = 0;
    }
    const fixes = session.recorder.getFixes(session.savedFixes);
    file.writeSync(recordingLines(fixes, session.paused), { append: true });
    session.savedFixes += fixes.length;
    lastCheckpointAt = Date.now();
  } catch {
    // non-fatal; recording continues in memory
  }
}

export function flushSessionCheckpoint() {
  if (active) saveCheckpoint(active);
}

/** Deletes the saved copy. Only once the day is safely in the upload queue, or there's nothing worth keeping. */
export function clearSessionCheckpoint() {
  if (Platform.OS === "web") return;
  for (const file of [SAVED_COPY(), OLD_SAVED_COPY()]) {
    try {
      if (file.exists) file.delete();
    } catch {
      // ignore
    }
  }
}

function restoreSessionFromDisk(): ActiveSession | null {
  if (Platform.OS === "web" || finishing) return null;
  try {
    const current = SAVED_COPY();
    const file = current.exists ? current : OLD_SAVED_COPY();
    if (!file.exists) return null;
    const saved = parseRecording(file.textSync());
    if (!saved) return null;
    active = {
      recorder: createSkiRecorder(saved),
      mode: "background",
      paused: saved.paused,
      hasAlwaysPermission: false,
      fgSub: null,
      webWatchId: null,
      listeners: new Set(),
      savedFixes: current.exists ? saved.fixes.length : 0,
    };
    lastCheckpointAt = Date.now();
    void backgroundRecording?.start().catch(() => {});
    return active;
  } catch {
    return null;
  }
}

/** Negative marks an altitude as unusable. iOS sends that itself; a missing altitude means the same. */
function verticalAccuracy(altitude: number | null, accuracy: number | null | undefined): number {
  return typeof altitude === "number" ? (accuracy ?? 10) : -1;
}

function toRouteLocation(loc: Location.LocationObject): RouteLocation {
  const c = loc.coords;
  return {
    latitude: c.latitude,
    longitude: c.longitude,
    altitude: c.altitude ?? 0,
    speed: typeof c.speed === "number" ? c.speed : -1,
    course: typeof c.heading === "number" ? c.heading : -1,
    horizontalAccuracy: typeof c.accuracy === "number" && c.accuracy >= 0 ? c.accuracy : 10,
    verticalAccuracy: verticalAccuracy(c.altitude, c.altitudeAccuracy),
    date: new Date(loc.timestamp),
  };
}

function ingestLocations(locs: Location.LocationObject[]) {
  if (!active || active.paused || locs.length === 0) return;
  for (const loc of locs) {
    // Drop wild low-accuracy cell-tower fixes (> 50 m)
    if (typeof loc.coords.accuracy === "number" && loc.coords.accuracy > 50) continue;
    active.recorder.pushGps(toRouteLocation(loc));
  }
  // Nobody sees the numbers with the phone in a pocket: save the battery and catch up when it's opened
  if (active.listeners.size && AppState.currentState === "active") {
    const m = active.recorder.metrics();
    for (const cb of active.listeners) cb(m);
  }
  if (Date.now() - lastCheckpointAt > 10_000) {
    // Save every ~10s so the day survives iOS closing the app
    saveCheckpoint(active);
  }
}

export async function startNativeBackgroundUpdates(restart = false): Promise<void> {
  if (restart) {
    const already = await Location.hasStartedLocationUpdatesAsync(GAPR_BG_LOCATION_TASK);
    if (already) await Location.stopLocationUpdatesAsync(GAPR_BG_LOCATION_TASK);
  }
  await Location.startLocationUpdatesAsync(GAPR_BG_LOCATION_TASK, BG_LOCATION_OPTIONS);
}

// Register top-level background task so iOS wakes JS when locked in a ski jacket pocket.
if (Platform.OS !== "web" && !TaskManager.isTaskDefined(GAPR_BG_LOCATION_TASK)) {
  TaskManager.defineTask(GAPR_BG_LOCATION_TASK, async ({ data, error }) => {
    if (error || !data) return;
    const { locations } = data as { locations?: Location.LocationObject[] };
    if (!locations?.length) return;
    // Recover session state if iOS terminated the backgrounded JS runtime and CoreLocation woke us back up.
    if (!active) restoreSessionFromDisk();
    if (!active) return;
    ingestLocations(locations);
  });
}

function toSnapshot(session: ActiveSession): SessionSnapshot {
  return {
    recorder: session.recorder,
    mode: session.mode,
    paused: session.paused,
    hasAlwaysPermission: session.hasAlwaysPermission,
  };
}

export function getActiveSession(): SessionSnapshot | null {
  return active ? toSnapshot(active) : null;
}

export async function ensureActiveSession(): Promise<SessionSnapshot | null> {
  if (active) {
    if (Platform.OS !== "web") {
      const bg = await Location.getBackgroundPermissionsAsync().catch(() => null);
      if (bg) active.hasAlwaysPermission = bg.status === "granted";
    }
    return toSnapshot(active);
  }
  if (Platform.OS === "web") return null;

  const restored = restoreSessionFromDisk();
  if (!restored) return null;

  try {
    const fg = await Location.getForegroundPermissionsAsync();
    const bg = await Location.getBackgroundPermissionsAsync().catch(() => null);
    if (bg) restored.hasAlwaysPermission = bg.status === "granted";
    const started = await Location.hasStartedLocationUpdatesAsync(GAPR_BG_LOCATION_TASK);
    if (!started && fg.status === "granted") {
      await startNativeBackgroundUpdates(false);
      restored.mode = "background";
      saveCheckpoint(restored);
    }
  } catch {
    // Keep restored fixes in memory so the user can still finish and upload them
  }
  return toSnapshot(restored);
}

export function setSkiTrackingPaused(paused: boolean) {
  if (!active) return;
  active.paused = paused;
  saveCheckpoint(active);
  const m = active.recorder.metrics();
  for (const cb of active.listeners) cb(m);
}

export function subscribeMetrics(cb: (m: LiveMetrics) => void): () => void {
  if (!active) return () => {};
  active.listeners.add(cb);
  return () => {
    active?.listeners.delete(cb);
  };
}

export async function startSkiTracking(onMetrics: (m: LiveMetrics) => void): Promise<{
  recorder: SkiRecorder;
  mode: TrackingMode;
  hasAlwaysPermission: boolean;
  bgError?: string;
}> {
  // A day iOS cut short may still be on disk: carry on with it rather than record over it
  await ensureActiveSession();
  if (active) {
    active.listeners.add(onMetrics);
    return { recorder: active.recorder, mode: active.mode, hasAlwaysPermission: active.hasAlwaysPermission };
  }

  const recorder = createSkiRecorder();

  if (Platform.OS === "web") {
    const geo = globalThis.navigator?.geolocation;
    if (!geo) throw new Error("GPS is not supported in this browser.");
    const webWatchId = geo.watchPosition(
      (pos) => {
        if (!active || active.paused) return;
        recorder.pushGps({
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
          altitude: pos.coords.altitude ?? 0,
          speed: pos.coords.speed ?? -1,
          course: pos.coords.heading ?? -1,
          horizontalAccuracy: pos.coords.accuracy ?? 10,
          verticalAccuracy: verticalAccuracy(pos.coords.altitude, pos.coords.altitudeAccuracy),
          date: new Date(pos.timestamp),
        });
        const m = recorder.metrics();
        for (const cb of active.listeners) cb(m);
      },
      () => {},
      { enableHighAccuracy: true, maximumAge: 1000, timeout: 10_000 },
    );
    active = { recorder, mode: "web", paused: false, hasAlwaysPermission: true, fgSub: null, webWatchId, listeners: new Set([onMetrics]), savedFixes: 0 };
    return { recorder, mode: "web", hasAlwaysPermission: true };
  }

  let fg = await Location.getForegroundPermissionsAsync();
  if (fg.status !== "granted") {
    fg = await Location.requestForegroundPermissionsAsync();
  }
  if (fg.status !== "granted") {
    throw new Error("Location permission denied. Enable Location for Gapr in iPhone Settings.");
  }

  // Ask for "Always" if undetermined, but never gate background tracking on it — iOS supports
  // locked-screen GPS with "While Using" + showsBackgroundLocationIndicator (blue status pill).
  let hasAlwaysPermission = false;
  try {
    let bg = await Location.getBackgroundPermissionsAsync();
    if (bg.status === "undetermined") {
      bg = await Location.requestBackgroundPermissionsAsync();
    }
    hasAlwaysPermission = bg.status === "granted";
  } catch {
    // non-fatal; continue with background location task below
  }

  let mode: TrackingMode = "foreground";
  let fgSub: Location.LocationSubscription | null = null;
  let bgError: string | undefined;

  active = { recorder, mode, paused: false, hasAlwaysPermission, fgSub: null, webWatchId: null, listeners: new Set([onMetrics]), savedFixes: 0 };
  clearSessionCheckpoint();
  saveCheckpoint(active);
  // Has to begin while the app is on screen, before the location updates it covers
  await backgroundRecording?.start().catch(() => {});

  // Grab an immediate initial fix so the HUD shows live coordinates right away.
  void Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.BestForNavigation })
    .then((loc) => ingestLocations([loc]))
    .catch(() => {});

  try {
    await startNativeBackgroundUpdates(true);
    mode = "background";
    active.mode = "background";
    saveCheckpoint(active);
  } catch (e) {
    bgError = e instanceof Error ? e.message : String(e);
  }

  if (mode === "foreground") {
    fgSub = await Location.watchPositionAsync(
      {
        accuracy: Location.Accuracy.BestForNavigation,
        timeInterval: 1000,
        distanceInterval: 5,
      },
      (loc) => ingestLocations([loc]),
    );
    active.fgSub = fgSub;
  }

  return { recorder, mode, hasAlwaysPermission, bgError };
}

/**
 * Ends the recording and returns the day. The saved copy stays on disk until the caller has the day
 * somewhere safe and calls clearSessionCheckpoint().
 */
export async function stopSkiTracking(): Promise<ReturnType<SkiRecorder["finalize"]> | null> {
  const cur = active;
  if (!cur) return null;
  saveCheckpoint(cur);
  active = null;
  finishing = true;
  try {
    if (cur.webWatchId !== null) globalThis.navigator?.geolocation?.clearWatch(cur.webWatchId);
    cur.fgSub?.remove();
    if (Platform.OS !== "web") {
      try {
        const started = await Location.hasStartedLocationUpdatesAsync(GAPR_BG_LOCATION_TASK);
        if (started) await Location.stopLocationUpdatesAsync(GAPR_BG_LOCATION_TASK);
      } catch {
        // ignore cleanup error
      }
      await backgroundRecording?.stop().catch(() => {});
    }
    return cur.recorder.finalize();
  } finally {
    finishing = false;
  }
}
