"use client";

import { Flame, Footprints, Mountain, Upload } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { FeedHeroCard, type FeedDayItem } from "@/components/FeedHeroCard";
import { toFeet } from "@/lib/format";

type FeedFilter = "all" | "resort" | "backcountry" | "bigvert";

const BIG_VERT_FT = 15_000;

export function FeedView({
  days,
  everyone,
  signedIn,
  viewerId,
  seasonLabelText,
}: {
  days: FeedDayItem[];
  everyone: boolean;
  signedIn: boolean;
  viewerId: string | null;
  seasonLabelText: string;
}) {
  const [filter, setFilter] = useState<FeedFilter>("all");

  const counts = useMemo(() => {
    let resort = 0;
    let backcountry = 0;
    let bigvert = 0;
    for (const d of days) {
      if (d.kind === "resort" || d.kind === "mixed") resort++;
      if (d.kind === "backcountry" || d.kind === "mixed") backcountry++;
      if (toFeet(d.verticalM) >= BIG_VERT_FT) bigvert++;
    }
    return { all: days.length, resort, backcountry, bigvert };
  }, [days]);

  const filtered = useMemo(() => {
    if (filter === "all") return days;
    if (filter === "resort") return days.filter((d) => d.kind === "resort" || d.kind === "mixed");
    if (filter === "backcountry") return days.filter((d) => d.kind === "backcountry" || d.kind === "mixed");
    return days.filter((d) => toFeet(d.verticalM) >= BIG_VERT_FT);
  }, [days, filter]);

  const chips: { id: FeedFilter; label: string; count: number; icon?: "bigvert" | "resort" | "bc" }[] = [
    { id: "all", label: "All", count: counts.all },
    { id: "resort", label: "Resort", count: counts.resort, icon: "resort" },
    { id: "backcountry", label: "Backcountry", count: counts.backcountry, icon: "bc" },
    { id: "bigvert", label: "Big Vert", count: counts.bigvert, icon: "bigvert" },
  ];

  return (
    <section className="flex flex-col gap-5">
      {/* Feed Header & Filter Chips */}
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
        <div className="flex flex-col gap-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="label text-accent">{everyone ? "Everyone" : "You & people you follow"}</span>
            <span className="num text-xs text-good">
              · {seasonLabelText} · {days.length} {days.length === 1 ? "day" : "days"}
            </span>
          </div>
          <h2 className="text-2xl font-bold tracking-tight">{everyone ? "Recent Days" : "Crew Feed"}</h2>
        </div>

        <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filter ski days">
          {chips.map((c) => {
            const active = filter === c.id;
            return (
              <button
                key={c.id}
                type="button"
                aria-pressed={active}
                onClick={() => setFilter(c.id)}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none ${
                  active
                    ? "border-accent bg-accent/15 text-accent"
                    : "border-line bg-raised text-ink hover:border-line-strong hover:bg-hover"
                }`}
              >
                {c.icon === "bigvert" && <Flame size={13} className={active ? "text-accent" : "text-good"} aria-hidden />}
                {c.icon === "resort" && <Mountain size={13} className={active ? "text-accent" : "text-ink-soft"} aria-hidden />}
                {c.icon === "bc" && <Footprints size={13} className={active ? "text-accent" : "text-uphill"} aria-hidden />}
                <span>{c.label}</span>
                {c.id !== "all" && c.count > 0 && <span className="num text-[11px] opacity-75">{c.count}</span>}
              </button>
            );
          })}
        </div>
      </div>

      {/* Hero Ski-Day Feed List */}
      {filtered.length > 0 ? (
        <div className="flex flex-col gap-5">
          {filtered.map((day) => (
            <FeedHeroCard key={day.id} day={day} viewerId={viewerId} />
          ))}
        </div>
      ) : days.length === 0 ? (
        <div className="card flex flex-col items-center gap-3 p-10 text-center">
          <p className="text-sm text-ink-soft">No ski days yet. Upload a GPX or Slopes file to light up the feed.</p>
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
        <p className="text-xs text-ink-faint">Follow skiers from their profile to make this your friends feed.</p>
      )}
    </section>
  );
}
