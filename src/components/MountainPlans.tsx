"use client";

import { CalendarDays } from "lucide-react";
import Link from "next/link";
import { Faces, useToday } from "@/components/PlansBoard";
import type { ApiSkiPlans } from "@/lib/apiTypes";
import { goingText, planDayLabel, plansByDay } from "@/lib/skiPlansShared";

/** On a mountain's page: which friends are going, and a way to say you are. */
export function MountainPlans({ slug, data }: { slug: string; data: ApiSkiPlans }) {
  const today = useToday(data.today);
  const going = plansByDay({ ...data, plans: data.plans.filter((p) => p.mountain === slug) }, today);
  return (
    <section className="card flex flex-wrap items-center gap-x-6 gap-y-3 px-4 py-3 text-sm" aria-label="Who's skiing here">
      {going.slice(0, 3).map(({ date, places: [p] }) => (
        <span key={date} className="flex min-w-0 items-center gap-2.5">
          <Faces people={p.people} />
          <span className="min-w-0">
            <span className="font-medium">{goingText(p)}</span> <span className="text-ink-soft">{planDayLabel(date, today)}</span>
          </span>
        </span>
      ))}
      {going.length === 0 && <span className="text-ink-soft">None of your friends have marked a day here yet.</span>}
      <Link href={`/plans?mountain=${slug}`} className="btn-ghost ml-auto">
        <CalendarDays size={14} aria-hidden /> I&apos;m going
      </Link>
    </section>
  );
}
