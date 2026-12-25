import { snowInches, type SnowDay, weekday } from "@/lib/snowReportShared";

/** A bar this tall is a big day, inches; anything more fills the bar too. */
const FULL_BAR_IN = 12;

/** One mountain's next ski days in a row: weekday, a bar, inches. */
export function SnowDays({ days }: { days: SnowDay[] }) {
  return (
    <ol className="grid auto-cols-fr grid-flow-col gap-1">
      {days.map((d, i) => {
        const snow = d.snowIn ?? 0;
        const some = snow > 0.05;
        return (
          <li key={d.date} className="flex flex-col items-center">
            <span className="text-xs text-ink-soft">
              <span aria-hidden>{i === 0 ? "Today" : weekday(d.date).slice(0, 3)}</span>
              <span className="sr-only">{i === 0 ? "Today" : weekday(d.date)}</span>
            </span>
            <span className="mt-1 flex h-7 w-full max-w-9 items-end border-b border-line" aria-hidden>
              {some && <span className="w-full rounded-t-sm bg-vert" style={{ height: `${Math.max(8, Math.min(100, (snow / FULL_BAR_IN) * 100))}%` }} />}
            </span>
            <span className={`num mt-1 text-sm ${snow >= 0.5 ? "font-semibold text-ink" : "text-ink-soft"}`}>{snowInches(d.snowIn)}″</span>
          </li>
        );
      })}
    </ol>
  );
}
