"use client";

import { useCallback, useSyncExternalStore } from "react";

/**
 * Persisted 3D vs 2D Lite map preference. "lite" renders zero-WebGL SVG trail maps and 2D replays
 * (battery / older-phone saver). Shared by Settings and every viewer toolbar through a window event,
 * so flipping it anywhere updates all mounted viewers at once.
 */
export type MapMode = "3d" | "lite";

export const MAP_MODE_KEY = "gapr-map-mode";
export const MAP_MODE_EVENT = "gapr-map-mode-change";

export function parseMapMode(v: string | null | undefined): MapMode {
  return v === "lite" ? "lite" : "3d";
}

export function getMapMode(): MapMode {
  try {
    if (typeof localStorage !== "undefined") return parseMapMode(localStorage.getItem(MAP_MODE_KEY));
  } catch {
    // storage blocked (private mode / sandboxed webview)
  }
  return "3d";
}

export function setMapMode(mode: MapMode) {
  try {
    localStorage.setItem(MAP_MODE_KEY, mode);
  } catch {
    // ignore: the event below still flips mounted viewers for this session
  }
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(MAP_MODE_EVENT, { detail: mode }));
}

function subscribe(onChange: () => void) {
  const onStorage = (e: StorageEvent) => {
    if (e.key === MAP_MODE_KEY) onChange();
  };
  window.addEventListener(MAP_MODE_EVENT, onChange);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(MAP_MODE_EVENT, onChange);
    window.removeEventListener("storage", onStorage);
  };
}

const getServerSnapshot = (): MapMode => "3d";

/** Current map mode (server-renders as "3d") and a setter that persists it globally. */
export function useMapMode(): [MapMode, (mode: MapMode) => void] {
  const mode = useSyncExternalStore(subscribe, getMapMode, getServerSnapshot);
  const set = useCallback((m: MapMode) => setMapMode(m), []);
  return [mode, set];
}
