"use client";

import { CheckCircle2, Compass, Lock, Plus, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { AvalancheCard } from "./AvalancheCard";
import { MountainForecast } from "./MountainForecast";
import { SafetyActions } from "./SafetyActions";
import { SectionTitle } from "./ui";
import type { AvalancheBulletin } from "@/lib/avalancheShared";
import { FEATURES } from "@/lib/features";
import { feet } from "@/lib/format";
import { PULSE_TAG_META, PULSE_TAGS, type LineCardView, type PulseTag, type PulseView } from "@/lib/pulsesShared";
import type { StoryPinView } from "@/lib/storyPins";
import { STORY_PIN_META } from "@/lib/storyPinsShared";
import type { AlpineWeather } from "@/lib/weatherShared";

function hoursLeft(iso: string): string {
  const hrs = Math.max(1, Math.round((Date.parse(iso) - Date.now()) / 3600_000));
  return `${hrs}h left`;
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
      {weather && <MountainForecast weather={weather} />}

      {avalanche && <AvalancheCard bulletin={avalanche} compact />}

      {error && <p className="rounded-xl border border-bad/30 bg-bad/10 px-4 py-2.5 text-sm text-bad">{error}</p>}

      {!FEATURES.fieldNotes ? null : !showPulses && !showLines ? (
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
                            <span className="inline-flex items-center gap-1 rounded-md border border-good/30 bg-good/10 px-1.5 py-0.5 text-xs font-medium text-good">
                              <CheckCircle2 size={11} aria-hidden /> Verified on snow
                            </span>
                          )}
                          {p.visibility !== "public" && (
                            <span className="chip text-xs">
                              <Lock size={10} aria-hidden /> {p.visibility === "friends" ? "Crew" : "Private"}
                            </span>
                          )}
                          <span className="num ml-auto text-xs text-ink-faint" suppressHydrationWarning>
                            {hoursLeft(p.expiresAt)}
                          </span>
                        </div>
                        {p.notes && <p className="text-xs text-ink-soft">{p.notes}</p>}
                        <div className="flex items-baseline justify-between gap-2 text-xs text-ink-faint">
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
                          <span className="chip text-xs">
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
                      <div className="flex items-baseline justify-between gap-2 text-xs text-ink-faint">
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
                        <span className="chip text-xs!">
                          <Lock size={9} aria-hidden /> {p.visibility}
                        </span>
                      )}
                    </div>
                    <div className="num text-xs text-ink-soft">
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
