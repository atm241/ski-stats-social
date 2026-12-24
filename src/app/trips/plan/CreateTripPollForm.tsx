"use client";

import { Check, Compass, Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";

export function CreateTripPollForm({ mountains }: { mountains: { slug: string; name: string }[] }) {
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [targetDates, setTargetDates] = useState("Feb 2027 (Presidents' Day)");
  const [passFilter, setPassFilter] = useState("any");
  const [notes, setNotes] = useState("");
  const [selected, setSelected] = useState<string[]>(["park-city", "snowbird-alta", "jackson-hole"].filter((s) => mountains.some((m) => m.slug === s)));
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const toggle = (slug: string) => {
    setSelected((prev) => (prev.includes(slug) ? prev.filter((x) => x !== slug) : prev.length < 6 ? [...prev, slug] : prev));
  };

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim() || selected.length < 2) return;
    setBusy(true);
    setError(null);
    const res = await fetch("/api/trip-polls", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: title.trim(), targetDates: targetDates.trim() || null, passFilter, notes: notes.trim() || null, mountains: selected }),
    });
    setBusy(false);
    if (!res.ok) {
      const d = (await res.json().catch(() => ({}))) as { error?: string };
      setError(d.error ?? "Couldn't create crew poll.");
      return;
    }
    const { poll } = (await res.json()) as { poll: { code: string } };
    router.push(`/trips/plan/${poll.code}`);
  }

  const q = query.trim().toLowerCase();
  const shown = mountains.filter((m) => !q || m.name.toLowerCase().includes(q));

  return (
    <form onSubmit={onSubmit} className="card space-y-5 p-5 text-sm">
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="space-y-1 sm:col-span-2">
          <span className="text-xs text-ink-soft">Trip title *</span>
          <input
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g. 2027 Boys/Girls Utah Pow Trip"
            maxLength={80}
            className="w-full rounded-lg border border-line bg-raised px-3 py-2"
          />
        </label>
        <label className="space-y-1">
          <span className="text-xs text-ink-soft">Pass preference</span>
          <select value={passFilter} onChange={(e) => setPassFilter(e.target.value)} className="w-full rounded-lg border border-line bg-raised px-3 py-2">
            <option value="any">Any pass</option>
            <option value="ikon">Ikon Pass</option>
            <option value="epic">Epic Pass</option>
            <option value="indy">Indy / Independent</option>
          </select>
        </label>
        <label className="space-y-1">
          <span className="text-xs text-ink-soft">Target dates</span>
          <input value={targetDates} onChange={(e) => setTargetDates(e.target.value)} maxLength={60} className="w-full rounded-lg border border-line bg-raised px-3 py-2" />
        </label>
        <label className="space-y-1 sm:col-span-2">
          <span className="text-xs text-ink-soft">Crew notes (budget, flights, lodging)</span>
          <input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Direct flights into SLC or DEN, ski-in Airbnb preferred…" maxLength={300} className="w-full rounded-lg border border-line bg-raised px-3 py-2" />
        </label>
      </div>

      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-medium text-ink-soft">Pick 2–6 candidate 3D mountains ({selected.length}/6 selected)</span>
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter mountains…"
            className="w-48 rounded-lg border border-line bg-raised px-2.5 py-1 text-xs"
          />
        </div>
        <div className="grid max-h-56 grid-cols-2 gap-1.5 overflow-y-auto rounded-xl border border-line bg-bg/50 p-2 sm:grid-cols-3">
          {shown.map((m) => {
            const on = selected.includes(m.slug);
            return (
              <button
                key={m.slug}
                type="button"
                onClick={() => toggle(m.slug)}
                className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-left text-xs pointer-coarse:min-h-11 transition-colors ${
                  on ? "border-accent/60 bg-accent/15 text-accent" : "border-line bg-surface text-ink-soft hover:text-ink"
                }`}
              >
                {on ? <Check size={12} className="shrink-0" aria-hidden /> : <Plus size={12} className="shrink-0 opacity-50" aria-hidden />}
                <span className="truncate">{m.name}</span>
              </button>
            );
          })}
        </div>
      </div>

      {error && <p className="text-sm text-bad">{error}</p>}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs text-ink-faint">
          {selected.length < 2 ? "Select at least 2 mountains to create a poll." : `${selected.length} mountains ready for 3D crew voting.`}
        </span>
        <button type="submit" disabled={busy || selected.length < 2} className="btn-primary">
          <Compass size={14} aria-hidden /> {busy ? "Creating poll…" : "Create poll"}
        </button>
      </div>
    </form>
  );
}
