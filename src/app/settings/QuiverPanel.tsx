"use client";

import { AlertTriangle, Check, ExternalLink, Plus, Sparkles, Star, Trash2, Wrench } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { gearLinksFor } from "@/lib/affiliates";
import { feet } from "@/lib/format";
import {
  GEAR_KIND_LABEL,
  GEAR_KINDS,
  MAINTENANCE_KINDS,
  MAINTENANCE_LABEL,
  WAX_DAYS_THRESHOLD,
  WAX_VERT_THRESHOLD_M,
  type GearItemView,
  type GearKind,
  type MaintenanceKind,
} from "@/lib/quiverShared";

const todayIso = () => new Date().toISOString().slice(0, 10);

export function QuiverPanel({ items }: { items: GearItemView[] }) {
  const router = useRouter();
  const [adding, setAdding] = useState(items.length === 0);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Add form state
  const [name, setName] = useState("");
  const [kind, setKind] = useState<GearKind>("ski");
  const [brand, setBrand] = useState("");
  const [lengthCm, setLengthCm] = useState("");
  const [waistMm, setWaistMm] = useState("");
  const [din, setDin] = useState("");
  const [bslMm, setBslMm] = useState("");
  const [productUrl, setProductUrl] = useState("");
  const [isDefault, setIsDefault] = useState(items.length === 0);

  // Inline log form state
  const [logGearId, setLogGearId] = useState<string | null>(null);
  const [logKind, setLogKind] = useState<MaintenanceKind>("wax");
  const [logDate, setLogDate] = useState(todayIso);
  const [logNotes, setLogNotes] = useState("");

  async function onCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    setBusy("create");
    setError(null);
    const res = await fetch("/api/gear", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: name.trim(),
        kind,
        brand: brand.trim() || null,
        lengthCm: lengthCm ? Number(lengthCm) : null,
        waistMm: waistMm ? Number(waistMm) : null,
        din: din ? Number(din) : null,
        bslMm: bslMm ? Number(bslMm) : null,
        productUrl: productUrl.trim() || null,
        isDefault,
      }),
    });
    setBusy(null);
    if (!res.ok) {
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      setError(data.error ?? "Couldn't add gear.");
      return;
    }
    setName("");
    setBrand("");
    setLengthCm("");
    setWaistMm("");
    setDin("");
    setBslMm("");
    setProductUrl("");
    setIsDefault(false);
    setAdding(false);
    router.refresh();
  }

  async function patchGear(id: string, body: Record<string, unknown>) {
    setBusy(id);
    setError(null);
    const res = await fetch(`/api/gear/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    setBusy(null);
    if (!res.ok) setError("Couldn't update gear.");
    else router.refresh();
  }

  async function removeGear(id: string) {
    setBusy(id);
    setError(null);
    const res = await fetch(`/api/gear/${id}`, { method: "DELETE" });
    setBusy(null);
    if (!res.ok) setError("Couldn't remove gear.");
    else router.refresh();
  }

  async function onAddLog(e: React.FormEvent, gearId: string) {
    e.preventDefault();
    setBusy(`log-${gearId}`);
    setError(null);
    const res = await fetch(`/api/gear/${gearId}/logs`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: logKind, date: logDate, notes: logNotes.trim() || null }),
    });
    setBusy(null);
    if (!res.ok) {
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      setError(data.error ?? "Couldn't save maintenance log.");
      return;
    }
    setLogGearId(null);
    setLogNotes("");
    router.refresh();
  }

  return (
    <div className="space-y-4">
      {error && <p className="rounded-lg border border-bad/30 bg-bad/10 px-3 py-2 text-sm text-bad">{error}</p>}

      {items.length > 0 && (
        <ul className="space-y-3">
          {items.map((g) => {
            const pctVert = Math.min(100, Math.round((g.verticalSinceWaxM / WAX_VERT_THRESHOLD_M) * 100));
            const pctDays = Math.min(100, Math.round((g.daysSinceWax / WAX_DAYS_THRESHOLD) * 100));
            const wearPct = Math.max(pctVert, pctDays);
            const specs = [
              g.brand,
              GEAR_KIND_LABEL[g.kind],
              g.lengthCm ? `${g.lengthCm} cm` : null,
              g.waistMm ? `${g.waistMm} mm waist` : null,
              g.din ? `DIN ${g.din}` : null,
              g.bslMm ? `BSL ${g.bslMm} mm` : null,
            ].filter(Boolean);

            return (
              <li key={g.id} className={`card space-y-3 p-4 ${g.retired ? "opacity-65" : ""}`}>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold">{g.name}</span>
                      {g.isDefault && (
                        <span className="inline-flex items-center gap-1 rounded-md border border-accent/30 bg-accent/10 px-2 py-0.5 text-xs font-medium text-accent">
                          <Star size={11} fill="currentColor" aria-hidden /> Default
                        </span>
                      )}
                      {g.retired && <span className="chip text-xs">Retired</span>}
                      {g.needsWax && (
                        <span className="inline-flex items-center gap-1 rounded-md border border-warn/30 bg-warn/10 px-2 py-0.5 text-xs font-medium text-warn">
                          <AlertTriangle size={11} aria-hidden /> Time for a wax
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 text-xs text-ink-soft">{specs.join(" · ")}</p>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 text-xs">
                    {!g.retired && (
                      <button
                        type="button"
                        onClick={() => {
                          setLogGearId(logGearId === g.id ? null : g.id);
                          setLogDate(todayIso());
                        }}
                        className="btn-ghost px-2.5 py-1 text-xs"
                      >
                        <Wrench size={12} aria-hidden /> Log wax / tune
                      </button>
                    )}
                    {!g.isDefault && !g.retired && (
                      <button type="button" disabled={busy === g.id} onClick={() => patchGear(g.id, { isDefault: true })} className="btn-ghost px-2.5 py-1 text-xs">
                        Set default
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={busy === g.id}
                      onClick={() => patchGear(g.id, { retired: !g.retired })}
                      className="btn-ghost px-2.5 py-1 text-xs"
                    >
                      {g.retired ? "Unretire" : "Retire"}
                    </button>
                    <button
                      type="button"
                      disabled={busy === g.id}
                      onClick={() => removeGear(g.id)}
                      aria-label={`Delete ${g.name}`}
                      className="rounded-lg p-1.5 text-ink-faint hover:bg-bad/10 hover:text-bad"
                    >
                      <Trash2 size={13} aria-hidden />
                    </button>
                  </div>
                </div>

                {/* Wear meter */}
                <div className="space-y-1.5 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-ink-soft">
                    <span className="num">
                      Since last wax: <strong className="text-ink">{feet(g.verticalSinceWaxM)} ft</strong> · <strong className="text-ink">{g.daysSinceWax}d</strong>
                      {g.lastWaxDate ? ` (since ${g.lastWaxDate})` : " (no wax logged yet)"}
                    </span>
                    <span className="num text-ink-faint">
                      Lifetime: {g.totalDays}d · {feet(g.totalVerticalM)} ft
                    </span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-raised">
                    <div
                      className={`h-full rounded-full transition-all ${g.needsWax ? "bg-warn" : "bg-accent"}`}
                      style={{ width: `${Math.max(4, wearPct)}%` }}
                    />
                  </div>
                </div>

                {/* Inline maintenance logger */}
                {logGearId === g.id && (
                  <form onSubmit={(e) => onAddLog(e, g.id)} className="card-raised grid gap-2 p-3 text-sm sm:grid-cols-4">
                    <select
                      value={logKind}
                      onChange={(e) => setLogKind(e.target.value as MaintenanceKind)}
                      className="rounded-lg border border-line bg-bg px-2.5 py-1.5 text-sm"
                    >
                      {MAINTENANCE_KINDS.map((k) => (
                        <option key={k} value={k}>
                          {MAINTENANCE_LABEL[k]}
                        </option>
                      ))}
                    </select>
                    <input
                      type="date"
                      value={logDate}
                      onChange={(e) => setLogDate(e.target.value)}
                      required
                      className="num rounded-lg border border-line bg-bg px-2.5 py-1.5 text-sm"
                    />
                    <input
                      type="text"
                      value={logNotes}
                      onChange={(e) => setLogNotes(e.target.value)}
                      placeholder="Temp wax / shop notes"
                      maxLength={200}
                      className="rounded-lg border border-line bg-bg px-2.5 py-1.5 text-sm"
                    />
                    <button type="submit" disabled={busy === `log-${g.id}`} className="btn-primary justify-center py-1.5 text-sm">
                      <Check size={14} aria-hidden /> Save log
                    </button>
                  </form>
                )}

                {g.logs.length > 0 && (
                  <ul className="flex flex-wrap gap-2 border-t border-line pt-2.5 text-xs text-ink-soft">
                    {g.logs.slice(0, 4).map((l) => (
                      <li key={l.id} className="chip num">
                        <Sparkles size={10} className="text-accent" aria-hidden />
                        {MAINTENANCE_LABEL[l.kind]} · {l.date}
                        {l.notes ? ` — ${l.notes}` : ""}
                      </li>
                    ))}
                  </ul>
                )}

                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-line pt-2.5 text-xs text-ink-faint">
                  <span>Shop / compare:</span>
                  {gearLinksFor(g).map((link) => (
                    <a
                      key={link.id}
                      href={link.href}
                      target="_blank"
                      rel="sponsored noopener noreferrer"
                      className="inline-flex items-center gap-1 text-ink-soft transition-colors hover:text-accent"
                    >
                      {link.label}
                      <ExternalLink size={10} aria-hidden />
                    </a>
                  ))}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {adding ? (
        <form onSubmit={onCreate} className="card space-y-4 p-5 text-sm">
          <div className="flex items-center justify-between">
            <h3 className="font-semibold">Add skis or snowboard</h3>
            {items.length > 0 && (
              <button type="button" onClick={() => setAdding(false)} className="text-xs text-ink-soft hover:text-ink">
                Cancel
              </button>
            )}
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="space-y-1 sm:col-span-2">
              <span className="text-xs text-ink-soft">Model name *</span>
              <input
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Enforcer 100 / Burton Custom"
                maxLength={80}
                className="w-full rounded-lg border border-line bg-raised px-3 py-2"
              />
            </label>
            <label className="space-y-1">
              <span className="text-xs text-ink-soft">Type</span>
              <select value={kind} onChange={(e) => setKind(e.target.value as GearKind)} className="w-full rounded-lg border border-line bg-raised px-3 py-2">
                {GEAR_KINDS.map((k) => (
                  <option key={k} value={k}>
                    {GEAR_KIND_LABEL[k]}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-xs text-ink-soft">Brand</span>
              <input value={brand} onChange={(e) => setBrand(e.target.value)} placeholder="Nordica" maxLength={60} className="w-full rounded-lg border border-line bg-raised px-3 py-2" />
            </label>
            <label className="space-y-1">
              <span className="text-xs text-ink-soft">Length (cm)</span>
              <input type="number" min={80} max={230} value={lengthCm} onChange={(e) => setLengthCm(e.target.value)} placeholder="184" className="num w-full rounded-lg border border-line bg-raised px-3 py-2" />
            </label>
            <label className="space-y-1">
              <span className="text-xs text-ink-soft">Waist (mm)</span>
              <input type="number" min={50} max={320} value={waistMm} onChange={(e) => setWaistMm(e.target.value)} placeholder="100" className="num w-full rounded-lg border border-line bg-raised px-3 py-2" />
            </label>
            <label className="space-y-1">
              <span className="text-xs text-ink-soft">Binding DIN</span>
              <input type="number" step="0.5" min={0.5} max={20} value={din} onChange={(e) => setDin(e.target.value)} placeholder="9.5" className="num w-full rounded-lg border border-line bg-raised px-3 py-2" />
            </label>
            <label className="space-y-1">
              <span className="text-xs text-ink-soft">Boot sole length (mm)</span>
              <input type="number" min={200} max={380} value={bslMm} onChange={(e) => setBslMm(e.target.value)} placeholder="315" className="num w-full rounded-lg border border-line bg-raised px-3 py-2" />
            </label>
            <label className="space-y-1 sm:col-span-2">
              <span className="text-xs text-ink-soft">Product link (optional)</span>
              <input
                type="url"
                value={productUrl}
                onChange={(e) => setProductUrl(e.target.value)}
                placeholder="https://www.evo.com/..."
                maxLength={300}
                className="w-full rounded-lg border border-line bg-raised px-3 py-2"
              />
            </label>
            <label className="flex items-center gap-2 pt-5 text-xs text-ink-soft">
              <input type="checkbox" checked={isDefault} onChange={(e) => setIsDefault(e.target.checked)} className="rounded border-line" />
              Auto-assign to new ski days
            </label>
          </div>
          <div className="flex justify-end">
            <button type="submit" disabled={busy === "create" || !name.trim()} className="btn-primary">
              <Plus size={14} aria-hidden /> Add to quiver
            </button>
          </div>
        </form>
      ) : (
        <button type="button" onClick={() => setAdding(true)} className="btn-ghost text-sm">
          <Plus size={14} aria-hidden /> Add ski or snowboard
        </button>
      )}
      {items.length > 0 && (
        <p className="text-[11px] text-ink-faint">
          Optional gear links help keep Gapr free and ad-free. Some retailer links may earn Gapr a small commission at no extra cost to you.
        </p>
      )}
    </div>
  );
}
