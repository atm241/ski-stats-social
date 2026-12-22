import * as SecureStore from "expo-secure-store";
import { createContext, createElement, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

/** Every color token a screen can use. Both palettes fill every key. */
export interface ThemeColors {
  bg: string;
  surface: string;
  raised: string;
  hover: string;
  line: string;
  lineStrong: string;
  ink: string;
  inkSoft: string;
  inkFaint: string;
  accent: string;
  vert: string;
  speed: string;
  lift: string;
  uphill: string;
  good: string;
  bad: string;
}

export type GaprThemeName = "obsidian" | "alpenglow" | "paper";

/** Alpine Slate (Dark): flat matte charcoal slate for low-light viewing. */
const OBSIDIAN: ThemeColors = {
  bg: "#111317",
  surface: "#171a20",
  raised: "#1e222a",
  hover: "#252a34",
  line: "#282e39",
  lineStrong: "#363e4d",
  ink: "#edf0f5",
  inkSoft: "#98a2b3",
  inkFaint: "#667085",
  accent: "#4ea8de",
  vert: "#56b4e9",
  speed: "#e86a4a",
  lift: "#a78bfa",
  uphill: "#eab308",
  good: "#34d399",
  bad: "#f87171",
};

/** Alpenglow Sunset: dusk basalt surfaces, coral vert, golden-hour amber speed, alpine-sky lifts. */
const ALPENGLOW: ThemeColors = {
  bg: "#151120",
  surface: "#1d1928",
  raised: "#211d2d",
  hover: "#2c2837",
  line: "#362d3c",
  lineStrong: "#58423c",
  ink: "#e7dff5",
  inkSoft: "#bba8b4",
  inkFaint: "#7e6f80",
  accent: "#ff7a59",
  vert: "#ff7a59",
  speed: "#ffc640",
  lift: "#7bd0ff",
  uphill: "#ffc640",
  good: "#34d399",
  bad: "#ffb4ab",
};

/** Swiss Paper (Light): warm snow-day paper built for bright mountain glare. */
const PAPER: ThemeColors = {
  bg: "#f6f5f1",
  surface: "#ffffff",
  raised: "#eeece5",
  hover: "#e4e1d8",
  line: "#dad6cb",
  lineStrong: "#c2bdb0",
  ink: "#161c26",
  inkSoft: "#4e596b",
  inkFaint: "#6b7688",
  accent: "#cf3c1f",
  vert: "#0369a1",
  speed: "#cf3c1f",
  lift: "#6d28d9",
  uphill: "#b45309",
  good: "#059669",
  bad: "#dc2626",
};

export const PALETTES: Record<GaprThemeName, ThemeColors> = { obsidian: OBSIDIAN, alpenglow: ALPENGLOW, paper: PAPER };

export const THEME_META: Record<GaprThemeName, { label: string; blurb: string; swatches: string[] }> = {
  paper: { label: "Swiss Paper", blurb: "Warm paper canvas with high contrast for bright daylight.", swatches: ["#f6f5f1", "#cf3c1f", "#0369a1", "#161c26"] },
  obsidian: { label: "Alpine Slate", blurb: "Flat matte charcoal slate for low-light viewing.", swatches: ["#111317", "#4ea8de", "#e86a4a", "#34d399"] },
  alpenglow: { label: "Alpenglow", blurb: "Warm dusk basalt with coral and amber accents.", swatches: ["#151120", "#ff7a59", "#ffc640", "#7bd0ff"] },
};

/**
 * Static Swiss Paper tokens. Kept so any file that hasn't moved to `useTheme()` keeps working;
 * themed screens should read `useTheme().colors` instead.
 */
export const C = PAPER;

const STORE_KEY = "gapr.theme";
const isThemeName = (v: unknown): v is GaprThemeName => v === "obsidian" || v === "alpenglow" || v === "paper";

/** SecureStore on device; localStorage on web (where SecureStore isn't available). Never throws. */
async function loadThemeName(): Promise<GaprThemeName | null> {
  try {
    const v = await SecureStore.getItemAsync(STORE_KEY);
    if (isThemeName(v)) return v;
  } catch {
    try {
      const v = globalThis.localStorage?.getItem(STORE_KEY);
      if (isThemeName(v)) return v;
    } catch {}
  }
  return null;
}

async function saveThemeName(name: GaprThemeName) {
  try {
    await SecureStore.setItemAsync(STORE_KEY, name);
  } catch {
    try {
      globalThis.localStorage?.setItem(STORE_KEY, name);
    } catch {}
  }
}

interface ThemeValue {
  name: GaprThemeName;
  colors: ThemeColors;
  isLight: boolean;
  setTheme: (name: GaprThemeName) => void;
}

const ThemeContext = createContext<ThemeValue>({ name: "paper", colors: PAPER, isLight: true, setTheme: () => {} });

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [name, setName] = useState<GaprThemeName>("paper");

  useEffect(() => {
    let alive = true;
    void loadThemeName().then((saved) => {
      if (alive && saved) setName(saved);
    });
    return () => {
      alive = false;
    };
  }, []);

  const setTheme = useCallback((next: GaprThemeName) => {
    setName(next);
    void saveThemeName(next);
  }, []);

  const value = useMemo<ThemeValue>(() => ({ name, colors: PALETTES[name], isLight: name === "paper", setTheme }), [name, setTheme]);
  return createElement(ThemeContext.Provider, { value }, children);
}

/** The active palette and a setter that re-themes the whole app and remembers the choice. */
export const useTheme = () => useContext(ThemeContext);

export const DIFFICULTY_COLOR: Record<string, string> = {
  novice: "#34d399",
  easy: "#34d399",
  intermediate: "#3b82f6",
  advanced: "#e5e7eb",
  expert: "#9ca3af",
  freeride: "#fb923c",
  extreme: "#fb923c",
};

/** "2025-26" → "2025/26" */
export const seasonLabel = (key: string) => key.replace("-", "/");
