import type { RouteLocation } from "@shared/gpx/fromLocations";
import { File, Paths } from "expo-file-system";
import * as Location from "expo-location";
import * as TaskManager from "expo-task-manager";
import { Platform } from "react-native";
import { createSkiRecorder, type LiveMetrics } from "./recorder";

export const GAPR_BG_LOCATION_TASK = "GAPR_BACKGROUND_SKI_GPS";

type SkiRecorder = ReturnType<typeof createSkiRecorder>;
export type TrackingMode = "background" | "foreground" | "web";

interface ActiveSession {
  recorder: SkiRecorder;
  mode: TrackingMode;
  fgSub: Location.LocationSubscription | null;
  webWatchId: number | null;
  listeners: Set<(m: LiveMetrics) => void>;
}

let active: ActiveSession | null = null;
const CHECKPOINT_FILE = () => new File(Paths.document, "active-ski-session.json");
let lastCheckpointAt = 0;

function saveCheckpoint(fixes: RouteLocation[], startedAt: number) {
  if (Platform.OS === "web" || fixes.length < 2) return;
  try {
    const payload = {
      startedAt,
      pts: fixes.map((f) => [
        f.date.getTime(),
        f.latitude,
        f.longitude,
        f.altitude,
        f.speed,
        f.course,
        f.horizontalAccuracy,
        f.verticalAccuracy,
      ]),
    };
    CHECKPOINT_FILE().write(JSON.stringify(payload));
    lastCheckpointAt = Date.now();
  } catch {
    // non-fatal; recording continues in memory
  }
}

export function clearSessionCheckpoint() {
  if (Platform.OS === "web") return;
  try {
    const f = CHECKPOINT_FILE();
    if (f.exists) f.delete();
  } catch {
    // ignore
  }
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
    verticalAccuracy: typeof c.altitudeAccuracy === "number" && c.altitudeAccuracy >= 0 ? c.altitudeAccuracy : 10,
    date: new Date(loc.timestamp),
  };
}

function ingestLocations(locs: Location.LocationObject[]) {
  if (!active || locs.length === 0) return;
  for (const loc of locs) {
    // Drop wild low-accuracy cell-tower fixes (> 50 m)
    if (typeof loc.coords.accuracy === "number" && loc.coords.accuracy > 50) continue;
    active.recorder.pushGps(toRouteLocation(loc));
  }
  const m = active.recorder.metrics();
  for (const cb of active.listeners) cb(m);
  if (Date.now() - lastCheckpointAt > 30_000) {
    // Checkpoint every ~30s so a battery drain or OS kill can recover the track
    saveCheckpoint(active.recorder.getFixes(), active.recorder.startedAt);
  }
}

// Register top-level background task so iOS wakes JS when locked in a ski jacket pocket.
if (Platform.OS !== "web" && !TaskManager.isTaskDefined(GAPR_BG_LOCATION_TASK)) {
  TaskManager.defineTask(GAPR_BG_LOCATION_TASK, async ({ data, error }) => {
    if (error || !data) return;
    const { locations } = data as { locations?: Location.LocationObject[] };
    if (locations?.length) ingestLocations(locations);
  });
}

export function getActiveSession(): { recorder: SkiRecorder; mode: TrackingMode } | null {
  return active ? { recorder: active.recorder, mode: active.mode } : null;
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
}> {
  if (active) {
    active.listeners.add(onMetrics);
    return { recorder: active.recorder, mode: active.mode };
  }

  const recorder = createSkiRecorder();

  if (Platform.OS === "web") {
    const geo = globalThis.navigator?.geolocation;
    if (!geo) throw new Error("GPS is not supported in this browser.");
    const webWatchId = geo.watchPosition(
      (pos) => {
        recorder.pushGps({
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
          altitude: pos.coords.altitude ?? 0,
          speed: pos.coords.speed ?? -1,
          course: pos.coords.heading ?? -1,
          horizontalAccuracy: pos.coords.accuracy ?? 10,
          verticalAccuracy: pos.coords.altitudeAccuracy ?? 10,
          date: new Date(pos.timestamp),
        });
        const m = recorder.metrics();
        for (const cb of active?.listeners ?? []) cb(m);
      },
      () => {},
      { enableHighAccuracy: true, maximumAge: 1000, timeout: 10_000 },
    );
    active = { recorder, mode: "web", fgSub: null, webWatchId, listeners: new Set([onMetrics]) };
    return { recorder, mode: "web" };
  }

  const fg = await Location.requestForegroundPermissionsAsync();
  if (fg.status !== "granted") {
    throw new Error("Location permission denied. Enable Location for Gapr in iPhone Settings.");
  }

  // Ask for "Always" so GPS continues while locked in your jacket pocket.
  const bg = await Location.requestBackgroundPermissionsAsync();
  let mode: TrackingMode = "foreground";
  let fgSub: Location.LocationSubscription | null = null;

  active = { recorder, mode, fgSub: null, webWatchId: null, listeners: new Set([onMetrics]) };
  lastCheckpointAt = Date.now();

  // Grab an immediate initial fix so the HUD shows live coordinates right away.
  void Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.BestForNavigation })
    .then((loc) => ingestLocations([loc]))
    .catch(() => {});

  if (bg.status === "granted") {
    try {
      const already = await Location.hasStartedLocationUpdatesAsync(GAPR_BG_LOCATION_TASK);
      if (already) await Location.stopLocationUpdatesAsync(GAPR_BG_LOCATION_TASK);
      await Location.startLocationUpdatesAsync(GAPR_BG_LOCATION_TASK, {
        accuracy: Location.Accuracy.BestForNavigation,
        timeInterval: 1000,
        distanceInterval: 5,
        showsBackgroundLocationIndicator: true,
        pausesUpdatesAutomatically: false,
        activityType: Location.ActivityType.Fitness,
      });
      mode = "background";
      active.mode = "background";
    } catch {
      // Fallback to foreground watch below if background start fails
    }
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

  return { recorder, mode };
}

export async function stopSkiTracking(): Promise<ReturnType<SkiRecorder["finalize"]> | null> {
  const cur = active;
  active = null;
  if (!cur) return null;

  if (cur.webWatchId !== null) {
    globalThis.navigator?.geolocation?.clearWatch(cur.webWatchId);
  }
  if (cur.fgSub) {
    cur.fgSub.remove();
  }
  if (Platform.OS !== "web") {
    try {
      const started = await Location.hasStartedLocationUpdatesAsync(GAPR_BG_LOCATION_TASK);
      if (started) await Location.stopLocationUpdatesAsync(GAPR_BG_LOCATION_TASK);
    } catch {
      // ignore cleanup error
    }
  }
  clearSessionCheckpoint();
  return cur.recorder.finalize();
}
