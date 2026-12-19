"use client";

import { Check, Palette } from "lucide-react";
import { useSyncExternalStore } from "react";

type ThemeId = "obsidian" | "alpenglow" | "paper";

const STORAGE_KEY = "gapr-theme";
const listeners = new Set<() => void>();

function parseTheme(v: string | null | undefined): ThemeId {
  return v === "alpenglow" || v === "paper" ? v : "obsidian";
}

const THEMES: {
  id: ThemeId;
  name: string;
  modeLabel?: string;
  description: string;
  swatches: [string, string, string, string];
}[] = [
  {
    id: "obsidian",
    name: "Obsidian Night",
    modeLabel: "DARK",
    description: "Nocturnal alpine GPS instrument with high-contrast Glacier Ice.",
    swatches: ["#090b10", "#5cc8ff", "#ff7a59", "#34d399"],
  },
  {
    id: "alpenglow",
    name: "Alpenglow Sunset",
    modeLabel: "DARK",
    description: "Warm dusk-basalt surfaces lit by coral and golden-hour amber.",
    swatches: ["#151120", "#ff7a59", "#ffc640", "#7bd0ff"],
  },
  {
    id: "paper",
    name: "Swiss Paper",
    modeLabel: "LIGHT",
    description: "Warm snow-day paper with alpine vermilion and glacier blue for bright mountain glare.",
    swatches: ["#f6f5f1", "#cf3c1f", "#0369a1", "#161c26"],
  },
];

function getSnapshot(): ThemeId {
  if (typeof document !== "undefined") {
    const active = document.documentElement.dataset.theme;
    if (active === "alpenglow" || active === "paper") return active;
  }
  try {
    if (typeof localStorage !== "undefined") return parseTheme(localStorage.getItem(STORAGE_KEY));
  } catch {
    // Ignore storage errors in restricted contexts
  }
  return "obsidian";
}

function getServerSnapshot(): ThemeId {
  return "obsidian";
}

function subscribe(onStoreChange: () => void) {
  listeners.add(onStoreChange);
  const onStorage = (e: StorageEvent) => {
    if (e.key === STORAGE_KEY) {
      const next = parseTheme(e.newValue);
      if (next === "obsidian") delete document.documentElement.dataset.theme;
      else document.documentElement.dataset.theme = next;
      onStoreChange();
    }
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(onStoreChange);
    window.removeEventListener("storage", onStorage);
  };
}

function applyTheme(theme: ThemeId) {
  if (theme === "obsidian") {
    delete document.documentElement.dataset.theme;
  } else {
    document.documentElement.dataset.theme = theme;
  }
  try {
    localStorage.setItem(STORAGE_KEY, theme);
  } catch {
    // Ignore storage errors in private / restricted contexts
  }
  for (const fn of listeners) fn();
}

export function ThemePicker() {
  const active = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);

  return (
    <div className="card space-y-4 p-5">
      <header className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="label flex items-center gap-1.5 text-accent">
            <Palette size={12} aria-hidden />
            Appearance
          </div>
          <h2 className="mt-0.5 text-lg font-semibold tracking-tight">Color Concept</h2>
          <p className="mt-0.5 text-sm text-ink-soft">Choose your telemetry palette across web, overlays, and ski-day views.</p>
        </div>
      </header>

      <div className="grid gap-4 sm:grid-cols-3" role="radiogroup" aria-label="Color concept">
        {THEMES.map((t) => {
          const isSelected = active === t.id;
          return (
            <button
              key={t.id}
              type="button"
              role="radio"
              aria-checked={isSelected}
              onClick={() => applyTheme(t.id)}
              className={`flex flex-col gap-3 rounded-xl bg-raised p-4 text-left transition-colors focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none ${
                isSelected ? "border-2 border-accent" : "border border-line hover:border-line-strong hover:bg-hover"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[15px] font-semibold tracking-tight text-ink">{t.name}</span>
                {isSelected ? (
                  <span className="inline-flex items-center gap-1 rounded-md border border-accent/30 bg-accent/15 px-2 py-0.5 text-[11px] font-semibold tracking-[0.08em] text-accent uppercase">
                    <Check size={11} strokeWidth={2.5} aria-hidden />
                    ACTIVE
                  </span>
                ) : (
                  <span className="text-[11px] font-semibold tracking-[0.08em] text-ink-soft uppercase">{t.modeLabel ?? "ALT"}</span>
                )}
              </div>

              <div className="flex items-center gap-2" aria-hidden="true">
                {t.swatches.map((hex, idx) => (
                  <span
                    key={hex}
                    className={`h-6 w-6 rounded-full ${idx === 0 ? "border border-line-strong" : ""}`}
                    style={{ backgroundColor: hex }}
                  />
                ))}
              </div>

              <p className="text-sm text-ink-soft">{t.description}</p>
            </button>
          );
        })}
      </div>
    </div>
  );
}
