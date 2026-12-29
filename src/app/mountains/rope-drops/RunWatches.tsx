"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { Difficulty, SectionTitle } from "@/components/ui";
import { prettyDate } from "@/lib/format";
import { WATCH_DEPTH_IN } from "@/lib/ropeCallsShared";
import type { WatchView } from "@/lib/runWatches";
import { answerWatchAction, unwatchRunAction, watchRunAction } from "../../actions";

interface WatchableMountain {
  slug: string;
  name: string;
  runs: { name: string; difficulty: string | null }[];
}

/** Runs where nobody publishes a status: we watch the weather, and they tell us how it went. */
export function RunWatches({ watches, mountains, signedIn }: { watches: WatchView[]; mountains: WatchableMountain[]; signedIn: boolean }) {
  return (
    <section>
      <SectionTitle>Runs you&apos;re watching</SectionTitle>
      <div className="card divide-y divide-line overflow-hidden">
        {watches.map((w) => (
          <Watch key={w.id} watch={w} />
        ))}
        {signedIn ? (
          <div className="space-y-3 px-4 py-3.5">
            {!watches.length && <p className="text-sm text-ink-soft">Pick a run that&apos;s often closed, like Daly Chute 5. We&apos;ll tell you the evening before when the snow and wind look right for it to open.</p>}
            <WatchForm mountains={mountains} />
          </div>
        ) : (
          <p className="px-4 py-3.5 text-sm text-ink-soft">
            <Link href="/login?next=%2Fmountains%2Frope-drops" className="font-medium text-accent hover:underline">
              Sign in
            </Link>{" "}
            to watch a run and hear when it looks ready to open.
          </p>
        )}
      </div>
    </section>
  );
}

function record(w: WatchView): string | null {
  if (!w.said) return null;
  const known = w.opened + w.stayedShut;
  return `We've said it looked ready ${w.said === 1 ? "once" : `${w.said} times`}${known ? `, and it opened ${w.opened} of the ${known} we know about` : ""}.`;
}

function Watch({ watch: w }: { watch: WatchView }) {
  const [busy, start] = useTransition();
  return (
    <div className="flex items-start gap-4 px-4 py-3.5">
      <div className="min-w-0 flex-1 space-y-1">
        <p className="flex flex-wrap items-center gap-x-2 text-[15px]">
          <Difficulty level={w.difficulty} size={10} />
          <span className="font-semibold">{w.run}</span>
          <span className="text-sm text-ink-soft">{w.mountainName}</span>
        </p>
        <p className="text-sm text-ink-soft">
          {w.why == null ? "No forecast right now." : w.why.length ? `Not tomorrow: ${w.why.join(". ")}.` : <span className="font-medium text-good">Looks ready for tomorrow.</span>}
        </p>
        {record(w) && <p className="text-sm text-ink-soft">{record(w)}</p>}
        {w.ask.map((a) => (
          <p key={a.id} className="flex flex-wrap items-center gap-2 pt-1 text-sm">
            Did it open {prettyDate(a.date, { weekday: "long", month: "short", day: "numeric" })}?
            <button type="button" disabled={busy} className="btn-ghost" onClick={() => start(() => answerWatchAction(a.id, true))}>
              Yes
            </button>
            <button type="button" disabled={busy} className="btn-ghost" onClick={() => start(() => answerWatchAction(a.id, false))}>
              No
            </button>
          </p>
        ))}
      </div>
      <button
        type="button"
        disabled={busy}
        onClick={() => {
          if (!w.said || confirm(`Stop watching ${w.run}? Its record goes too.`)) start(() => unwatchRunAction(w.id));
        }}
        className="tap text-sm text-ink-soft underline hover:text-ink disabled:opacity-60"
        aria-label={`Stop watching ${w.run}`}
      >
        Stop
      </button>
    </div>
  );
}

function WatchForm({ mountains }: { mountains: WatchableMountain[] }) {
  const [open, setOpen] = useState(false);
  const [slug, setSlug] = useState(mountains[0]?.slug ?? "");
  const [run, setRun] = useState("");
  const [depth, setDepth] = useState(String(WATCH_DEPTH_IN));
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  if (!open)
    return (
      <button type="button" className="btn-ghost" onClick={() => setOpen(true)}>
        Watch a run
      </button>
    );
  const runs = mountains.find((m) => m.slug === slug)?.runs ?? [];
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const res = await watchRunAction(slug, run.trim(), Number(depth));
          if ("error" in res) return setError(res.error);
          setError(null);
          setRun("");
          setOpen(false);
        });
      }}
    >
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="space-y-1 text-sm">
          <span className="label block">Mountain</span>
          <select aria-label="Mountain" value={slug} onChange={(e) => setSlug(e.target.value)} className="input w-full">
            {mountains.map((m) => (
              <option key={m.slug} value={m.slug}>
                {m.name}
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-1 text-sm">
          <span className="label block">Run</span>
          <input value={run} onChange={(e) => setRun(e.target.value)} list="watchable-runs" required autoComplete="off" placeholder="Daly Chute 5" className="input w-full" />
          <datalist id="watchable-runs">
            {runs.map((r) => (
              <option key={r.name} value={r.name} />
            ))}
          </datalist>
        </label>
        <label className="space-y-1 text-sm">
          <span className="label block">Snow it needs nearby, inches</span>
          <input value={depth} onChange={(e) => setDepth(e.target.value)} type="number" inputMode="numeric" min={1} max={300} required className="input w-full" />
        </label>
      </div>
      <div className="flex gap-2">
        <button type="submit" disabled={busy} className="btn-primary">
          Watch
        </button>
        <button type="button" className="btn-ghost" onClick={() => setOpen(false)}>
          Cancel
        </button>
      </div>
      <p role={error ? "alert" : undefined} className={`text-xs ${error ? "text-bad" : "text-ink-soft"}`}>
        {error ?? `Snow depth is read at the nearest measuring station, not on the run. ${WATCH_DEPTH_IN}″ is a guess for the Daly Chutes, so change it if you know better.`}
      </p>
    </form>
  );
}
