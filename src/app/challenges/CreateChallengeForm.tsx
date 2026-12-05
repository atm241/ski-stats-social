"use client";

import { Trophy } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { CHALLENGE_METRICS, type ChallengeMetric } from "@/lib/challengesShared";

export function CreateChallengeForm({
  mountains,
  defaultSeason,
}: {
  mountains: { slug: string; name: string }[];
  defaultSeason: string;
}) {
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [metric, setMetric] = useState<ChallengeMetric>("vertical");
  const [target, setTarget] = useState(String(CHALLENGE_METRICS.vertical.defaultTarget));
  const [seasonKey, setSeasonKey] = useState(defaultSeason);
  const [mountainSlug, setMountainSlug] = useState("");
  const [visibility, setVisibility] = useState<"public" | "friends">("public");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function onChangeMetric(next: ChallengeMetric) {
    setMetric(next);
    setTarget(String(CHALLENGE_METRICS[next].defaultTarget));
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;
    setBusy(true);
    setError(null);
    const res = await fetch("/api/challenges", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: title.trim(),
        description: description.trim() || null,
        metric,
        target: Number(target),
        seasonKey,
        mountainSlug: mountainSlug || null,
        visibility,
      }),
    });
    setBusy(false);
    if (!res.ok) {
      const d = (await res.json().catch(() => ({}))) as { error?: string };
      setError(d.error ?? "Couldn't create challenge.");
      return;
    }
    const { challenge } = (await res.json()) as { challenge: { code: string } };
    router.push(`/challenges/${challenge.code}`);
  }

  const cfg = CHALLENGE_METRICS[metric];

  return (
    <form onSubmit={onSubmit} className="card space-y-4 p-5 text-sm">
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="space-y-1 sm:col-span-2">
          <span className="text-xs text-ink-soft">Challenge title *</span>
          <input
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g. 2026/27 100K Vertical Club"
            maxLength={80}
            className="w-full rounded-lg border border-line bg-raised px-3 py-2"
          />
        </label>
        <label className="space-y-1">
          <span className="text-xs text-ink-soft">Visibility</span>
          <select value={visibility} onChange={(e) => setVisibility(e.target.value as "public" | "friends")} className="w-full rounded-lg border border-line bg-raised px-3 py-2">
            <option value="public">Public club</option>
            <option value="friends">Crew only (friends)</option>
          </select>
        </label>
        <label className="space-y-1">
          <span className="text-xs text-ink-soft">Goal metric</span>
          <select value={metric} onChange={(e) => onChangeMetric(e.target.value as ChallengeMetric)} className="w-full rounded-lg border border-line bg-raised px-3 py-2">
            {(Object.keys(CHALLENGE_METRICS) as ChallengeMetric[]).map((k) => (
              <option key={k} value={k}>
                {CHALLENGE_METRICS[k].label}
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-1">
          <span className="text-xs text-ink-soft">Target ({cfg.unit})</span>
          <input
            type="number"
            required
            min={cfg.min}
            max={cfg.max}
            value={target}
            onChange={(e) => setTarget(e.target.value)}
            className="num w-full rounded-lg border border-line bg-raised px-3 py-2"
          />
        </label>
        <label className="space-y-1">
          <span className="text-xs text-ink-soft">Season</span>
          <input
            value={seasonKey}
            onChange={(e) => setSeasonKey(e.target.value)}
            pattern="\d{4}-\d{2}"
            placeholder="2025-26"
            className="num w-full rounded-lg border border-line bg-raised px-3 py-2"
          />
        </label>
        <label className="space-y-1">
          <span className="text-xs text-ink-soft">Mountain scope</span>
          <select value={mountainSlug} onChange={(e) => setMountainSlug(e.target.value)} className="w-full rounded-lg border border-line bg-raised px-3 py-2">
            <option value="">All resorts &amp; backcountry</option>
            {mountains.map((m) => (
              <option key={m.slug} value={m.slug}>
                {m.name}
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-1 sm:col-span-2">
          <span className="text-xs text-ink-soft">Description / stakes (optional)</span>
          <input
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Last person to hit 100K buys après pitcher…"
            maxLength={260}
            className="w-full rounded-lg border border-line bg-raised px-3 py-2"
          />
        </label>
      </div>

      {error && <p className="text-sm text-bad">{error}</p>}

      <div className="flex justify-end">
        <button type="submit" disabled={busy} className="btn-primary">
          <Trophy size={14} aria-hidden /> {busy ? "Creating…" : "Launch Crew Challenge"}
        </button>
      </div>
    </form>
  );
}
