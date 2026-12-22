"use client";

import { CheckCircle2, ChevronDown, Compass, Gauge, Lock, Plus, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { AvalancheCard } from "./AvalancheCard";
import { SafetyActions } from "./SafetyActions";
import { SectionTitle } from "./ui";
import type { AvalancheBulletin } from "@/lib/avalancheShared";
import { feet } from "@/lib/format";
import { PULSE_TAG_META, PULSE_TAGS, type LineCardView, type PulseTag, type PulseView } from "@/lib/pulsesShared";
import type { StoryPinView } from "@/lib/storyPins";
import { STORY_PIN_META } from "@/lib/storyPinsShared";
import type { AlpineWeather, PowcastDay, PowcastElevationTotals, PowMethod } from "@/lib/weatherShared";

function hoursLeft(iso: string): string {
  const hrs = Math.max(1, Math.round((Date.parse(iso) - Date.now()) / 3600_000));
  return `${hrs}h left`;
}

const WD = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const dayWeekday = (key: string) => WD[new Date(key + "T12:00:00Z").getUTCDay()];
const inches = (v: number | null | undefined) => (v == null ? "–" : v < 0.5 ? (v > 0.05 ? "<1" : "0") : `${Math.round(v)}`);
const spread = (min: number | null, max: number | null) =>
  min == null || max == null || Math.round(min) === Math.round(max) ? null : `${inches(min)}–${inches(max)}`;

/** Weather & snow conditions with expandable 5-day multi-model snowfall forecast drawer. */
function PowcastStrip({ weather }: { weather: AlpineWeather }) {
  const [open, setOpen] = useState(false);
  const [elevation, setElevation] = useState<"summit" | "base">("summit");
  const [method, setMethod] = useState<PowMethod>("slr");
  const pow = weather.powcast ?? null;
  const win = pow?.summit.slrWindow;
  const win72 = spread(win?.min ?? null, win?.max ?? null);
  const hasFreezing = weather.freezingLevelFt !== null;

  return (
    <section className="card overflow-hidden">
      <div className="space-y-4 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <span className="label block">Weather &amp; snow</span>
            <span className="text-sm font-medium text-ink">{weather.summary}</span>
          </div>

          {pow && (
            <button
              type="button"
              onClick={() => setOpen((v) => !v)}
              aria-expanded={open}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                open ? "border-accent bg-accent-dim text-accent" : "border-line bg-raised text-ink hover:border-line-strong hover:bg-hover"
              }`}
            >
              5-day forecast
              <ChevronDown size={13} className={`transition-transform ${open ? "rotate-180" : ""}`} aria-hidden />
            </button>
          )}
        </div>

        {/* Crisp hairline-bordered conditions grid */}
        <div className={`grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-line bg-line sm:grid-cols-4 ${hasFreezing ? "lg:grid-cols-5" : ""}`}>
          <div className="flex flex-col gap-0.5 bg-raised p-3">
            <span className="label">Summit temp</span>
            <span className="num text-xl font-semibold text-ink">{weather.tempF}°F</span>
          </div>

          <div className="flex flex-col gap-0.5 bg-raised p-3">
            <span className="label">Wind</span>
            <span className={`num text-xl font-semibold ${weather.windMph >= 25 ? "text-speed" : "text-ink"}`}>
              {weather.windMph}
              <span className="ml-1 font-sans text-xs font-normal text-ink-soft">mph</span>
            </span>
          </div>

          <div className="flex flex-col gap-0.5 bg-raised p-3">
            <span className="label flex items-center justify-between gap-1">
              <span>24h snow</span>
              {weather.snow24FromSnotel && <span className="text-[10px] font-semibold tracking-normal text-good normal-case">SNOTEL</span>}
            </span>
            <span className={`num text-xl font-semibold ${weather.snowfall24hIn > 0 ? "text-good" : "text-ink"}`}>
              {weather.snowfall24hIn > 0 ? `+${weather.snowfall24hIn}` : weather.snowfall24hIn}&Prime;
            </span>
          </div>

          <div className="flex flex-col gap-0.5 bg-raised p-3">
            <span className="label">Next 72h</span>
            <div className="flex items-baseline gap-1.5">
              <span className="num text-xl font-semibold text-vert">
                {weather.snowfall72hIn > 0 ? `+${weather.snowfall72hIn}` : weather.snowfall72hIn}&Prime;
              </span>
              {win72 && <span className="num text-xs text-ink-faint">({win72}″)</span>}
            </div>
          </div>

          {hasFreezing && (
            <div className="col-span-2 flex flex-col gap-0.5 bg-raised p-3 sm:col-span-4 lg:col-span-1">
              <span className="label">Freezing level</span>
              <span className="num text-xl font-semibold text-ink">
                {weather.freezingLevelFt!.toLocaleString()}
                <span className="ml-1 font-sans text-xs font-normal text-ink-soft">ft</span>
              </span>
            </div>
          )}
        </div>
      </div>

      {pow && open && <PowcastDrawer pow={pow} elevation={elevation} setElevation={setElevation} method={method} setMethod={setMethod} />}
    </section>
  );
}

function PowcastDrawer({
  pow,
  elevation,
  setElevation,
  method,
  setMethod,
}: {
  pow: NonNullable<AlpineWeather["powcast"]>;
  elevation: "summit" | "base";
  setElevation: (v: "summit" | "base") => void;
  method: PowMethod;
  setMethod: (v: PowMethod) => void;
}) {
  const totals: PowcastElevationTotals = pow[elevation];
  const days = totals[method];
  const barDays = days.slice(0, 5);
  const win = method === "slr" ? totals.slrWindow : totals.rawWindow;
  const maxMed = Math.max(1, ...days.map((d) => d.median ?? 0));
  const fiveDayTotal = barDays.reduce((acc, d) => acc + (d.median ?? 0), 0);

  return (
    <div className="space-y-4 border-t border-line bg-bg/70 px-5 py-4 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <span className="label">Multi-model snow forecast</span>
          <h3 className="mt-0.5 text-base font-semibold tracking-tight text-ink">
            5-day snowfall
            {fiveDayTotal >= 0.5 && <span className="num ml-2 text-vert">· +{inches(fiveDayTotal)}″ expected</span>}
          </h3>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Seg<"summit" | "base">
            value={elevation}
            onChange={setElevation}
            options={[
              ["summit", `Summit ${pow.summit.elevFt.toLocaleString()}′`],
              ["base", `Base ${pow.base.elevFt.toLocaleString()}′`],
            ]}
          />
          <Seg<PowMethod>
            value={method}
            onChange={setMethod}
            options={[
              ["slr", "SLR"],
              ["raw", "Raw"],
            ]}
          />
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-faint">
        <span className="num">
          Next 72h <strong className="text-accent">{inches(win.median)}″</strong>
          {spread(win.min, win.max) && <span> ({spread(win.min, win.max)}″)</span>}
        </span>
        {pow.modelsUsed.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            {pow.modelsUsed.map((model) => (
              <span key={model} className="num rounded-md border border-line bg-raised px-2 py-0.5 text-[11px] font-medium text-ink-soft">
                {model}
              </span>
            ))}
          </div>
        )}
      </div>

      {days.length === 0 ? (
        <p className="text-xs text-ink-soft">No forecast snow in the next 5 ski days.</p>
      ) : (
        <div className="space-y-4">
          {/* 5-Day Snow Bar Strip */}
          <div
            className="grid h-36 grid-cols-5 items-end gap-2 rounded-xl border border-line bg-raised px-3 pt-4 pb-3 sm:gap-3 sm:px-4"
            aria-label="5-day snowfall bar chart"
          >
            {barDays.map((d) => {
              const med = d.median ?? 0;
              const isPeak = med > 0 && med === maxMed;
              const barPx = med > 0 ? Math.max(10, Math.round((med / maxMed) * 72)) : 6;
              const barOpacity = med <= 0 ? "bg-line-strong" : isPeak ? "bg-accent" : med / maxMed >= 0.45 ? "bg-accent/75" : "bg-accent/45";
              const valLabel = med >= 0.5 ? `+${inches(med)}″` : `${inches(med)}″`;
              const valTone = isPeak && med >= 1 ? "text-good" : med >= 0.5 ? "text-ink" : "text-ink-faint";
              return (
                <div key={d.key} className="flex h-full flex-col items-center justify-end gap-1.5">
                  <span className={`num text-sm font-semibold sm:text-base ${valTone}`}>{valLabel}</span>
                  <div className={`w-full max-w-[48px] rounded-sm transition-all ${barOpacity}`} style={{ height: `${barPx}px` }} aria-hidden />
                  <span className={`text-[11px] font-semibold tracking-[0.08em] uppercase ${isPeak ? "text-ink" : "text-ink-soft"}`}>{dayWeekday(d.key)}</span>
                </div>
              );
            })}
          </div>

          {/* Ensemble Model Breakdown Table */}
          <ul className="space-y-1.5">
            {days.map((d) => (
              <PowcastDayRow key={d.key} day={d} maxMed={maxMed} method={method} />
            ))}
          </ul>
        </div>
      )}

      {pow.snotel && <SnotelReadout snotel={pow.snotel} />}
      <p className="num text-[10px] text-ink-faint">
        6am–6am ski days · {method === "slr" ? "temperature snow-to-liquid ratio" : "raw model snowfall"} · ensemble median with min–max spread
      </p>
    </div>
  );
}

function PowcastDayRow({ day, maxMed, method }: { day: PowcastDay; maxMed: number; method: PowMethod }) {
  const sp = spread(day.min, day.max);
  const pct = Math.round(((day.median ?? 0) / maxMed) * 100);
  return (
    <li className="flex items-center gap-3">
      <span className="num w-10 shrink-0 text-xs text-ink-soft">{dayWeekday(day.key)}</span>
      <span className="relative h-5 flex-1 overflow-hidden rounded bg-hover">
        <span className="block h-full rounded bg-accent/80" style={{ width: `${pct}%` }} aria-hidden />
      </span>
      <span className="num w-14 shrink-0 text-right">
        <strong className="text-ink">{inches(day.median)}″</strong>
      </span>
      <span className="num w-16 shrink-0 text-right text-xs text-ink-faint">{sp ? `${sp}″` : ""}</span>
      <span className="num w-12 shrink-0 text-right text-xs text-ink-faint">{method === "slr" && day.ratio ? `${Math.round(day.ratio)}:1` : ""}</span>
    </li>
  );
}

function SnotelReadout({ snotel }: { snotel: NonNullable<NonNullable<AlpineWeather["powcast"]>["snotel"]> }) {
  return (
    <div className="card-raised space-y-1.5 p-3 text-xs">
      <div className="flex items-center gap-1.5 font-medium text-ink">
        <Gauge size={12} className="text-good" aria-hidden /> SNOTEL
        {snotel.name && <span className="text-ink-soft">· {snotel.name}</span>}
        {snotel.elevFt != null && <span className="num text-ink-faint">· {snotel.elevFt.toLocaleString()}′</span>}
      </div>
      <div className="num flex flex-wrap items-center gap-x-4 gap-y-1 text-ink-soft">
        {snotel.depthIn != null && (
          <span>
            Depth <strong className="text-ink">{snotel.depthIn}″</strong>
          </span>
        )}
        {snotel.sweIn != null && (
          <span>
            SWE <strong className="text-ink">{snotel.sweIn}″</strong>
          </span>
        )}
        {snotel.new24In != null && (
          <span>
            24h <strong className="text-accent">{snotel.new24In}″</strong>
          </span>
        )}
        {snotel.new72In != null && (
          <span>
            72h <strong className="text-accent">{snotel.new72In}″</strong>
          </span>
        )}
        {snotel.swe24In != null && <span>SWE +{snotel.swe24In}″/24h</span>}
      </div>
    </div>
  );
}

function Seg<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: [T, string][] }) {
  return (
    <div className="inline-flex overflow-hidden rounded-lg border border-line">
      {options.map(([v, label]) => (
        <button
          key={v}
          type="button"
          onClick={() => onChange(v)}
          className={`num px-2.5 py-1 text-xs transition-colors ${v === value ? "bg-accent/15 text-accent" : "text-ink-soft hover:bg-raised"}`}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

export function MountainIntelPanel({
  slug,
  canPost,
  zoneOptions,
  weather,
  avalanche = null,
  pulses,
  lineCards,
  storyPins = [],
}: {
  slug: string;
  canPost: boolean;
  zoneOptions: string[];
  weather: AlpineWeather | null;
  avalanche?: AvalancheBulletin | null;
  pulses: PulseView[];
  lineCards: LineCardView[];
  storyPins?: StoryPinView[];
}) {
  const router = useRouter();
  const [pulseOpen, setPulseOpen] = useState(false);
  const [lineOpen, setLineOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Snow Pulse form
  const [zone, setZone] = useState(zoneOptions[0] ?? "");
  const [tag, setTag] = useState<PulseTag>("powder");
  const [depthIn, setDepthIn] = useState("");
  const [pulseVis, setPulseVis] = useState<"public" | "friends" | "private">("public");
  const [pulseNotes, setPulseNotes] = useState("");

  // Line Card form
  const [lineName, setLineName] = useState("");
  const [trailRef, setTrailRef] = useState(zoneOptions[0] ?? "");
  const [lineVis, setLineVis] = useState<"public" | "friends" | "private">("public");
  const [lineNotes, setLineNotes] = useState("");

  async function onSubmitPulse(e: React.FormEvent) {
    e.preventDefault();
    if (!zone.trim()) return;
    setBusy("pulse");
    setError(null);
    const depthCm = depthIn ? Math.round(Number(depthIn) * 2.54) : null;
    const res = await fetch(`/api/mountains/${slug}/pulses`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ zone: zone.trim(), tag, snowDepthCm: depthCm, visibility: pulseVis, notes: pulseNotes.trim() || null }),
    });
    setBusy(null);
    if (!res.ok) {
      const d = (await res.json().catch(() => ({}))) as { error?: string };
      setError(d.error ?? "Couldn't post snow pulse.");
      return;
    }
    setPulseNotes("");
    setDepthIn("");
    setPulseOpen(false);
    router.refresh();
  }

  async function onSubmitLine(e: React.FormEvent) {
    e.preventDefault();
    if (!lineName.trim()) return;
    setBusy("line");
    setError(null);
    const res = await fetch(`/api/mountains/${slug}/lines`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: lineName.trim(), trailRef: trailRef || null, visibility: lineVis, notes: lineNotes.trim() || null }),
    });
    setBusy(null);
    if (!res.ok) {
      const d = (await res.json().catch(() => ({}))) as { error?: string };
      setError(d.error ?? "Couldn't save line card.");
      return;
    }
    setLineName("");
    setLineNotes("");
    setLineOpen(false);
    router.refresh();
  }

  async function onDeleteStoryPin(id: string) {
    await fetch(`/api/mountains/${slug}/pins/${id}`, { method: "DELETE" });
    router.refresh();
  }

  const showPulses = pulses.length > 0 || pulseOpen;
  const showLines = lineCards.length > 0 || lineOpen;
  const bothFieldNotes = showPulses && showLines;

  return (
    <div className="space-y-6">
      {avalanche && <AvalancheCard bulletin={avalanche} compact />}

      {weather && <PowcastStrip weather={weather} />}

      {error && <p className="rounded-xl border border-bad/30 bg-bad/10 px-4 py-2.5 text-sm text-bad">{error}</p>}

      {!showPulses && !showLines ? (
        <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-surface px-5 py-3.5 text-sm">
          <div className="min-w-0">
            <span className="font-medium text-ink">Field notes</span>
            <span className="ml-2 text-ink-soft">No recent snow reports or lines logged here yet.</span>
          </div>
          {canPost && (
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" onClick={() => setPulseOpen(true)} className="btn-ghost px-2.5! py-1! text-xs!">
                <Plus size={12} aria-hidden /> Snow report
              </button>
              <button type="button" onClick={() => setLineOpen(true)} className="btn-ghost px-2.5! py-1! text-xs!">
                <Plus size={12} aria-hidden /> Add line
              </button>
            </div>
          )}
        </section>
      ) : (
        <div className={`grid gap-6 ${bothFieldNotes ? "lg:grid-cols-2" : ""}`}>
          {showPulses && (
            <section className="card space-y-4 p-5">
              <div className="flex items-center justify-between gap-2">
                <SectionTitle right={`${pulses.length} active (48h)`}>Snow reports</SectionTitle>
                <div className="flex items-center gap-2">
                  {canPost && (
                    <button type="button" onClick={() => setPulseOpen((v) => !v)} className="btn-ghost px-2.5! py-1! text-xs!">
                      <Plus size={12} aria-hidden /> Add report
                    </button>
                  )}
                  {!showLines && canPost && (
                    <button type="button" onClick={() => setLineOpen(true)} className="btn-ghost px-2.5! py-1! text-xs!">
                      <Plus size={12} aria-hidden /> Add line
                    </button>
                  )}
                </div>
              </div>

              {pulseOpen && (
                <form onSubmit={onSubmitPulse} className="card-raised space-y-3 p-3.5 text-sm">
                  <div className="grid gap-2.5 sm:grid-cols-2">
                    <label className="space-y-1">
                      <span className="text-xs text-ink-soft">Zone / trail</span>
                      <input
                        list="mountain-zones"
                        required
                        value={zone}
                        onChange={(e) => setZone(e.target.value)}
                        placeholder="McConkey's Bowl"
                        className="w-full rounded-lg border border-line bg-bg px-2.5 py-1.5 text-sm"
                      />
                      <datalist id="mountain-zones">
                        {zoneOptions.slice(0, 60).map((z) => (
                          <option key={z} value={z} />
                        ))}
                      </datalist>
                    </label>
                    <label className="space-y-1">
                      <span className="text-xs text-ink-soft">Snow feel</span>
                      <select value={tag} onChange={(e) => setTag(e.target.value as PulseTag)} className="w-full rounded-lg border border-line bg-bg px-2.5 py-1.5 text-sm">
                        {PULSE_TAGS.map((t) => (
                          <option key={t} value={t}>
                            {PULSE_TAG_META[t].label}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="space-y-1">
                      <span className="text-xs text-ink-soft">Fresh snow (in, optional)</span>
                      <input
                        type="number"
                        min={0}
                        max={120}
                        value={depthIn}
                        onChange={(e) => setDepthIn(e.target.value)}
                        placeholder="8"
                        className="num w-full rounded-lg border border-line bg-bg px-2.5 py-1.5 text-sm"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="text-xs text-ink-soft">Visibility</span>
                      <select
                        value={pulseVis}
                        onChange={(e) => setPulseVis(e.target.value as "public" | "friends" | "private")}
                        className="w-full rounded-lg border border-line bg-bg px-2.5 py-1.5 text-sm"
                      >
                        <option value="public">Public</option>
                        <option value="friends">Crew only (friends)</option>
                        <option value="private">Private</option>
                      </select>
                    </label>
                  </div>
                  <input
                    type="text"
                    value={pulseNotes}
                    onChange={(e) => setPulseNotes(e.target.value)}
                    placeholder="Quick conditions note — aspect, crust, wind loading…"
                    maxLength={220}
                    className="w-full rounded-lg border border-line bg-bg px-2.5 py-1.5 text-sm"
                  />
                  <div className="flex items-center justify-between text-xs text-ink-faint">
                    <span>Expires in 48h · GPS-verified if you skied here recently</span>
                    <button type="submit" disabled={busy === "pulse"} className="btn-primary py-1 text-xs">
                      Post report
                    </button>
                  </div>
                </form>
              )}

              {pulses.length > 0 && (
                <ul className="space-y-2.5">
                  {pulses.map((p) => {
                    const meta = PULSE_TAG_META[p.tag];
                    return (
                      <li key={p.id} className="card-raised space-y-1.5 p-3 text-sm">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className="rounded-md px-2 py-0.5 text-xs font-semibold"
                            style={{ background: `${meta.color}22`, color: meta.color, border: `1px solid ${meta.color}44` }}
                          >
                            {meta.label}
                            {p.snowDepthCm ? ` · ${Math.round(p.snowDepthCm / 2.54)}"` : ""}
                          </span>
                          <span className="font-medium">{p.zone}</span>
                          {p.verifiedOnSnow && (
                            <span className="inline-flex items-center gap-1 rounded-md border border-good/30 bg-good/10 px-1.5 py-0.5 text-[11px] font-medium text-good">
                              <CheckCircle2 size={11} aria-hidden /> Verified on snow
                            </span>
                          )}
                          {p.visibility !== "public" && (
                            <span className="chip text-[11px]">
                              <Lock size={10} aria-hidden /> {p.visibility === "friends" ? "Crew" : "Private"}
                            </span>
                          )}
                          <span className="num ml-auto text-[11px] text-ink-faint" suppressHydrationWarning>
                            {hoursLeft(p.expiresAt)}
                          </span>
                        </div>
                        {p.notes && <p className="text-xs text-ink-soft">{p.notes}</p>}
                        <div className="flex items-baseline justify-between gap-2 text-[11px] text-ink-faint">
                          <span>Posted by {p.user.displayName}</span>
                          {canPost && !p.isMine && <SafetyActions username={p.user.username} targetType="pulse" targetId={p.id} />}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          )}

          {showLines && (
            <section className="card space-y-4 p-5">
              <div className="flex items-center justify-between gap-2">
                <SectionTitle right={`${lineCards.length} lines`}>Lines &amp; routes</SectionTitle>
                <div className="flex items-center gap-2">
                  {canPost && (
                    <button type="button" onClick={() => setLineOpen((v) => !v)} className="btn-ghost px-2.5! py-1! text-xs!">
                      <Plus size={12} aria-hidden /> Add line
                    </button>
                  )}
                  {!showPulses && canPost && (
                    <button type="button" onClick={() => setPulseOpen(true)} className="btn-ghost px-2.5! py-1! text-xs!">
                      <Plus size={12} aria-hidden /> Snow report
                    </button>
                  )}
                </div>
              </div>

              {lineOpen && (
                <form onSubmit={onSubmitLine} className="card-raised space-y-3 p-3.5 text-sm">
                  <div className="grid gap-2.5 sm:grid-cols-2">
                    <label className="space-y-1">
                      <span className="text-xs text-ink-soft">Line name *</span>
                      <input
                        required
                        value={lineName}
                        onChange={(e) => setLineName(e.target.value)}
                        placeholder="e.g. Jupiter Main Chute"
                        maxLength={80}
                        className="w-full rounded-lg border border-line bg-bg px-2.5 py-1.5 text-sm"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="text-xs text-ink-soft">Anchor to mapped run</span>
                      <select value={trailRef} onChange={(e) => setTrailRef(e.target.value)} className="w-full rounded-lg border border-line bg-bg px-2.5 py-1.5 text-sm">
                        <option value="">Custom off-piste zone</option>
                        {zoneOptions.slice(0, 80).map((z) => (
                          <option key={z} value={z}>
                            {z}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                  <div className="grid gap-2.5 sm:grid-cols-2">
                    <label className="space-y-1">
                      <span className="text-xs text-ink-soft">Visibility</span>
                      <select
                        value={lineVis}
                        onChange={(e) => setLineVis(e.target.value as "public" | "friends" | "private")}
                        className="w-full rounded-lg border border-line bg-bg px-2.5 py-1.5 text-sm"
                      >
                        <option value="public">Public guidebook</option>
                        <option value="friends">Crew only (friends)</option>
                        <option value="private">Private</option>
                      </select>
                    </label>
                    <div className="flex items-end justify-end">
                      <button type="submit" disabled={busy === "line" || !lineName.trim()} className="btn-primary py-1.5 text-xs">
                        Save line
                      </button>
                    </div>
                  </div>
                  <input
                    type="text"
                    value={lineNotes}
                    onChange={(e) => setLineNotes(e.target.value)}
                    placeholder="Entry notes, rocks, wind/sun window…"
                    maxLength={300}
                    className="w-full rounded-lg border border-line bg-bg px-2.5 py-1.5 text-sm"
                  />
                </form>
              )}

              {lineCards.length > 0 && (
                <ul className="space-y-2.5">
                  {lineCards.map((c) => (
                    <li key={c.id} className="card-raised space-y-1.5 p-3 text-sm">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold">{c.name}</span>
                        {c.visibility !== "public" && (
                          <span className="chip text-[11px]">
                            <Lock size={10} aria-hidden /> {c.visibility === "friends" ? "Crew" : "Private"}
                          </span>
                        )}
                        <span className="num ml-auto text-xs font-semibold text-warn">{c.maxPitchDeg}° max</span>
                      </div>
                      <div className="num flex flex-wrap items-center gap-x-3 text-xs text-ink-soft">
                        <span>Avg {c.avgPitchDeg}°</span>
                        <span>{feet(c.verticalM)} ft drop</span>
                        <span className="inline-flex items-center gap-1">
                          <Compass size={11} aria-hidden /> {c.aspect}-facing
                        </span>
                        {c.trailRef && <span className="text-ink-faint">via {c.trailRef}</span>}
                      </div>
                      {c.notes && <p className="text-xs text-ink-soft">{c.notes}</p>}
                      <div className="flex items-baseline justify-between gap-2 text-[11px] text-ink-faint">
                        <span>Added by {c.user.displayName}</span>
                        {canPost && !c.isMine && <SafetyActions username={c.user.username} targetType="line" targetId={c.id} />}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}
        </div>
      )}

      {storyPins.length > 0 && (
        <section className="card space-y-3 p-5">
          <SectionTitle right={`${storyPins.length} pinned on map`}>Map notes</SectionTitle>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {storyPins.map((p) => {
              const meta = STORY_PIN_META[p.category];
              return (
                <div key={p.id} className="card-raised flex flex-col justify-between gap-2 p-3.5 text-sm">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: meta.color }} />
                      <span className="truncate font-semibold">{p.title}</span>
                      {p.visibility !== "public" && (
                        <span className="chip text-[10px]!">
                          <Lock size={9} aria-hidden /> {p.visibility}
                        </span>
                      )}
                    </div>
                    <div className="num text-[11px] text-ink-soft">
                      {meta.label}
                      {p.eleM ? ` · ${feet(p.eleM)} ft` : ""}
                      {" · "}by {p.author.displayName}
                    </div>
                    {p.body && <p className="text-xs text-ink-soft">{p.body}</p>}
                  </div>
                  {canPost && !p.isMine && (
                    <div className="flex justify-end">
                      <SafetyActions username={p.author.username} targetType="pin" targetId={p.id} />
                    </div>
                  )}
                  {p.isMine && (
                    <div className="flex justify-end border-t border-line pt-2">
                      <button type="button" onClick={() => onDeleteStoryPin(p.id)} className="inline-flex items-center gap-1 text-xs text-ink-faint hover:text-bad">
                        <Trash2 size={11} aria-hidden /> Remove pin
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
