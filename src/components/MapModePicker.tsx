"use client";

import { BatteryCharging, Box, Check, Map as MapIcon } from "lucide-react";
import { type MapMode, useMapMode } from "@/lib/mapMode";

const MODES: { id: MapMode; name: string; description: string; icon: typeof Box }[] = [
  {
    id: "3d",
    name: "3D terrain",
    description: "Terrain you can turn and fly through.",
    icon: Box,
  },
  {
    id: "lite",
    name: "2D map",
    description: "A flat trail map. Loads faster and saves battery.",
    icon: BatteryCharging,
  },
];

/** Settings card: persisted 3D vs 2D Lite map preference (sits beneath the ThemePicker). */
export function MapModePicker() {
  const [mode, setMode] = useMapMode();
  return (
    <div className="card space-y-4 p-5">
      <header>
        <h2 className="text-lg font-semibold tracking-tight">Mountain maps &amp; replays</h2>
        <p className="mt-0.5 text-sm text-ink-soft">You can also switch from any map.</p>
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
                  <Check size={16} className="text-accent" aria-hidden />
                ) : null}
              </div>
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
