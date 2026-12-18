import { Trophy, UserPlus } from "lucide-react";
import Link from "next/link";
import type { LeaderboardRow, Metric } from "@/lib/days";
import { feet } from "@/lib/format";
import { Avatar } from "./Avatar";

export const METRIC_LABEL: Record<Metric, string> = { vertical: "Vertical", days: "Days", resorts: "Resorts", bestday: "Best day", uphill: "Uphill" };

export const METRIC_BLURB: Record<Metric, string> = {
  vertical: "Total descent this season, resort and backcountry.",
  days: "Distinct days on snow this season.",
  resorts: "Different lift-served resorts skied this season.",
  bestday: "Most vertical skied in a single day.",
  uphill: "Human-powered vertical: skinning and bootpacking.",
};

export function metricValue(row: LeaderboardRow, metric: Metric) {
  if (metric === "vertical") return { value: feet(row.verticalM), unit: "ft", raw: row.verticalM };
  if (metric === "bestday") return { value: feet(row.bestDayM), unit: "ft", raw: row.bestDayM };
  if (metric === "uphill") return { value: feet(row.uphillM), unit: "ft", raw: row.uphillM };
  if (metric === "days") return { value: String(row.days), unit: row.days === 1 ? "day" : "days", raw: row.days };
  return { value: String(row.resorts), unit: row.resorts === 1 ? "resort" : "resorts", raw: row.resorts };
}

function rowSubtitle(row: LeaderboardRow, metric: Metric) {
  const parts: string[] = [];
  if (metric !== "vertical" && metric !== "bestday") parts.push(`${feet(row.verticalM)} ft`);
  if (metric !== "days") parts.push(`${row.days} ${row.days === 1 ? "day" : "days"}`);
  if (metric !== "resorts") parts.push(`${row.resorts} ${row.resorts === 1 ? "resort" : "resorts"}`);
  if (row.backcountryDays > 0) parts.push(`${row.backcountryDays} BC`);
  return parts.join(" · ");
}

/** `mine` is the viewer's row, shown after a gap when it's not in the top rows. */
export function LeaderboardList({ rows, mine, metric, limit, compact }: { rows: LeaderboardRow[]; mine?: LeaderboardRow | null; metric: Metric; limit?: number; compact?: boolean }) {
  const shown = limit ? rows.slice(0, limit) : rows;
  const me = mine ?? undefined;
  const meId = me?.user.id;
  const max = Math.max(1, ...rows.map((r) => metricValue(r, metric).raw));

  if (rows.length === 0) return <p className="card p-6 text-center text-sm text-ink-soft">No days logged this season yet.</p>;

  if (compact) {
    return (
      <ol className="card divide-y divide-line overflow-hidden">
        {shown.map((r) => (
          <CompactRow key={r.user.id} row={r} metric={metric} highlight={r.user.id === meId} />
        ))}
        {me && !shown.some((r) => r.user.id === meId) && (
          <>
            <li className="py-1 text-center text-xs text-ink-faint" aria-hidden>
              ···
            </li>
            <CompactRow row={me} metric={metric} highlight />
          </>
        )}
      </ol>
    );
  }

  const podiumRows = shown.slice(0, 3);
  const restRows = shown.slice(3);
  const showMeBelow = Boolean(me && !shown.some((r) => r.user.id === meId));
  const [first, second, third] = podiumRows;

  return (
    <div className="space-y-5">
      {/* Top 3 Podium Hierarchy */}
      <section aria-label="Top ranked skiers" className="grid grid-cols-1 items-end gap-4 md:grid-cols-3">
        {second ? (
          <PodiumCard row={second} metric={metric} highlight={second.user.id === meId} className="order-2 md:order-1" />
        ) : (
          <OpenPodiumSlot rank={2} className="order-2 md:order-1" />
        )}
        {first && (
          <PodiumCard
            row={first}
            metric={metric}
            highlight={first.user.id === meId}
            leader
            className="order-1 md:order-2"
          />
        )}
        {third ? (
          <PodiumCard row={third} metric={metric} highlight={third.user.id === meId} className="order-3" />
        ) : (
          <OpenPodiumSlot rank={3} className="order-3" />
        )}
      </section>

      {/* Remaining Standings (#04+) */}
      {(restRows.length > 0 || showMeBelow) && (
        <section aria-label="Standings" className="card flex flex-col gap-4 p-5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-semibold tracking-tight text-ink">Standings</h2>
            <span className="num text-xs text-ink-soft">
              {rows.length} {rows.length === 1 ? "skier" : "skiers"}
            </span>
          </div>

          <ol className="flex flex-col gap-2">
            {restRows.map((r) => (
              <StandingsRow key={r.user.id} row={r} metric={metric} max={max} highlight={r.user.id === meId} />
            ))}
            {showMeBelow && me && (
              <>
                {restRows.length > 0 && (
                  <li className="py-1 text-center text-xs text-ink-faint" aria-hidden>
                    ···
                  </li>
                )}
                <StandingsRow row={me} metric={metric} max={max} highlight />
              </>
            )}
          </ol>
        </section>
      )}
    </div>
  );
}

function OpenPodiumSlot({ rank, className = "" }: { rank: 2 | 3; className?: string }) {
  return (
    <Link
      href="/people"
      className={`group flex flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-line-strong/80 bg-surface/40 p-5 text-center transition-colors hover:border-accent/60 hover:bg-raised ${className}`}
    >
      <span className="num text-xs font-semibold text-ink-faint">#{String(rank).padStart(2, "0")}</span>
      <span className="flex h-11 w-11 items-center justify-center rounded-full border border-dashed border-line-strong text-ink-faint transition-colors group-hover:border-accent/60 group-hover:text-accent">
        <UserPlus size={18} aria-hidden />
      </span>
      <div>
        <div className="text-sm font-medium text-ink-soft group-hover:text-ink">Open podium spot</div>
        <div className="text-xs text-ink-faint">Invite your crew to claim #{rank}</div>
      </div>
    </Link>
  );
}

