"use client";

import { Gauge } from "lucide-react";
import { useState } from "react";
import { bestMorning, snowInches, weekday } from "@/lib/snowReportShared";
import type { AlpineWeather, PowcastDay, PowcastForecast, PowMethod } from "@/lib/weatherShared";

const spread = (min: number | null, max: number | null) => (min == null || max == null || Math.round(min) === Math.round(max) ? null : `${snowInches(min)}–${snowInches(max)}″`);
/** A snowy enough day to plan around, inches. */
const WORTH_IT_IN = 3;
/** Less rain than this isn't worth showing, inches. */
const RAIN_IN = 0.05;
const BAR_PX = 80;

/** Snow at one mountain: what fell, what's coming day by day, and the best morning for it. */
export function MountainForecast({ weather }: { weather: AlpineWeather }) {
  const [elevation, setElevation] = useState<"summit" | "base">("summit");
  const [method, setMethod] = useState<PowMethod>("slr");
  const pow = weather.powcast ?? null;
  const totals = pow?.[elevation];
  const days = totals?.[method] ?? [];
  const next = totals && (method === "slr" ? totals.slrWindow : totals.rawWindow);
  const range = next && spread(next.min, next.max);
  const best = bestMorning(
    days.slice(0, 7).map((d) => ({ date: d.key, snowIn: d.median })),
    WORTH_IT_IN,
  );

  return (
    <section id="forecast" className="card scroll-mt-20 space-y-5 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold tracking-tight">Forecast</h2>
          <p className="text-sm text-ink-soft">{best ? `Best morning this week: ${weekday(best.date)}, after about ${snowInches(best.snowIn)}″.` : `${weather.summary} now. No big snow in the next week.`}</p>
        </div>
        {pow && (
          <Choice
            label="Elevation"
            value={elevation}
            onChange={setElevation}
            options={[
              ["summit", `Summit ${pow.summit.elevFt.toLocaleString()}′`],
              ["base", `Base ${pow.base.elevFt.toLocaleString()}′`],
            ]}
          />
        )}
      </div>

      <dl className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-5">
        <Stat label="Past 24 hours" value={`${snowInches(weather.snowfall24hIn)}″`} note={weather.snow24FromSnotel ? "measured nearby" : "estimated"} strong={weather.snowfall24hIn > 0.05} />
        <Stat label="Next 3 days" value={`${snowInches(next ? next.median : weather.snowfall72hIn)}″`} note={range ?? undefined} strong={(next?.median ?? weather.snowfall72hIn) > 0.05} />
        <Stat label="Summit now" value={`${weather.tempF}°F`} />
        <Stat label="Summit wind" value={`${weather.windMph} mph`} />
        {weather.freezingLevelFt !== null && <Stat label="Freezing level" value={`${weather.freezingLevelFt.toLocaleString()} ft`} />}
      </dl>

      {days.length > 0 && <DayColumns days={days} />}

      {pow && (
        <details className="text-sm text-ink-soft">
          <summary className="cursor-pointer font-medium hover:text-ink">How this forecast is made</summary>
          <div className="mt-3 space-y-3">
            <p>
              Each day runs from 6am to 6am the next morning, so overnight snow counts as the day before you ski it. The number is the middle of {pow.modelsUsed.length} weather models ({pow.modelsUsed.join(", ")}), and the
              range under it is the lowest to the highest. After about a week, treat it as a hint. Weather data by{" "}
              <a href="https://open-meteo.com/" className="underline hover:text-ink">
                Open-Meteo
              </a>
              .
            </p>
            <Choice
              label="Snow totals"
              value={method}
              onChange={setMethod}
              options={[
                ["slr", "Adjusted for cold and wind"],
                ["raw", "Straight from the models"],
              ]}
            />
            {pow.snotel && <SnotelReadout snotel={pow.snotel} />}
          </div>
        </details>
      )}
    </section>
  );
}

