import { Armchair, ArrowDownRight, Car, Clock, Coffee, TrendingUp } from "lucide-react";
import type { Day } from "@/lib/days";
import { duration } from "@/lib/format";

/** Where the hours went: skiing, lifts, lift lines, uphill, car, breaks. */
const PARTS = [
  { key: "ski", label: "Skiing", color: "var(--color-vert)", textClass: "text-vert", rowClass: "border-line bg-raised", Icon: ArrowDownRight },
  { key: "lift", label: "On lifts", color: "var(--color-lift)", textClass: "text-lift", rowClass: "border-lift/30 bg-bg", Icon: Armchair },
  { key: "wait", label: "Lift lines", color: "var(--color-warn)", textClass: "text-warn", rowClass: "border-line bg-raised", Icon: Clock },
  { key: "skin", label: "Uphill", color: "var(--color-uphill)", textClass: "text-uphill", rowClass: "border-uphill/30 bg-bg", Icon: TrendingUp },
  { key: "drive", label: "Car", color: "var(--color-ink-faint)", textClass: "text-ink-soft", rowClass: "border-line bg-raised", Icon: Car },
  { key: "rest", label: "Breaks", color: "var(--color-line-strong)", textClass: "text-ink-soft", rowClass: "border-line bg-raised", Icon: Coffee },
] as const;

export function DayBreakdown({ day }: { day: Day }) {
  const totalS = Math.max(1, (day.endedAt.getTime() - day.startedAt.getTime()) / 1000);
  const seconds: Record<(typeof PARTS)[number]["key"], number> = {
    ski: day.skiTimeS,
    lift: day.liftTimeS,
    wait: day.liftWaitS,
    skin: day.skinTimeS,
    drive: day.driveTimeS,
    rest: Math.max(0, totalS - day.skiTimeS - day.skinTimeS - day.liftTimeS - day.liftWaitS - day.driveTimeS),
  };
  const parts = PARTS.filter((p) => seconds[p.key] > 0);
  return (
    <div>
      <div className="flex h-2.5 gap-0.5 overflow-hidden rounded-full bg-raised" role="img" aria-label={parts.map((p) => `${p.label} ${duration(seconds[p.key] * 1000)}`).join(", ")}>
        {parts.map((p) => (
          <div key={p.key} title={`${p.label}: ${duration(seconds[p.key] * 1000)}`} style={{ flexGrow: seconds[p.key], background: p.color, minWidth: 3 }} />
        ))}
      </div>
      <ul className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2">
        {parts.map(({ key, label, textClass, rowClass, Icon }) => (
          <li key={key} className={`flex items-center gap-2.5 rounded-lg border px-3 py-2 text-sm ${rowClass}`}>
            <Icon size={14} className={`shrink-0 ${textClass}`} aria-hidden />
            <span className={key === "lift" ? "font-medium text-lift" : "text-ink-soft"}>{label}</span>
            <span className={`num ml-auto font-semibold ${key === "lift" ? "text-lift" : "text-ink"}`}>{duration(seconds[key] * 1000)}</span>
            <span className="num w-9 text-right text-xs text-ink-faint">{Math.round((seconds[key] / totalS) * 100)}%</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