function PodiumCard({
  row,
  metric,
  highlight,
  leader = false,
  className = "",
}: {
  row: LeaderboardRow;
  metric: Metric;
  highlight: boolean;
  leader?: boolean;
  className?: string;
}) {
  const v = metricValue(row, metric);
  const rankStr = `#${String(row.rank).padStart(2, "0")}`;
  const subtitle = rowSubtitle(row, metric);

  let badge: { text: string; tone: string } | null = null;
  if (highlight) {
    badge = { text: "You", tone: "border-accent/40 bg-accent-dim text-accent" };
  } else if (row.backcountryDays > 0) {
    badge = { text: `${row.backcountryDays} BC`, tone: "border-uphill/40 bg-uphill/15 text-uphill" };
  } else if (metric !== "bestday" && row.bestDayM > 0) {
    badge = { text: `${feet(row.bestDayM)} ft best`, tone: "border-line bg-raised text-ink-soft" };
  } else if (row.days > 0) {
    badge = { text: `${row.days} ${row.days === 1 ? "day" : "days"}`, tone: "border-line bg-raised text-ink-soft" };
  }

  return (
    <article className={className}>
      <Link
        href={`/u/${row.user.username}`}
        className={`card flex flex-col gap-4 p-5 transition-colors ${
          leader
            ? "border-accent hover:bg-hover/40 md:py-6"
            : highlight
              ? "border-accent/60 hover:bg-hover/30"
              : "hover:border-line-strong hover:bg-hover/30"
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            {leader && <Trophy size={18} className="text-speed" aria-hidden />}
            <span className={`num font-bold ${leader ? "text-xl text-accent" : "text-lg text-ink-soft"}`}>{rankStr}</span>
          </div>
          {badge && <span className={`num rounded-md border px-2 py-0.5 text-xs font-medium ${badge.tone}`}>{badge.text}</span>}
        </div>

        <div className="flex items-center gap-3">
          <span className={leader ? "shrink-0 rounded-full ring-2 ring-accent" : "shrink-0 rounded-full ring-1 ring-line-strong"}>
            <Avatar user={row.user} size={leader ? 52 : 44} />
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-base font-semibold text-ink">{row.user.displayName}</h2>
            <p className="num truncate text-xs text-ink-soft">{subtitle}</p>
          </div>
        </div>

        <div className="flex items-baseline justify-between gap-2 border-t border-line pt-3">
          <span className="label">{METRIC_LABEL[metric]}</span>
          <span className={`num font-extrabold ${leader ? "text-3xl text-vert" : "text-2xl text-ink"}`}>
            {v.value}
            <span className="ml-1 font-sans text-xs font-medium text-ink-soft">{v.unit}</span>
          </span>
        </div>
      </Link>
    </article>
  );
}

function StandingsRow({ row, metric, max, highlight }: { row: LeaderboardRow; metric: Metric; max: number; highlight: boolean }) {
  const v = metricValue(row, metric);
  const subtitle = rowSubtitle(row, metric);
  return (
    <li>
      <Link
        href={`/u/${row.user.username}`}
        className={`flex items-center gap-3 rounded-xl border px-3.5 py-3 transition-colors ${
          highlight ? "border-accent/50 bg-accent-dim hover:bg-hover" : "border-line bg-raised hover:border-line-strong hover:bg-hover"
        }`}
      >
        <span className="num w-7 shrink-0 text-sm font-semibold text-ink-soft">{String(row.rank).padStart(2, "0")}</span>
        <Avatar user={row.user} size={36} />
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline justify-between gap-2">
            <span className="truncate text-sm font-semibold text-ink">
              {row.user.displayName}
              {highlight && <span className="ml-2 text-xs font-medium text-accent">you</span>}
            </span>
            <span className="num shrink-0 text-base font-semibold text-ink">
              {v.value}
              <span className="ml-1 font-sans text-[11px] font-normal text-ink-soft">{v.unit}</span>
            </span>
          </div>
          <div className="mt-1.5 flex items-center gap-3">
            <div className="h-1 flex-1 overflow-hidden rounded-full bg-surface">
              <div className="h-full rounded-full bg-accent/70" style={{ width: `${(v.raw / max) * 100}%` }} />
            </div>
            <span className="num hidden shrink-0 text-xs text-ink-faint sm:inline">{subtitle}</span>
          </div>
        </div>
      </Link>
    </li>
  );
}

function CompactRow({ row, metric, highlight }: { row: LeaderboardRow; metric: Metric; highlight: boolean }) {
  const v = metricValue(row, metric);
  const podium = row.rank <= 3;
  return (
    <li className={highlight ? "bg-accent-dim" : undefined}>
      <Link href={`/u/${row.user.username}`} className="flex items-center gap-3 px-4 py-2.5 transition-colors hover:bg-raised">
        <span className={`num w-6 shrink-0 text-right text-sm ${podium ? "font-semibold text-accent" : "text-ink-faint"}`}>{row.rank}</span>
        <Avatar user={row.user} size={28} />
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline justify-between gap-2">
            <span className="truncate text-sm font-medium">
              {row.user.displayName}
              {highlight && <span className="ml-2 text-xs text-accent">you</span>}
            </span>
            <span className="num shrink-0 text-sm font-semibold">
              {v.value}
              <span className="ml-1 font-sans text-[11px] font-normal text-ink-soft">{v.unit}</span>
            </span>
          </div>
        </div>
      </Link>
    </li>
  );
}
