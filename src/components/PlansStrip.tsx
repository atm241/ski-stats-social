"use client";

import { CalendarDays, ChevronRight } from "lucide-react";
import Link from "next/link";
import { Faces, useToday } from "@/components/PlansBoard";
import type { ApiSkiPlans } from "@/lib/apiTypes";
import { goingText, planDayLabel, soonPlaces } from "@/lib/skiPlansShared";

/** Above the feed: who's skiing in the next week, or one line to start it off. */
export function PlansStrip({ data }: { data: ApiSkiPlans }) {
  const today = useToday(data.today);
  const { shown, more } = soonPlaces(data, today);
  if (!shown.length && !data.friends) return null;
  return (
    <Link href="/plans" className="card mb-6 block transition-colors hover:border-line-strong" aria-label="Who's skiing">
      {shown.length === 0 ? (
        <span className="flex min-h-11 items-center gap-3 px-4 py-2.5 text-sm">
          <CalendarDays size={16} className="shrink-0 text-accent" aria-hidden />
          <span className="flex-1">Going skiing? Let your friends know.</span>
          <ChevronRight size={16} className="shrink-0 text-ink-faint" aria-hidden />
        </span>
      ) : (
        <span className="block divide-y divide-line">
          {shown.map((p) => (
            <span key={`${p.date} ${p.slug}`} className="flex items-center gap-3 px-4 py-2.5 text-sm">
              <Faces people={p.people} />
              <span className="min-w-0 flex-1">
                <span className="block">
                  <span className="font-medium">{goingText(p)}</span> <span className="text-ink-soft">at {p.name}</span>
                </span>
                <span className="block text-xs text-ink-soft">
                  {planDayLabel(p.date, today)}
                  {p.snow && ` · ${p.snow}`}
                </span>
              </span>
              <ChevronRight size={16} className="shrink-0 text-ink-faint" aria-hidden />
            </span>
          ))}
          {more > 0 && <span className="block px-4 py-2 text-xs text-ink-soft">{more} more this week</span>}
        </span>
      )}
    </Link>
  );
}
