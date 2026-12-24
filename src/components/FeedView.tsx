"use client";

import { Upload } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { FeedHeroCard, type FeedDayItem } from "@/components/FeedHeroCard";

type FeedFilter = "all" | "resort" | "backcountry";

export function FeedView({
  days,
  everyone,
  signedIn,
  viewerId,
}: {
  days: FeedDayItem[];
  everyone: boolean;
  signedIn: boolean;
  viewerId: string | null;
}) {
  const [filter, setFilter] = useState<FeedFilter>("all");

  const counts = useMemo(() => {
    let resort = 0;
    let backcountry = 0;
    for (const d of days) {
      if (d.kind === "resort" || d.kind === "mixed") resort++;
      if (d.kind === "backcountry" || d.kind === "mixed") backcountry++;
    }
    return { all: days.length, resort, backcountry };
  }, [days]);

  const filtered = useMemo(() => {
    if (filter === "all") return days;
    if (filter === "resort") return days.filter((d) => d.kind === "resort" || d.kind === "mixed");
    return days.filter((d) => d.kind === "backcountry" || d.kind === "mixed");
  }, [days, filter]);

  const filters: { id: FeedFilter; label: string; count: number }[] = [
    { id: "all", label: "All", count: counts.all },
    { id: "resort", label: "Resort", count: counts.resort },
    { id: "backcountry", label: "Backcountry", count: counts.backcountry },
  ];

  const Title = signedIn ? "h1" : "h2"; // signed out, the page opens with its own headline

  return (
    <section className="flex flex-col gap-4">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
        <div className="flex items-baseline gap-2.5">
          <Title className={`tracking-tight text-ink ${signedIn ? "text-3xl font-bold" : "text-xl font-semibold"}`}>{everyone ? "Recent days" : "Crew feed"}</Title>
          <span className="num text-xs text-ink-soft">
            {days.length} {days.length === 1 ? "day" : "days"}
          </span>
        </div>

        <div className="inline-flex w-fit items-center rounded-lg border border-line bg-surface p-0.5" role="group" aria-label="Filter ski days">
          {filters.map((f) => {
            const active = filter === f.id;
            return (
              <button
                key={f.id}
                type="button"
                aria-pressed={active}
                onClick={() => setFilter(f.id)}
                className={`tap inline-flex items-center gap-1.5 rounded-md px-3 py-1 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none ${
                  active ? "bg-raised text-ink" : "text-ink-soft hover:text-ink"
                }`}
              >
                <span>{f.label}</span>
                {f.id !== "all" && f.count > 0 && <span className="num text-xs text-ink-faint">{f.count}</span>}
              </button>
            );
          })}
        </div>
      </div>

      {filtered.length > 0 ? (
        <div className="flex flex-col gap-4">
          {filtered.map((day) => (
            <FeedHeroCard key={day.id} day={day} viewerId={viewerId} />
          ))}
        </div>
      ) : days.length === 0 ? (
        <div className="card flex flex-col items-center gap-3 p-10 text-center">
          <p className="text-sm text-ink-soft">No ski days logged yet.</p>
          <Link href={signedIn ? "/upload" : "/login"} className="btn-primary">
            <Upload size={14} aria-hidden />
            {signedIn ? "Upload a day" : "Sign in to upload"}
          </Link>
        </div>
      ) : (
        <div className="card flex flex-col items-center gap-3 p-8 text-center">
          <p className="text-sm text-ink-soft">No recent days match this filter.</p>
          <button type="button" onClick={() => setFilter("all")} className="btn-ghost text-xs!">
            Show all recent days
          </button>
        </div>
      )}

      {signedIn && everyone && (
        <p className="text-xs text-ink-faint">Follow skiers from their profile to turn this into your crew feed.</p>
      )}
    </section>
  );
}
