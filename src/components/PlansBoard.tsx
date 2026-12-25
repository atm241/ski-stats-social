"use client";

import Link from "next/link";
import { useMemo, useState, useSyncExternalStore } from "react";
import { Avatar } from "@/components/Avatar";
import { SectionTitle } from "@/components/ui";
import type { ApiSkiPlans, ApiUser } from "@/lib/apiTypes";
import { goingText, localToday, nextWeekendDay, planDates, planDayLabel, plansByDay, planSnow } from "@/lib/skiPlansShared";

const never = () => () => {};
/** Today on this device; the server's guess until the page is interactive. */
export const useToday = (serverToday: string) => useSyncExternalStore(never, () => localToday(), () => serverToday);

export function Faces({ people, size = 26 }: { people: ApiUser[]; size?: number }) {
  return (
    <span className="flex shrink-0 -space-x-1.5" aria-hidden>
      {people.slice(0, 4).map((u) => (
        <Avatar key={u.username} user={u} size={size} />
      ))}
    </span>
  );
}

/** Mark the days you're skiing, and see where your friends will be. */
export function PlansBoard({ initial, mountain }: { initial: ApiSkiPlans; mountain?: string }) {
  const today = useToday(initial.today);
  const [data, setData] = useState(initial);
  const [picked, setPicked] = useState<string | null>(null);
  const [slug, setSlug] = useState(mountain ?? initial.usual[0] ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const days = useMemo(() => plansByDay(data, today), [data, today]);
  const date = picked ?? nextWeekendDay(today);
  const chosen = data.mountains.find((m) => m.slug === slug);
  const usual = data.usual.flatMap((s) => data.mountains.find((m) => m.slug === s) ?? []);
  const mineThen = data.plans.find((p) => p.mine && p.date === date);
  const already = mineThen?.mountain === slug;
  const snow = chosen && planSnow(chosen.snow, date, today);
  const nameOf = (s: string) => data.mountains.find((m) => m.slug === s)?.name ?? s;

  async function send(method: "POST" | "DELETE", body: { date: string; mountain?: string }) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/plans", { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const json = (await res.json()) as ApiSkiPlans & { error?: string };
      if (res.ok) setData(json);
      else setError(json.error ?? "That didn't save. Try again.");
    } catch {
      setError("That didn't save. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-8">
      <form
        className="card space-y-4 p-5"
        onSubmit={(e) => {
          e.preventDefault();
          if (slug) void send("POST", { date, mountain: slug });
        }}
      >
        <div className="grid gap-3 sm:grid-cols-[11rem_1fr_auto] sm:items-end">
          <label className="space-y-1">
            <span className="label">Day</span>
            <select value={date} onChange={(e) => setPicked(e.target.value)} className="input">
              {planDates(today).map((d) => (
                <option key={d} value={d}>
                  {planDayLabel(d, today)}
                </option>
              ))}
            </select>
          </label>
          <label className="min-w-0 space-y-1">
            <span className="label">Mountain</span>
            <select value={slug} onChange={(e) => setSlug(e.target.value)} className="input" required>
              <option value="" disabled>
                Pick a mountain
              </option>
              {usual.length > 0 && (
                <optgroup label="You ski most">
                  {usual.map((m) => (
                    <option key={m.slug} value={m.slug}>
                      {m.name}
                    </option>
                  ))}
                </optgroup>
              )}
              <optgroup label={usual.length ? "Everywhere else" : "Mountains"}>
                {data.mountains
                  .filter((m) => !data.usual.includes(m.slug))
                  .map((m) => (
                    <option key={m.slug} value={m.slug}>
                      {m.name}
                    </option>
                  ))}
              </optgroup>
            </select>
          </label>
          <button className="btn-primary" disabled={busy || !slug || already}>
            {already ? "You’re going" : "I’m going"}
          </button>
        </div>
        <p className="text-sm text-ink-soft">
          {chosen && (snow ? <span className="text-ink">{snow}. </span> : "No snow forecast for that day yet. ")}
          {mineThen && !already && chosen ? `This replaces ${nameOf(mineThen.mountain)} that day.` : "Only your friends can see it."}
        </p>
        {error && (
          <p role="alert" className="text-sm text-bad">
            {error}
          </p>
        )}
      </form>

      {days.map((day) => (
        <section key={day.date}>
          <SectionTitle>{planDayLabel(day.date, today)}</SectionTitle>
          <ul className="card divide-y divide-line overflow-hidden">
            {day.places.map((p) => (
              <li key={p.slug} className="flex items-center gap-3 px-4 py-3">
                <Faces people={p.people} size={30} />
                <div className="min-w-0 flex-1">
                  <Link href={`/mountains/${p.slug}`} className="font-medium hover:text-accent">
                    {p.name}
                  </Link>
                  <div className="text-sm text-ink-soft">{goingText(p)}</div>
                  {p.snow && <div className="text-xs text-ink-soft">{p.snow}</div>}
                </div>
                {p.mine ? (
                  <button type="button" className="btn-ghost shrink-0" disabled={busy} onClick={() => void send("DELETE", { date: day.date })} aria-label={`Not going to ${p.name}, ${planDayLabel(day.date, today)}`}>
                    Not going
                  </button>
                ) : (
                  <button type="button" className="btn-ghost shrink-0" disabled={busy} onClick={() => void send("POST", { date: day.date, mountain: p.slug })} aria-label={`Join at ${p.name}, ${planDayLabel(day.date, today)}`}>
                    Join
                  </button>
                )}
              </li>
            ))}
          </ul>
        </section>
      ))}

      {days.length === 0 && <p className="text-sm text-ink-soft">{data.friends ? "Nobody has marked a day yet. Be the first." : "Your friends’ days show up here once you’ve added some friends."}</p>}
      <p className="text-sm text-ink-soft">
        {data.friends === 0 && (
          <>
            <Link href="/people" className="text-accent hover:text-accent-strong">
              Find friends
            </Link>
            {" · "}
          </>
        )}
        Can&apos;t agree on where to go?{" "}
        <Link href="/trips/plan" className="text-accent hover:text-accent-strong">
          Start a trip vote
        </Link>
      </p>
    </div>
  );
}
