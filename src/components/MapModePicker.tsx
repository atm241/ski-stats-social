"use client";

import { BatteryCharging, Box, Check, Gauge, Map as MapIcon } from "lucide-react";
import { type MapMode, useMapMode } from "@/lib/mapMode";

const MODES: { id: MapMode; name: string; badge?: string; description: string; icon: typeof Box }[] = [
  {
    id: "3d",
    name: "3D Interactive Diorama",
    badge: "Default",
    description: "Full WebGL 3D terrain, lighting moods & fly-along replays.",
    icon: Box,
  },
  {
    id: "lite",
    name: "2D Lite Mode",
    badge: "Battery & Mobile Saver",
    description: "Disables WebGL 3D scenes and renders instant zero-GPU interactive 2D SVG trail maps & 2D replays.",
    icon: BatteryCharging,
  },
];

/** Settings card: persisted 3D vs 2D Lite map preference (sits beneath the ThemePicker). */
export function MapModePicker() {
  const [mode, setMode] = useMapMode();
  return (
    <div className="card space-y-4 p-5">
      <header>
        <div className="label flex items-center gap-1.5 text-accent">
          <Gauge size={12} aria-hidden />
          3D &amp; Map Performance
        </div>
        <h2 className="mt-0.5 text-lg font-semibold tracking-tight">Mountain maps &amp; replays</h2>
        <p className="mt-0.5 text-sm text-ink-soft">Pick how resort maps and ski-day replays render. You can also flip it from any map toolbar.</p>
      </header>
      <div className="grid gap-4 sm:grid-cols-2" role="radiogroup" aria-label="Map rendering mode">
        {MODES.map((m) => {
          const selected = mode === m.id;
          const Icon = m.icon;
          return (
            <button
              key={m.id}
              type="button"
              role="radio"
              aria-checked={selected}
              onClick={() => setMode(m.id)}
              className={`flex flex-col gap-2.5 rounded-xl bg-raised p-4 text-left transition-colors focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none ${
                selected ? "border-2 border-accent" : "border border-line hover:border-line-strong hover:bg-hover"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-2 text-[15px] font-semibold tracking-tight text-ink">
                  <Icon size={16} className="text-accent" aria-hidden />
                  {m.name}
                </span>
                {selected ? (
                  <span className="inline-flex items-center gap-1 rounded-md border border-accent/30 bg-accent/15 px-2 py-0.5 text-[11px] font-semibold tracking-[0.08em] text-accent uppercase">
                    <Check size={11} strokeWidth={2.5} aria-hidden />
                    ACTIVE
                  </span>
                ) : (
                  <span className="text-[11px] font-semibold tracking-[0.08em] text-ink-soft uppercase">ALT</span>
                )}
              </div>
              {m.badge && <span className="w-fit rounded-md border border-line px-1.5 py-0.5 text-[10px] font-semibold tracking-wide text-ink-soft uppercase">{m.badge}</span>}
              <p className="text-sm text-ink-soft">{m.description}</p>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** One-tap 3D ⇄ 2D Lite pill for viewer toolbars; flips the global preference so every viewer follows. */
export function MapModeToggle({ variant = "glass" }: { variant?: "glass" | "card" }) {
  const [mode, setMode] = useMapMode();
  const base =
    variant === "glass"
      ? "inline-flex items-center gap-0.5 rounded-lg border border-line bg-bg/90 p-1 md:bg-bg/75 md:backdrop-blur"
      : "inline-flex items-center gap-0.5 rounded-lg border border-line bg-raised p-0.5";
  const on = variant === "glass" ? "bg-ink/12 text-ink" : "bg-hover text-ink";
  return (
    <div className={base} role="group" aria-label="Map mode">
      {(
        [
          { id: "3d", label: "3D", icon: Box },
          { id: "lite", label: "2D Lite", icon: MapIcon },
        ] as const
      ).map(({ id, label, icon: Icon }) => (
        <button
          key={id}
          type="button"
          onClick={() => setMode(id)}
          aria-pressed={mode === id}
          title={id === "lite" ? "Zero-WebGL 2D map (saves battery)" : "Full 3D diorama"}
          className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs transition-colors ${mode === id ? on : "text-ink-soft hover:text-ink"}`}
        >
          <Icon size={12} aria-hidden />
          {label}
        </button>
      ))}
    </div>
  );
}