/** Ten days side by side; a phone scrolls sideways through them. */
function DayColumns({ days }: { days: PowcastDay[] }) {
  const tallest = Math.max(6, ...days.map((d) => d.median ?? 0));
  return (
    <div>
      <div className="relative -mx-5 overflow-x-auto px-5" tabIndex={0} role="region" aria-label="Forecast by day">
        <ol className="grid min-w-[44rem] auto-cols-fr grid-flow-col gap-1.5">
          {days.map((d, i) => {
            const bar = (v: number | null) => Math.round(((v ?? 0) / tallest) * BAR_PX);
            return (
              <li key={d.key} className="flex flex-col items-center text-center">
                <span className="text-sm font-medium text-ink">{i === 0 ? "Today" : weekday(d.key).slice(0, 3)}</span>
                <span className="num text-xs text-ink-soft">{Number(d.key.slice(8))}</span>
                <span className="mt-2 flex w-full max-w-10 flex-col justify-end gap-px border-b border-line" style={{ height: BAR_PX }} aria-hidden>
                  <span className="w-full rounded-t-sm bg-vert" style={{ height: bar(d.nightIn) }} />
                  <span className="w-full bg-vert/45" style={{ height: bar(d.dayIn) }} />
                </span>
                <span className={`num mt-1.5 text-lg leading-tight font-semibold ${(d.median ?? 0) >= 0.5 ? "text-ink" : "text-ink-soft"}`}>{snowInches(d.median)}″</span>
                <span className="num min-h-4 text-xs text-ink-soft">{(d.max ?? 0) >= 0.5 && spread(d.min, d.max)}</span>
                <span className="num mt-1.5 text-xs text-ink">
                  <span className="sr-only">High and low </span>
                  {d.highTempF ?? "–"}° <span className="text-ink-soft">{d.lowTempF ?? "–"}°</span>
                </span>
                {d.maxGustMph != null && (
                  <span className={`num text-xs ${d.maxGustMph >= 45 ? "font-semibold text-speed" : "text-ink-soft"}`}>
                    <span className="sr-only">Gusts </span>
                    {d.maxGustMph} mph
                  </span>
                )}
                {(d.rainIn ?? 0) >= RAIN_IN && <span className="num mt-0.5 text-xs font-medium text-good">{d.rainIn}″ rain</span>}
              </li>
            );
          })}
        </ol>
      </div>
      <p className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-soft">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm bg-vert" aria-hidden /> Overnight, 6pm to 6am
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm bg-vert/45" aria-hidden /> Daytime
        </span>
        <span>Speeds are the strongest gust.</span>
      </p>
    </div>
  );
}

function Stat({ label, value, note, strong = true }: { label: string; value: string; note?: string; strong?: boolean }) {
  return (
    <div>
      <dt className="text-xs text-ink-soft">{label}</dt>
      <dd>
        <span className={`num text-xl font-semibold ${strong ? "text-ink" : "text-ink-soft"}`}>{value}</span>
        {note && <span className="num ml-1.5 text-xs text-ink-soft">{note}</span>}
      </dd>
    </div>
  );
}

function SnotelReadout({ snotel }: { snotel: NonNullable<PowcastForecast["snotel"]> }) {
  return (
    <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <Gauge size={14} className="text-good" aria-hidden />
      <span>
        Nearest snow station: {snotel.name}
        {snotel.elevFt != null && <span className="num"> ({snotel.elevFt.toLocaleString()} ft)</span>}
      </span>
      {snotel.depthIn != null && <span className="num">{snotel.depthIn}″ on the ground</span>}
      {snotel.new24In != null && <span className="num">{snotel.new24In}″ in 24 hours</span>}
      {snotel.new72In != null && <span className="num">{snotel.new72In}″ in 3 days</span>}
    </p>
  );
}

function Choice<T extends string>({ label, value, onChange, options }: { label: string; value: T; onChange: (v: T) => void; options: [T, string][] }) {
  return (
    <div role="group" aria-label={label} className="inline-flex rounded-lg border border-line bg-surface p-0.5">
      {options.map(([v, text]) => (
        <button
          key={v}
          type="button"
          onClick={() => onChange(v)}
          aria-pressed={v === value}
          className={`tap num rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors ${v === value ? "bg-raised text-ink" : "text-ink-soft hover:text-ink"}`}
        >
          {text}
        </button>
      ))}
    </div>
  );
}
